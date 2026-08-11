// homographs.mjs
//
// 見出しが同じ別レンマを集める。
//
// **母音を付けても品詞を併記しても区別できない組がある。**
// `عَيْن_2`（目）と `عَيْن_3`（泉）と `عَيْن_4`（文字名）は、学習者から見て
// 見分けられるのが**訳語だけ**になる。だから訳す側にも確認する側にも
// 相手の `gloss_en` を渡す必要がある。
//
// ⚠️ **突き合わせるのは `diac`（母音付きの見出し）である。** `key`（無母音）ではない。
//    `key` で寄せると `عَيَّن_1`（任命する）まで同じ組に入るが、あれは見出しが違うので
//    学習者は区別できる。過剰に「訳し分けが要る」と判定すると、
//    下訳の確信度が理由もなく下がる（`confidenceCeiling`）。
//
// ⚠️ 照合は **NFC 正規化**で行う。calima は shadda を母音記号の前に置くが
//    Unicode の正準順序は逆なので、経由するファイルによって並びが入れ替わる。
//    索引の値は**台帳の原形**にする（`lemma_id` は結合キーなのでバイト一致が要る）。

/**
 * 見出し（diac）ごとのレンマ索引を作る。
 *
 * @param {{rows: object[]}} lexicon  readLexicon の戻り値
 * @param {{among?: Set<string>|null}} [options]
 *   among: この集合にある lemma_id だけを索引に入れる（例: カードになっているレンマ）。
 *          null なら台帳の全レンマ
 * @returns {Map<string, string[]>} NFC 正規化した diac → lemma_id[]（台帳の原形）
 */
export function buildHomographIndex(lexicon, options = {}) {
  const { among = null } = options;
  const index = new Map();
  for (const row of lexicon.rows) {
    if (!row.diac) continue;
    if (among && !among.has(row.lemma_id)) continue;
    const key = row.diac.normalize('NFC');
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(row.lemma_id);
  }
  return index;
}

/**
 * あるレンマと見出しが同じ、**別の**レンマを返す。
 *
 * @param {string} lemmaId
 * @param {{byId: Map}} lexicon
 * @param {Map<string, string[]>} index  buildHomographIndex の戻り値
 * @returns {{lemma_id: string, diac: string, pos: string, gloss_en: string}[]}
 */
export function homographsOf(lemmaId, lexicon, index) {
  const self = lexicon.byId.get(lemmaId);
  if (!self || !self.diac) return [];
  const siblings = index.get(self.diac.normalize('NFC')) ?? [];
  const out = [];
  for (const id of siblings) {
    if (id === lemmaId) continue;
    const row = lexicon.byId.get(id);
    if (!row) continue;
    out.push({
      lemma_id: id,
      diac: row.diac,
      pos: row.pos ?? '',
      gloss_en: row.gloss_en ?? '',
    });
  }
  return out;
}
