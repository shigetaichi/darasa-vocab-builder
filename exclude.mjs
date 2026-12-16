// exclude.mjs
//
// 頻度補充から外すレンマ（`darasa-vocab-cards/exclude.tsv`）。
//
//   exclude.tsv  lemma_id \t 理由
//
// なぜ要るか:
//   頻度台帳は、曖昧な語形の頻度を最尤のレンマへ**全部寄せる**（VOCAB-DATA.md §4.1）。
//   その結果、ありふれた語の頻度が、綴りの同じ珍しい語に吸われることがある。
//
//     ليس「〜ではない」  → لَيِس-a_1「勇敢である」が 103 位に入る
//     أيضاً「〜もまた」  → أَيْض_1「代謝」が 148 位に入る
//
//   訳はそのレンマとしては正しいので、訳語の確認を通ってしまう。ところが学習者は
//   ليس を読むたびに「勇敢」を思い出すことになる。**間隔反復は誤りを定着させる
//   装置でもある**（PHASE4-PLAN.md §4.2）。
//
//   もう1つは、母音を付けても見出しが同じになる組（`ثانِي_1` / `ثانِي_3` など）。
//   答えが一意に決まらないカードは問題として成立しない（CLAUDE.md A-6）。
//
// ⚠️ **これは card_id を減らす操作である。** 外したカードの学習記録は消えない。
//    サイトは cards.json に無い card_id のログを捨てずに保持し、集計から外して
//    注記を出す（PHASE4-PLAN.md §4.13）。それでも、公開後に外すときは影響を確認すること。
//
// ⚠️ **外せるのは頻度補充だけである。** 教材の語が別のレンマに解決されているなら
//    `overrides.tsv` で直す。教材の語を外すと「教材語彙のすべての見出しにカードがある」
//    （Q1 完了条件）が崩れるので、ここで止める。`include.tsv` との矛盾も止める。

import fs from 'node:fs';

/**
 * `exclude.tsv` を読む。無ければ空（入力が無いこと自体は正常）。
 *
 * ⚠️ 綴りは**台帳の原形**で書いてあること。NFC で正規化された id は
 *    台帳と突き合わず、ここで止まる（shadda と母音記号の並びが入れ替わる）。
 */
export function readExcludeTsv(file) {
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
    const [lemma_id, reason] = line.split('\t');
    rows.push({
      lemma_id: (lemma_id ?? '').trim(),
      reason: (reason ?? '').trim(),
      _line: at + 1,
    });
  });
  return rows.filter((row) => row.lemma_id);
}

/**
 * 外す指定を検査して、外す lemma_id の集合を返す。**矛盾があれば止める。**
 *
 * @param {object[]} rows                readExcludeTsv の戻り値
 * @param {{byId: Map}} lexicon
 * @param {{vocabCardIds: Set<string>, includeIds: Set<string>}} ctx
 *        vocabCardIds: 教材カードの card_id（`lex:` を含む）
 *        includeIds:   include.tsv の lemma_id
 * @returns {Set<string>} 外す lemma_id
 */
export function checkExclusions(rows, lexicon, ctx) {
  const { vocabCardIds, includeIds } = ctx;
  const out = new Set();

  for (const row of rows) {
    const where = `exclude.tsv の ${row._line} 行目`;

    if (out.has(row.lemma_id)) {
      throw new Error(`${where}: lemma_id が重複している: ${row.lemma_id}`);
    }
    if (!lexicon.byId.has(row.lemma_id)) {
      throw new Error(
        `${where}: lemma_id が台帳に無い: ${row.lemma_id}\n` +
          '  綴りは台帳の原形で書くこと。NFC で正規化すると突き合わない',
      );
    }
    if (!row.reason) {
      // 外した理由が無いと、次に見た人が戻してよいか判断できない
      throw new Error(`${where}: 理由が空である: ${row.lemma_id}`);
    }
    if (vocabCardIds.has(`lex:${row.lemma_id}`)) {
      throw new Error(
        `${where}: 教材の語は外せない: ${row.lemma_id}\n` +
          '  教材の見出しが別のレンマに解決されているなら overrides.tsv で直すこと',
      );
    }
    if (includeIds.has(row.lemma_id)) {
      throw new Error(`${where}: include.tsv にもある: ${row.lemma_id}（どちらかを消すこと）`);
    }
    out.add(row.lemma_id);
  }
  return out;
}

/**
 * 外した結果をレポート用に分ける。
 *
 * @param {object[]} rows             readExcludeTsv の戻り値
 * @param {Set<string>} wouldBeCards  外さなかった場合の頻度補充の card_id
 * @returns {{applied: object[], unused: object[]}}
 *   applied: 実際に頻度補充から外れたもの
 *   unused:  外さなくてもカードにならなかったもの（頻度の範囲外・品詞が対象外）。
 *            **止めない**（頻度の範囲を狭めれば起こりうる）が、古い行が黙って残るので
 *            レポートに出す
 */
export function partitionExclusions(rows, wouldBeCards) {
  const applied = [];
  const unused = [];
  for (const row of rows) {
    const entry = { lemma_id: row.lemma_id, reason: row.reason };
    (wouldBeCards.has(`lex:${row.lemma_id}`) ? applied : unused).push(entry);
  }
  return { applied, unused };
}
