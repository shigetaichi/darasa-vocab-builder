// units.mjs
//
// 頻度語の束（`darasa-vocab-cards/units.tsv`）。
//
//   units.tsv  unit \t lemma_id \t theme
//
// なぜ要るか:
//   教材の語が尽きると、頻度順の語が品詞も話題もばらばらに出てくる
//   （フォーラム／〜である／部分／第一の／〜の間に／大統領…）。
//   「秩序のない単語がどんどん出てくるだけで覚えにくい」という訴えは、ここに集中していた。
//   頻度語を 15〜30 語ほどの束にまとめ、束ごとに入れる。束の名前は cards.json の `unit` に入り、
//   サイトがカードの答えの面に出す。
//
// 並べ方:
//   - 束の順     = この表で束が**最初に現れた順**
//   - 束の中     = 頻度順（生成時に並べ替える。表の行の順は効かない）
//   - 束に入っていない頻度語は、**すべての束のあと**に頻度順で続く
//   - 入れられるのは頻度補充のカードだけ。教材の語は教材のページの並びで、
//     include.tsv の語は頻度順より前に出る（どちらもここでは動かさない）
//
// theme 列（任意）:
//   束は**話題**でまとめる。同じ場面に一緒に出る語で、品詞が混ざる（空港・切符・遅れる）。
//   ところが話題の中にも**同じ種類の語**が混ざることがある（国籍の形容詞・数・方角…）。
//   同じ種類の語を同じ日にまとめて出すと、取り違えが増える条件そのものになる。
//   theme を書いた語は、教材の同じ種類のページと同じく「同じ theme は1日 N 枚まで」になり、
//   サイトは同じ日の中でも続けて出さない。教材のテーマ名と同じ名前を書けば、
//   その日の上限を教材のページと分け合う（同じ種類の語なので、それが正しい）。
//
// ⚠️ **並べ替えるだけである。card_id は変わらない**（card_id は位置に依らない）。
// ⚠️ 頻度の数値は表にも cards.json にも書かない。並び順だけが頻度の情報を担う。

import fs from 'node:fs';

/** theme に使える綴り。教材のテーマ名（colors / countries-nationalities）と同じ形 */
const THEME_PATTERN = /^[a-z][a-z0-9-]*$/;

/**
 * `units.tsv` を読む。無ければ空（束が無いのは正常。頻度順のまま並ぶ）。
 *
 * ⚠️ lemma_id の綴りは**台帳の原形**で書いてあること。NFC で正規化された id は
 *    台帳と突き合わず、ここで止まる（shadda と母音記号の並びが入れ替わる）。
 */
export function readUnitsTsv(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const rows = [];
  text.split('\n').forEach((line, at) => {
    if (line === '' || line.startsWith('#')) return;
    const [unit, lemma_id, theme] = line.split('\t');
    rows.push({
      unit: (unit ?? '').trim(),
      lemma_id: (lemma_id ?? '').trim(),
      theme: (theme ?? '').trim() || null,
      _line: at + 1,
    });
  });
  return rows;
}

/**
 * 束の指定を検査する。**矛盾があれば止める。**
 *
 * @param {object[]} rows  readUnitsTsv の戻り値
 * @param {{byId: Map}} lexicon
 * @param {{frequencyIds: Set<string>, vocabCardIds: Set<string>, includeIds: Set<string>,
 *          excludedIds: Set<string>}} ctx
 *        frequencyIds: 頻度補充のカードになった lemma_id
 *        vocabCardIds: 教材カードの card_id（`lex:` を含む）
 *        includeIds:   include.tsv の lemma_id
 *        excludedIds:  exclude.tsv で外した lemma_id
 * @returns {{order: string[], unitOf: Map<string, string>, themeOf: Map<string, string>}}
 *   order:   束の名前（並べる順）
 *   unitOf:  lemma_id → 束の名前
 *   themeOf: lemma_id → theme（書いてある行だけ）
 */
