// cards.mjs
//
// カード集合の組み立て。**副作用を持たない**（ファイルも書かない・API も叩かない）。
// テストから同じ入力を渡して同じ出力が出ることを確かめられるようにしてある。
//
// ⚠️ card_id はレビューログの永続的な結合キーである（CLAUDE.md A-1）。
//    知識ベースを再生成しても変わってはいけない。変わると全ユーザーの進捗が消える。

import { stripDiacritics } from './diacritics.mjs';

/**
 * `vocab:` の card_id に使う短いパス。
 * "topics/07-colors" → "topics/07"（PHASE4-PLAN.md §4.1 の例に合わせる）
 */
export function shortVocabPath(vocabPath) {
  return vocabPath.replace(/^(.*\/)?(\d+)-.*$/, (_m, dir, num) => `${dir ?? ''}${num}`);
}

/**
 * ページ名。"topics/07-colors" → "colors"
 *
 * `vocab-source.tsv` の theme 列はこれと一致していなければならない（vocab-source.mjs）。
 * cards.json の `theme` に入るのは、これを {@link capThemeOf} に通したものである。
 */
export function themeOf(vocabPath) {
  const base = vocabPath.split('/').pop() ?? '';
  const name = base.replace(/^\d+-/, '');
  return name === '' ? null : name;
}

/**
 * 語が**主題で**まとまっている教材のディレクトリ。導入の上限をかけない。
 *
 * サイトは「同じ theme の新規カードは1日 N 枚まで」と決めている（§4.8 / §4.9）。
 * 色・身体・国名・疑問詞のような**同じ種類の語**を同じ日にまとめて出すと、
 * 取り違えが増えることが実験で確かめられているからである（Nakata & Suzuki 2019）。
 *
 * 場面のページ（空港・レストラン・病院…）は違う。同じ場面に一緒に出る語で、
 * 品詞も混ざり、互いに置き換えられない。これは主題でまとめた組であり、
 * まとめて学ぶと覚えやすいという報告がある（Tinkham 1997）。
 * 上限をかけると1ページが5日に散らばり、まとめた意味が消える。
 *
 * そこで場面のページの語は `theme` を null にする（＝上限がかからない）。
 * ⚠️ ページ名（themeOf）はそのまま vocab-source.tsv との突き合わせに使う。変えるのは cards.json だけ。
 * ⚠️ card_id は変わらない（theme は card_id の材料ではない）。
 */
export const THEMATIC_VOCAB_DIRS = ['scenes'];

/**
 * cards.json の `theme`。**同じ種類の語のまとまり**であり、サイトが導入の上限に使う。
 * "topics/07-colors" → "colors"、"scenes/01-airport" → null
 */
export function capThemeOf(vocabPath) {
  const dir = vocabPath.split('/')[0];
  return THEMATIC_VOCAB_DIRS.includes(dir) ? null : themeOf(vocabPath);
}

/**
 * `vocab:` の連番を採る。
 *
 * **ファイル内での出現順（MDX に書かれた順）の 1 始まり2桁**である。
 * 解析結果には依らせない。台帳を更新して lemma_id の付き方が変わっても
 * 既存の `vocab:` カードの番号が動かないようにするため。
 *
 * ⚠️ MDX に語を挿入すると以降の番号がずれる。**MDX を書き換えない**（CLAUDE.md A-5）
 *    という規律が、そのまま card_id の安定性を支えている。
 */
