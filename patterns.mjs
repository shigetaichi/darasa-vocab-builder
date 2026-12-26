// patterns.mjs
//
// カードの見出しに「型」（`pattern`）を付ける（生成器の版 4）。
//
// 型は解析器（`morphcli analyze --schema`）の `pattern` を**そのまま**使う。
// 数字が語根の何番目の子音が入る位置で、`مَكْتَب` なら `مَ1ْ2َ3` になる。
// 表記は darasa-morph の docs/schema.md の `pattern` と同じで、書き換えない。
// サイトはこれを答えの面にだけ出す（darasa.jp の解析機・「単語の成り立ち」と同じ書き方）。
//
// ─────────────────────────────────────────────────────────────────────────────
// ⚠️ 見出しと食い違う型は載せない
// ─────────────────────────────────────────────────────────────────────────────
// calima の `pattern` は、見出しと同じ綴りの候補に付いていても、その綴りと合わないことがある。
// 実測（calima-msa-r13）:
//
//   مُعْظَم（大部分）  → `مَ1ْ2َ3`   嵌めると مَعْظَم になる。場所の名詞の型に見えてしまう
//   أَحْمَر（赤い）    → `أَ1ْ2ِ3`   嵌めると أَحْمِر
//   ثُمَّ（それから）  → `1َ2َّ`     嵌めると ثَمَّ
//
// 合わない型を出すと、サイトが「場所の名詞」の課へつないでしまう。
// そこで、候補の型が**見出しをそのまま書き表しているときだけ**採る。
//
//   - 候補に語根があれば、型の数字に語根の子音を嵌めて、見出しと1文字も違わないこと
//   - 語根が無ければ（台帳の4割は null。正常系）、数字の位置に文字が1つずつ入り、
//     それ以外の文字と記号が見出しと1つも違わないこと
//
// 合う型が1つに決まらなければ null にする。推測で選ばない
// （عالِي には `1ا2ِي` と `1ا3ِي` が付き、語根が無いのでどちらとも決められない）。
//
// 見出しと合っていても、calima が語根の位置を取り違えている型がある。
// 語根の子音と同じ文字が接頭辞にあると、数字を接頭辞の側に置いてしまう:
//
//   مُمَرِّض（看護師）  → `1ُمَ2ِّ3`   正しくは `مُ1َ2ِّ3`（接頭辞の م に 1 を置き、語根の م を文字で書いている）
//   مَمْلَكَة（王国）    → `1َمْ2َ3َة`  正しくは `مَ1ْ2َ3َة`
//   مُؤْتَمَر（会議）    → `2ُؤْتَمَ3`
//
// calima は弱い子音（و ي ا ى とハムザ）を数字にせず文字のまま書く（قالَ → `1ا3َ`）。
// それ以外で、最初の数字より後ろに文字のまま出てよいのは接辞の文字だけである
// （第VIII形の挿入辞 ت とその同化形 ط د、語尾の ة ات ان ون ين ِيّ اء）。
// **それ以外の文字（強い子音）が数字の後ろに文字で出ていたら、取り違えとして採らない。**
// 直すことはしない（どこに数字を置くべきかを推測しない）。
//
// 型を付けるのは名詞・動詞・形容詞だけである。前置詞・疑問詞・副詞・固有名詞にも
// calima は型を付けるが（فِي → `1ِي`、بِ → `1ِ`）、語根から派生した語ではない。
//
// ⚠️ **正規化を書かない**（README「正規化を自前で書かない」）。比べるのは文字列そのものである。
//    綴りが違えば「合わない」として null にする。拾い損ねても、誤った型は出さない。
//
// ⚠️ **型は表示のためだけにある。** サイトは出題の順にも間隔にも使わない
//    （語根と同じ扱い）。card_id にも version の材料にも触れない
//    （版の材料は GENERATOR_VERSION と calima の版で足りる。型はその2つと見出しの関数である）。

import fs from 'node:fs';
import path from 'node:path';

