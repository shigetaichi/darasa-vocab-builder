// scripts/build-vocab/clean.mjs
//
// `arabic` フィールドの汚れを抽出側で吸収する（CLAUDE.md A-5 / PHASE4-PLAN.md §4.1）。
//
//   1. 括弧内注記を分離   "أُذُنٌ (ج: آذَانٌ)" → 見出し "أُذُنٌ" ＋ 注記 "複数形: آذَانٌ"
//   2. スラッシュで分割    "بَنْكٌ / مَصْرِفٌ"  → 2枚のカード（同義の別語である）
//   3. タンウィーンは落とさない ← 解析器が SearchKey / LookupKey で吸収する
//
// ⚠️ **タンウィーンを自前で剥がさない**（CLAUDE.md B-3 / PHASE4-PLAN.md §4.1）。
//    アリフ異形や ة の変換もここでは一切やらない。

/**
 * 母音記号（ハラカ・タンウィーン・スキューン・シャッダ・上付きアリフ）。
 *
 * `src/components/Arabic.tsx` の removeDiacritics と**同じ文字クラス**である。
 * 教材ページとカードで同じ語が違う姿になってはいけない（CLAUDE.md A-6）。
 *
 * 字の異形（أ／ا、ة／ه）は**触らない**。それは解析器の正規化の仕事であり、
 * ここで真似すると段階1が潰したバグが戻ってくる（CLAUDE.md B-3）。
 */
const DIACRITICS = /[ً-ٰٟ]/g;

/** 母音記号だけを落とす。字の異形は変えない */
export function stripDiacritics(text) {
  return text.replace(DIACRITICS, '');
}

/** 括弧（半角・全角の両方） */
const PAREN = /\s*[(（]([^)）]*)[)）]\s*/g;

/**
 * ラテン文字だけで書かれた括弧内容 = 翻字。見出しにも注記にも残さない。
 * 文字クラス: 基本ラテン ＋ 補助（À-ɏ）＋ 修飾文字（ʰ-˿）＋ 学術翻字の結合記号。
 */
const LATIN_ONLY =/^[A-Za-zÀ-ɏʰ-˿'’ʾʿ̱̣̄̌\s.,'-]+$/;

/** "ج: آذَانٌ" の "ج" は جَمْع（複数）の略。教材の表記に合わせて日本語に開く */
const PLURAL_MARK = /^ج\s*[:：]\s*/;

/**
 * 括弧内注記を見出しから分離する。
 *
 * @returns {{headword: string, notes: string[], dropped: string[]}}
 *   notes    カードの `note` に載せる注記（表示する）
 *   dropped  捨てた括弧内容（翻字など。レポートに出す）
 */
export function splitParenthetical(raw) {
  const notes = [];
  const dropped = [];

  const headword = raw
    .replace(PAREN, (_match, inner) => {
      const body = inner.trim();
      if (body === '' || body === '-') {
        dropped.push(body);
      } else if (PLURAL_MARK.test(body)) {
        notes.push(`複数形: ${body.replace(PLURAL_MARK, '').trim()}`);
      } else if (LATIN_ONLY.test(body)) {
        // 翻字。`لَوْنٌ (lawn)` の "lawn" がこれ。
        // 見出しに残すと解析器に通らず、Buckwalter でなくとも読み手を惑わせる
        dropped.push(body);
      } else {
        notes.push(body);
      }
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();

  return { headword, notes, dropped };
}

/**
 * スラッシュで分割する。
 *
 * `بَنْكٌ / مَصْرِفٌ` を1枚にすると「どちらを答えれば正解か」が決まらない
 * （PHASE4-PLAN.md §4.1）。**必ず別カードにする。**
 */
export function splitAlternatives(headword) {
  return headword
    .split('/')
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part !== '');
}

/**
 * 抽出した1項目を、0枚以上の「見出し候補」に変換する。
 *
 * 返り値の順序は決定的（括弧を外し、スラッシュを左から）。
 * **card_id の採番がこの順序に依る。**
 */
export function cleanItem(item) {
  const { headword, notes, dropped } = splitParenthetical(item.arabic);
  const parts = splitAlternatives(headword);

  return parts.map((surface, partIndex) => ({
    vocabPath: item.vocabPath,
    component: item.component,
    itemIndex: item.index,
    partIndex,
    partCount: parts.length,
    raw: item.arabic,
    surface,
    // 注記は分割後の全カードに付ける（"أُذُنٌ (ج: آذَانٌ)" は分割されないので実害はない）
    notes,
    dropped,
    translation: item.translation,
    detail: item.detail,
    /** 複数語（空白を含む）は /v1/analyze の対象外。API は語を1つしか受け取らない */
    multiword: /\s/.test(surface),
  }));
}