export function vocabOrdinals(entries) {
  const seen = new Map(); // vocabPath -> Map(surface -> ordinal)
  for (const entry of entries) {
    if (!seen.has(entry.vocabPath)) seen.set(entry.vocabPath, new Map());
    const perFile = seen.get(entry.vocabPath);
    if (!perFile.has(entry.surface)) perFile.set(entry.surface, perFile.size + 1);
  }
  return seen;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 教材の translation を1つにまとめる。同じ語に別の訳が付いていたら全部残す */
function mergeTranslations(values) {
  const uniq = [];
  for (const v of values) {
    if (v && !uniq.includes(v)) uniq.push(v);
  }
  return uniq.length === 0 ? null : uniq.join('／');
}

/**
 * 教材語彙のカードを組む。
 *
 * @param {object[]} entries  vocab-source.mjs の出力（教材 MDX の出現順）
 * @param {Map<string, {lemma_id: string}>} lemmaOf  surface → 解決したレンマ（無ければ未登録）
 * @param {{byId: Map}} lexicon
 */
export function buildVocabCards(entries, lemmaOf, lexicon) {
  const ordinals = vocabOrdinals(entries);
  /** card_id → カード（出現順を保つので Map を使う） */
  const cards = new Map();
  /** card_id → 教材由来の訳語（darasa-gloss-ja へ流し込む種） */
  const seeds = new Map();
  /**
   * レンマIDの付かない語の表層形 → 最初に採番した card_id。
   *
   * 同じ語が複数のファイルに出ることがある（`بِطَاقَةُ ائْتِمَانٍ` は
   * scenes/04 と scenes/08 の両方にある）。レンマがある語は lemma_id で
   * 自動的に統合されるが、こちらは表層形で明示的に統合しないと
   * **同じ語のカードが2枚できる。**
   */
  const ownIdOf = new Map();

  for (const entry of entries) {
    const resolved = lemmaOf.get(entry.surface);
    let card;

    if (resolved) {
      const row = lexicon.byId.get(resolved.lemma_id);
      const cardId = `lex:${resolved.lemma_id}`;
      card = cards.get(cardId);
      if (!card) {
        card = {
          card_id: cardId,
          lemma_id: resolved.lemma_id,
          // 見出しは**台帳の辞書形**を使う。教材の "لَوْنٌ" は主格不定形であって辞書形ではない
          surface_diac: row.diac,
          surface_bare: row.bare,
          key: row.key,
          gloss_ja: null,
          note: null,
          pos: row.pos,
          root_id: row.root_id,
          source: 'vocab',
          vocab_path: entry.vocabPath,
          theme: capThemeOf(entry.vocabPath),
          _notes: [],
          _translations: [],
        };
        cards.set(cardId, card);
      }
    } else {
      // レンマIDが付かなかった語（固有名詞・慣用句・複合表現）。
      // 2度目以降の出現は、最初に採番した card_id に合流させる
      const ordinal = ordinals.get(entry.vocabPath).get(entry.surface);
      const cardId =
        ownIdOf.get(entry.surface) ??
        `vocab:${shortVocabPath(entry.vocabPath)}:${pad2(ordinal)}`;
      ownIdOf.set(entry.surface, cardId);
      card = cards.get(cardId);
      if (!card) {
        card = {
          card_id: cardId,
          lemma_id: null,
          surface_diac: entry.surface,
          // 母音を落とすだけ。字の異形は触らない（diacritics.mjs のコメント参照）
          surface_bare: stripDiacritics(entry.surface),
          // 解析器が返した正規化キーが無いので null。衝突検出の対象外になる
          key: null,
          gloss_ja: null,
          note: null,
          pos: null,
          root_id: null,
          source: 'vocab',
          vocab_path: entry.vocabPath,
          theme: capThemeOf(entry.vocabPath),
          _notes: [],
          _translations: [],
        };
        cards.set(cardId, card);
      }
    }

    for (const note of entry.notes) if (!card._notes.includes(note)) card._notes.push(note);
    if (entry.translation) card._translations.push(entry.translation);
  }

  for (const card of cards.values()) {
    card.note = card._notes.length ? card._notes.join(' / ') : null;
    const ja = mergeTranslations(card._translations);
    if (card.lemma_id) {
      // レンマに紐づく訳語は darasa-gloss-ja が正本。ここでは種として渡すだけ
      if (ja) seeds.set(card.lemma_id, ja);
    } else {
      // レンマIDが無いカードは訳語オーバーレイに置けない。教材の訳をそのまま持つ
      card.gloss_ja = ja;
    }
    delete card._notes;
    delete card._translations;
  }

  // 表層形 → card_id。同じ語が複数のファイル・複数の項目に出ても
  // 1枚に合流していることを、あとから検証できるようにする
  const surfaceToCard = new Map();
  for (const entry of entries) {
    const resolved = lemmaOf.get(entry.surface);
    surfaceToCard.set(
      entry.surface,
      resolved ? `lex:${resolved.lemma_id}` : ownIdOf.get(entry.surface),
    );
  }

  return { cards, seeds, surfaceToCard };
}

/**
 * 頻度補充のカードを組む。
 *
 * ⚠️ **freq / rank をカードに載せない**（PHASE4-PLAN.md §4.14）。
 *    順序そのものが頻度順という情報を担う。
 * ⚠️ 既に教材カードになっている lemma_id は**必ず飛ばす**。
 *    Q1 完了条件「教材語彙と頻度補充の間に重複カードが1件もない」。
 */
export function buildFrequencyCards(freqOrder, lexicon, taken, options) {
  const { scanTop, pos, limit } = options;
  const allowed = new Set(pos);
  const cards = new Map();

  for (const { lemma_id } of freqOrder.slice(0, scanTop)) {
    if (taken.has(`lex:${lemma_id}`)) continue;
    const row = lexicon.byId.get(lemma_id);
    if (!row) continue; // lemma-freq にあって lexicon に無い ID は 0 件のはずだが、落として通す
    if (allowed.size > 0 && !allowed.has(row.pos)) continue;

    cards.set(`lex:${lemma_id}`, {
      card_id: `lex:${lemma_id}`,
      lemma_id,
      surface_diac: row.diac,
      surface_bare: row.bare,
      key: row.key,
      gloss_ja: null,
      note: null,
      pos: row.pos,
      root_id: row.root_id,
      source: 'frequency',
      vocab_path: null,
      theme: null,
    });
    if (limit !== null && cards.size >= limit) break;
  }
  return cards;
}

/**
 * 無母音表記が衝突するカードの組を列挙する（PHASE4-PLAN.md §4.6）。
 *
 * 衝突判定は**解析器の `key`** で行う。正規化を自前で書かない（CLAUDE.md A-6）。
 * `key` が無いカード（レンマIDの付かなかった複合表現）は対象外。
 */
export function findBareCollisions(cards) {
  const byKey = new Map();
  for (const card of cards) {
    if (!card.key) continue;
    if (!byKey.has(card.key)) byKey.set(card.key, []);
    byKey.get(card.key).push(card.card_id);
  }
  const groups = [];
  for (const [key, ids] of byKey) {
    if (ids.length > 1) groups.push({ key, card_ids: ids.slice().sort() });
  }
  groups.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return groups;
}

/**
 * 母音を付けても区別できない組（`surface_diac` まで同じ）を列挙する。
 * VOCAB-DATA.md §4.2 の 6,123 件がこれ。**訳語を出すしか手がない。**
 */
export function findDiacCollisions(cards) {
  const byDiac = new Map();
  for (const card of cards) {
    if (!byDiac.has(card.surface_diac)) byDiac.set(card.surface_diac, []);
    byDiac.get(card.surface_diac).push(card.card_id);
  }
  const groups = [];
  for (const [diac, ids] of byDiac) {
    if (ids.length > 1) groups.push({ diac, card_ids: ids.slice().sort() });
  }
  groups.sort((a, b) => (a.diac < b.diac ? -1 : a.diac > b.diac ? 1 : 0));
  return groups;
}

/** 語根ごとの所属カード（補助表示用）。`root_id` が null のカードは入らない */
export function buildRoots(cards) {
  const byRoot = new Map();
  for (const card of cards) {
    if (!card.root_id) continue;
    if (!byRoot.has(card.root_id)) byRoot.set(card.root_id, []);
    byRoot.get(card.root_id).push(card.card_id);
  }
  return [...byRoot.keys()]
    .sort()
    .map((root_id) => ({ root_id, card_ids: byRoot.get(root_id).slice().sort() }));
}
