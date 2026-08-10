// diacritics.mjs
//
// 母音記号の除去。`clean.mjs`（括弧・スラッシュの分離）から**この関数だけ**を
// 引き継いだものである。分離の側は MDX を読む処理なので `arabic` に残った。
//
// ⚠️ 字の異形（أ／ا、ة／ه）は**触らない**。それは解析器の正規化の仕事であり、
//    ここで真似すると段階1が潰したバグが戻ってくる（CLAUDE.md B-3）。

/**
 * 母音記号（ハラカ・タンウィーン・スキューン・シャッダ・上付きアリフ）。
 *
 * `arabic/src/components/Arabic.tsx` の removeDiacritics と**同じ文字クラス**である。
 * 教材ページとカードで同じ語が違う姿になってはいけない（CLAUDE.md A-6）。
 *
 * ⚠️ この文字クラスは2つのリポジトリに写しがある（ここと `Arabic.tsx`）。
 *    片方だけ変えると `surface_bare` が台帳の `bare` と食い違う。
 *    `test/diacritics.test.mjs` が台帳 38,568 行で突き合わせて見張っている。
 */
const DIACRITICS = /[\u064B-\u065F\u0670]/g;

/** 母音記号だけを落とす。字の異形は変えない */
export function stripDiacritics(text) {
  return text.replace(DIACRITICS, '');
}
