// citation.mjs
//
// 動詞の見出しを**完了形3人称男性単数**（ذَهَبَ）で出す。
//
// なぜ要るか:
//   calima の lex キーは、動詞の語末の短母音を持たない（`ذَهَب-a_1` の見出しは ذَهَب）。
//   教材は動詞を ذَهَبَ と書くので、**教材ページとカードで同じ語が違う姿になる**。
//   しかも語末の母音が無いと、同じ綴りの名詞と見出しが完全に一致する
//   （ذَهَب「行く」と ذَهَب「金」、نَظَر「見る」と نَظَر「視線」、ذَكَر「述べる」と ذَكَر「男性」）。
//   母音を付けても区別できない組になり、verify が両方に訳語を付けることを止める
//   ので、片方はカードとして出せなかった。
//
//   以前は `surface-overrides.tsv` に1語ずつ書いて直していた（طَلَبَ / حَدَثَ）。
//   同じ理由の行が増えていくだけなので、規則にした。
//
// ⚠️ **lemma_id も bare も key も動かさない。** 足すのは語末の َ（ファトハ）1つだけで、
//    無母音の形は変わらない。card_id は lemma_id から作るので変わらない（CLAUDE.md A-1）。
//    無母音の衝突判定（`key`）も、足す前と同じ組で行われる（A-6）。
//
// ⚠️ **適用は解決（resolve.mjs）と見出しの差し替え（surface-overrides.mjs）の後。**
//    人が書いた差し替えはこの規則より優先し、差し替えたレンマには触らない。
//    規則と同じ見出しを書いた差し替えの行は、もう要らない行なので
//    surface-overrides.mjs が止める。

/** ファトハ（َ） */
const FATHA = '\u064E';
/** シャッダ（ّ）。データは「シャッダ → 母音」の順で書いてある（ظَلَّ）。それに揃える */
const SHADDA = '\u0651';

/** 母音記号。diacritics.mjs と同じ文字クラス（ハラカ・タンウィーン・スクーン・シャッダ・上付きアリフ） */
const MARK = /[\u064B-\u065F\u0670]/;

/** 短母音とタンウィーン（ً ٌ ٍ َ ُ ِ） */
const VOWEL = /[\u064B-\u0650]/;

/** アラビア文字の字母（ハムザ〜ヤー、アリフ・ワスラ） */
const LETTER = /[\u0621-\u063A\u0641-\u064A\u0671]/;

/**
 * 語末が長母音の字で終わる動詞。完了形3人称男性単数に短母音は付かない
 * （رَأَى・مَشَى・دَعا）。
 */
const LONG_VOWEL_END = new Set(['\u0627', '\u0649', '\u0622']); // ا ى آ

/**
 * 台帳の動詞の見出しを、完了形3人称男性単数の形にする。
 *
 * - 子音字で終わる   → َ を足す（ذَهَب → ذَهَبَ、قَرَأ → قَرَأَ、جاء → جاءَ、بَقِي → بَقِيَ）
 * - シャッダで終わる → シャッダの後に َ を足す（ظَنّ → ظَنَّ）
 * - ا・ى・آ で終わる → そのまま（رَأَى、دَعا）
 * - 既に母音記号で終わる → そのまま（لَيْسَ）
 * - ـَو・ـَي（ファトハの後の و・ي）で終わる → そのまま。
 *   完了形なら ـَا・ـَى になるはずの形で、َ を足すと実在しない形になる（شَأَو）
 *
 * @param {string} diac 台帳の `diac`
 * @returns {string}
 */
export function verbCitationForm(diac) {
  if (!diac) return diac;
  const last = diac.at(-1);

  // シャッダで終わる。ただし「母音 → シャッダ」の順で書かれた語末（NFC の並び）は
  // 既に母音を持っているので足さない。データには両方の並びがある
  if (last === SHADDA) return VOWEL.test(diac.at(-2) ?? '') ? diac : diac + FATHA;
  if (MARK.test(last)) return diac;
  if (!LETTER.test(last)) return diac;
  if (LONG_VOWEL_END.has(last)) return diac;
  if ((last === '\u0648' || last === '\u064A') && diac.at(-2) === FATHA) return diac;

  return diac + FATHA;
}

/**
 * 台帳の動詞（`pos: verb`）の見出しを、その場で完了形3人称男性単数に書き換える
 * （byId と rows は同じ実体）。
 *
 * @param {{rows: object[]}} lexicon readLexicon の戻り値
 * @param {Set<string>} [overridden] 見出しを人が差し替えたレンマ。**触らない**
 * @returns {Set<string>} 書き換えたレンマの lemma_id（レポート用）
 */
export function applyVerbCitationForms(lexicon, overridden = new Set()) {
  const changed = new Set();
  for (const row of lexicon.rows) {
    if (row.pos !== 'verb') continue;
    if (overridden.has(row.lemma_id)) continue;
    const form = verbCitationForm(row.diac);
    if (form === row.diac) continue;
    row.diac = form;
    changed.add(row.lemma_id);
  }
  return changed;
}
