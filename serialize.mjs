// serialize.mjs
//
// 出力の直列化。**2回生成してバイト単位で一致すること**が Q1 の完了条件である。
//
// ⚠️ オブジェクトをそのまま JSON.stringify しない。キーの順序を明示する。
//    Go の map を直接シリアライズするなという CLAUDE.md A-1 の JS 版である。

/** cards.json の1カードのキー順。**ここを唯一の正とする** */
const CARD_KEYS = [
  'card_id',
  'surface_diac',
  'surface_bare',
  'key',
  'gloss_ja',
  'note',
  'pos',
  'root_id',
  // 見出しの型（patterns.mjs）。数字が語根の何番目の子音か（`مَ1ْ2َ3`）。決められなければ null。
  // ⚠️ **表示のためだけにある。** サイトは答えの面に出すだけで、出題の順にも間隔にも使わない
  'pattern',
  'source',
  'vocab_path',
  'theme',
  // 頻度語の束の名前（units.mjs）。束に入っていないカードは null。
  // ⚠️ **表示と並び順のためだけにある。** サイトはこれを導入の上限にも復習にも使わない
  'unit',
];

/**
 * cards.json に出してはいけないキー。
 * `freq` / `freq_rank` はライセンス（PHASE4-PLAN.md §4.14）、
 * `gloss_en` は「訳語は自前」（§4.2）が理由である。
 */
export const FORBIDDEN_CARD_KEYS = ['freq', 'freq_rank', 'rank', 'gloss_en', 'lemma_id'];

export function serializeCard(card) {
  const out = {};
  for (const key of CARD_KEYS) out[key] = card[key] ?? null;
  return out;
}

/**
 * ⚠️ **生成時刻を入れない。**
 *    入れると「2回生成してバイト単位で一致する」（Q1 完了条件）が
 *    時計を固定したときにしか成り立たなくなり、検査が骨抜きになる。
 *    cards.json は入力だけの関数である。時刻は REPORT.md に書く。
 */
export function serializeCards({ version, cards, sources }) {
  return {
    version,
    // 並び順そのものが「頻度順」という情報を担う（PHASE4-PLAN.md §4.14）
    order: 'vocab-first-then-frequency',
    sources,
    cards: cards.map(serializeCard),
  };
}

export function serializeRoots({ version, roots }) {
  return {
    version,
    roots: roots.map((r) => ({ root_id: r.root_id, card_ids: r.card_ids })),
  };
}

/** 末尾に改行を1つ付けた JSON。差分が読みやすいように2スペース字下げ */
export function toJson(value) {
  return JSON.stringify(value, null, 2) + '\n';
}