export function checkUnits(rows, lexicon, ctx) {
  const { frequencyIds, vocabCardIds, includeIds, excludedIds } = ctx;
  const order = [];
  const unitOf = new Map();
  const themeOf = new Map();

  for (const row of rows) {
    const where = `units.tsv の ${row._line} 行目`;

    if (!row.unit) throw new Error(`${where}: 束の名前が空である`);
    if (!row.lemma_id) throw new Error(`${where}: lemma_id が空である（束 ${row.unit}）`);
    if (unitOf.has(row.lemma_id)) {
      // 1語は1つの束にしか入らない。2つに書くと、どちらの位置に出すか決まらない
      throw new Error(
        `${where}: lemma_id が重複している: ${row.lemma_id}` +
          `（束 ${unitOf.get(row.lemma_id)} と ${row.unit}）`,
      );
    }
    if (!lexicon.byId.has(row.lemma_id)) {
      throw new Error(
        `${where}: lemma_id が台帳に無い: ${row.lemma_id}\n` +
          '  綴りは台帳の原形で書くこと。NFC で正規化すると突き合わない',
      );
    }
    if (vocabCardIds.has(`lex:${row.lemma_id}`)) {
      throw new Error(
        `${where}: 教材の語は束に入れない: ${row.lemma_id}\n` +
          '  教材の語は教材のページの並びで入る。束が並べ替えるのは頻度補充の語だけである',
      );
    }
    if (includeIds.has(row.lemma_id)) {
      throw new Error(
        `${where}: include.tsv の語は束に入れない: ${row.lemma_id}\n` +
          '  include.tsv の語は頻度順より前に出る。束に入れると後ろへ下がってしまう',
      );
    }
    if (excludedIds.has(row.lemma_id)) {
      throw new Error(`${where}: exclude.tsv で外した語である: ${row.lemma_id}（どちらかを消すこと）`);
    }
    if (!frequencyIds.has(row.lemma_id)) {
      // 頻度の範囲外か、品詞が対象外。範囲を狭めたときに古い行が黙って残らないよう止める
      throw new Error(
        `${where}: 頻度補充のカードになっていない: ${row.lemma_id}\n` +
          '  頻度の範囲外か、品詞が対象外である。行を消すこと',
      );
    }
    if (row.theme !== null && !THEME_PATTERN.test(row.theme)) {
      throw new Error(
        `${where}: theme の綴りが不正: ${row.theme}（小文字の英字・数字・ハイフンだけ。例 countries-nationalities）`,
      );
    }

    if (!order.includes(row.unit)) order.push(row.unit);
    unitOf.set(row.lemma_id, row.unit);
    if (row.theme !== null) themeOf.set(row.lemma_id, row.theme);
  }
  return { order, unitOf, themeOf };
}

/**
 * 頻度補充のカードを束の順に並べ替え、`unit` と `theme` を付ける。
 *
 * @param {Map<string, object>} freqCards  頻度順に並んだ頻度補充のカード（card_id → カード）
 * @param {{order: string[], unitOf: Map, themeOf: Map}} units  checkUnits の戻り値
 * @returns {Map<string, object>} 並べ替えたカード（同じオブジェクトに unit / theme を書き込む）
 */
export function arrangeByUnits(freqCards, units) {
  const { order, unitOf, themeOf } = units;
  const rankOfUnit = new Map(order.map((name, i) => [name, i]));
  const bucket = order.map(() => []);
  const rest = [];

  // 元の並び（頻度順）を保ったまま、束ごとの箱に振り分ける。
  // Array.prototype.sort に頼らないのは、安定性の話を持ち込まないため
  for (const card of freqCards.values()) {
    const unit = unitOf.get(card.lemma_id) ?? null;
    card.unit = unit;
    if (themeOf.has(card.lemma_id)) card.theme = themeOf.get(card.lemma_id);
    if (unit === null) rest.push(card);
    else bucket[rankOfUnit.get(unit)].push(card);
  }

  const out = new Map();
  for (const card of [...bucket.flat(), ...rest]) out.set(card.card_id, card);
  return out;
}

/**
 * 束の中身をレポート用にまとめる。
 *
 * @returns {{name: string, cards: number, glossed: number, themes: Record<string, number>}[]}
 */
export function summarizeUnits(cards, order) {
  const byUnit = new Map(order.map((name) => [name, { name, cards: 0, glossed: 0, themes: {} }]));
  for (const card of cards) {
    if (!card.unit) continue;
    const entry = byUnit.get(card.unit);
    entry.cards += 1;
    if (card.gloss_ja) entry.glossed += 1;
    if (card.theme) entry.themes[card.theme] = (entry.themes[card.theme] ?? 0) + 1;
  }
  return [...byUnit.values()];
}
