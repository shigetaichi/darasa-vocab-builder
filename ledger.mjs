// scripts/build-vocab/ledger.mjs
//
// `darasa-morph` の台帳を読む（VOCAB-DATA.md §2）。
// いずれもヘッダ行なし・コメント行なし・LF・UTF-8。
//
// ⚠️ **このリポジトリにコピーしない。** 隣から読むだけである（VOCAB-DATA.md §0）。

import fs from 'node:fs';

function readTsv(file, columns) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(
        `台帳が無い: ${file}\n` +
          `  cd ../darasa-morph && make fetch-db && make fetch-freq && make handoff\n` +
          `  （VOCAB-DATA.md §0）`,
      );
    }
    throw err;
  }
  const rows = [];
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const cells = line.split('\t');
    const row = {};
    columns.forEach((name, i) => {
      row[name] = cells[i] === undefined || cells[i] === '' ? null : cells[i];
    });
    rows.push(row);
  }
  return rows;
}

/**
 * lexicon.tsv — 語彙の正本。
 * `lemma_id \t diac \t bare \t key \t root_id \t pos \t gloss_en`
 *
 * ⚠️ gloss_en は下訳の材料でしかない。**cards.json には入れない**（CLAUDE.md ライセンス節）。
 */
export function readLexicon(file) {
  const rows = readTsv(file, ['lemma_id', 'diac', 'bare', 'key', 'root_id', 'pos', 'gloss_en']);
  const byId = new Map();
  for (const row of rows) byId.set(row.lemma_id, row);
  return { rows, byId };
}

/**
 * lemma-freq.tsv — 頻度台帳。
 * `lemma_id \t freq \t rank \t root_id \t pos \t diac`
 *
 * ⚠️ **root_id / pos / diac は採り方の違う付録である**（VOCAB-DATA.md §2）。
 *    ここから取るのは `lemma_id` と `rank` だけにする。
 * ⚠️ **freq / rank を cards.json に持ち込まない**（PHASE4-PLAN.md §4.14）。
 *    「どの語をどの順で入れるか」を決めるためだけに使う。
 */
export function readFrequencyOrder(file) {
  const rows = readTsv(file, ['lemma_id', 'freq', 'rank', 'root_id', 'pos', 'diac']);
  // rank 昇順が入力の並びだが、依存しないで並べ直す（決定性のため）
  return rows
    .map((row) => ({ lemma_id: row.lemma_id, rank: Number(row.rank), freq: Number(row.freq) }))
    .sort((a, b) => a.rank - b.rank || (a.lemma_id < b.lemma_id ? -1 : 1));
}

/**
 * lexicon-collisions.tsv — `key` が衝突するレンマ。
 * `key \t count \t lemma_id`（1メンバ1行）
 */
export function readCollisions(file) {
  const rows = readTsv(file, ['key', 'count', 'lemma_id']);
  const byKey = new Map();
  for (const row of rows) {
    if (!byKey.has(row.key)) byKey.set(row.key, []);
    byKey.get(row.key).push(row.lemma_id);
  }
  return byKey;
}