import { runMorphcli } from './analyze.mjs';
import { PATHS, MAX_WORD_BYTES } from './config.mjs';

/** 型の数字。語根は最大4子音なので 1〜4 */
const SLOT = /[1-4]/;

/** 型を付ける品詞。語根から派生した内容語だけ */
export const PATTERN_POS = new Set(['noun', 'verb', 'adj']);

/**
 * 最初の数字より後ろに文字のまま書かれてよい文字。
 * 弱い子音（calima は数字にしない）と、語根の後ろに来る接辞の文字である。
 */
const LITERAL_AFTER_SLOT = new Set([...'اويىءأإؤئآتةنطد']);

/** 直前の文字にぶら下がる記号（母音記号・シャッダ・スクーンなど）か */
function isMark(ch) {
  return /\p{Mn}/u.test(ch);
}

/** 文字列を「基底の文字＋ぶら下がる記号」の並びに切る */
function clusters(text) {
  const out = [];
  for (const ch of text) {
    if (out.length > 0 && isMark(ch)) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/**
 * 型の数字に語根の子音を嵌める。`مَ1ْ2َ3` + `ك.ت.ب` → `مَكْتَب`。
 * 型が語根より多い位置を指していたら null。
 */
export function fillPattern(pattern, rootId) {
  const radicals = rootId.split('.');
  let out = '';
  for (const ch of pattern) {
    if (SLOT.test(ch)) {
      const radical = radicals[Number(ch) - 1];
      if (radical === undefined) return null;
      out += radical;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * 語根が分からないときの照合。型の数字の位置に文字が1つずつ入り、
 * それ以外（文字・母音記号・シャッダ…）が見出しと1つも違わないか。
 *
 * 数字にぶら下がる記号も一致を求める（`1َ` は「ファトハの付いた何かの文字」）。
 */
export function fitsSurface(pattern, surface) {
  const want = clusters(pattern);
  const got = clusters(surface);
  if (want.length !== got.length) return false;
  for (let i = 0; i < want.length; i += 1) {
    const [head, ...marks] = [...want[i]];
    if (SLOT.test(head)) {
      const [letter, ...gotMarks] = [...got[i]];
      if (SLOT.test(letter) || isMark(letter)) return false;
      if (marks.join('') !== gotMarks.join('')) return false;
    } else if (want[i] !== got[i]) {
      return false;
    }
  }
  return true;
}

/**
 * calima が語根の位置を取り違えている型か。
 * 最初の数字より後ろに、弱い子音でも接辞でもない文字（強い子音）が文字のまま出ていれば取り違え。
 */
export function isMisaligned(pattern) {
  let afterSlot = false;
  for (const ch of pattern) {
    if (SLOT.test(ch)) {
      afterSlot = true;
    } else if (afterSlot && !isMark(ch) && !LITERAL_AFTER_SLOT.has(ch)) {
      return true;
    }
  }
  return false;
}

/**
 * 1枚のカードの型を決める。決められなければ理由つきで null。
 *
 * @param {{ lemma_id: string, surface_diac: string, pos: string|null }} card
 * @param {Array<{ lemma_id: string, pattern: string|null, root_id: string|null, proclitics: number }>} analyses
 *   見出しを解析した候補（patterns.json の形）
 * @returns {{ pattern: string|null, reason: 'ok'|'pos'|'no-candidate'|'mismatch'|'misaligned'|'ambiguous' }}
 */
export function pickPattern(card, analyses) {
  if (!PATTERN_POS.has(card.pos)) return { pattern: null, reason: 'pos' };
  // 同じレンマで、前接語の付いていない候補だけを見る（`وَبِمَ1ْ2َ3َتهم` のような型を拾わない）。
  // 語根の位置（数字）が1つも無い「型」は語そのものなので採らない（أَيّ の型が `أَيّ`）
  const candidates = (analyses ?? []).filter(
    (a) => a.lemma_id === card.lemma_id && a.proclitics === 0 && typeof a.pattern === 'string' && SLOT.test(a.pattern),
  );
  if (candidates.length === 0) return { pattern: null, reason: 'no-candidate' };

  const fitting = new Set();
  for (const a of candidates) {
    const fits = a.root_id
      ? fillPattern(a.pattern, a.root_id) === card.surface_diac
      : fitsSurface(a.pattern, card.surface_diac);
    if (fits) fitting.add(a.pattern);
  }
  // 取り違えた型は外してから数える（正しい型も並んでいれば、そちらを採る）
  const aligned = [...fitting].filter((pattern) => !isMisaligned(pattern));
  if (aligned.length === 1) return { pattern: aligned[0], reason: 'ok' };
  if (aligned.length > 1) return { pattern: null, reason: 'ambiguous' };
  return { pattern: null, reason: fitting.size > 0 ? 'misaligned' : 'mismatch' };
}

// ---- 解析器の呼び出し ---------------------------------------------------------

/** 中間ファイル。calima の解析結果なので .gitignore 対象（/.cache/） */
function cacheFile() {
  return path.join(PATHS.cache, 'patterns.json');
}

/** 型を決めるのに要る列だけ残す。gloss_en は持たない */
function shape(body) {
  return (body.analyses ?? []).map((a) => ({
    lemma_id: a.lemma_id,
    pattern: a.pattern ?? null,
    root_id: a.root_id ?? null,
    proclitics: a.proclitics?.length ?? 0,
  }));
}

function loadCache() {
  try {
    return JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
  } catch {
    return {};
  }
}

function saveCache(cache) {
  fs.mkdirSync(PATHS.cache, { recursive: true });
  // キーをソートして書く（A-1）
  const sorted = {};
  for (const key of Object.keys(cache).sort()) sorted[key] = cache[key];
  fs.writeFileSync(cacheFile(), JSON.stringify(sorted, null, 2) + '\n');
}

/**
 * レンマの付いたカードに型を付ける（`card.pattern`）。それ以外のカードは null。
 *
 * 見出しはこの時点で確定していること（見出しの差し替え・動詞の語末の َ を済ませたあと）。
 * 型は**カードに出る見出し**を書き表すものだからである。
 *
 * @returns 内訳（REPORT.md に出す）
 */
export function attachPatterns(cards, { refresh = false, log = () => {} } = {}) {
  const surfaces = [
    ...new Set(cards.filter((card) => card.lemma_id).map((card) => card.surface_diac)),
  ]
    .filter((surface) => Buffer.byteLength(surface, 'utf8') <= MAX_WORD_BYTES && !/\s/.test(surface))
    .sort();

  const cache = refresh ? {} : loadCache();
  const missing = surfaces.filter((surface) => !(surface in cache));
  if (missing.length > 0) {
    const fetched = runMorphcli(missing, { log, shape });
    for (const surface of missing) {
      const got = fetched.get(surface);
      // 投げたのに返ってこない語があれば止める（空候補は [] として返ってくるのが正しい）
      if (!got) throw new Error(`morphcli が応答を返さなかった語がある（型）: ${surface}`);
      cache[surface] = got;
    }
    saveCache(cache);
  }
  log(`  型: ${surfaces.length} 見出し（morphcli 呼び出し ${missing.length} 件、残りはキャッシュ）`);

  const counts = { ok: 0, pos: 0, 'no-candidate': 0, mismatch: 0, misaligned: 0, ambiguous: 0, noLemma: 0 };
  const glossed = { total: 0, withPattern: 0 };
  for (const card of cards) {
    if (!card.lemma_id) {
      card.pattern = null;
      counts.noLemma += 1;
    } else {
      const { pattern, reason } = pickPattern(card, cache[card.surface_diac]);
      card.pattern = pattern;
      counts[reason] += 1;
    }
    if (card.gloss_ja) {
      glossed.total += 1;
      if (card.pattern) glossed.withPattern += 1;
    }
  }
  return { counts, glossed, total: cards.length };
}
