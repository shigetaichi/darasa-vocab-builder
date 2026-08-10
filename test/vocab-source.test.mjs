// vocab-source.tsv の読み込み（MIGRATION-REPOS.md M1 / M2）
//
// ここが守っているのは2つだけである。
//   1. 行を並べ替えない（card_id の連番が出現順に依る。CLAUDE.md A-1）
//   2. #mdx 行を落としたまま通さない（cards.json の version が動く）

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readVocabSource } from '../vocab-source.mjs';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

/** 一時ファイルに書いて読ませる */
function read(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vocab-source-'));
  const file = path.join(dir, 'vocab-source.tsv');
  fs.writeFileSync(file, text);
  try {
    return readVocabSource(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const HEADER =
  '# vocab-source.tsv — 教材語彙\n' +
  `#items\t358\n` +
  `#mdx\ttopics/07-colors\t${HASH_A}\n` +
  `#mdx\ttopics/06-body\t${HASH_B}\n`;

test('列を読む。空欄は null / 空配列になる', () => {
  const { entries, files, itemCount } = read(
    HEADER +
      `مَكْتَبَة\t図書館\ttopics/07-colors\tcolors\t\n` +
      `أُذُن\t耳\ttopics/06-body\tbody\t複数形: آذَان\n`,
  );
  assert.equal(files, 2);
  assert.equal(itemCount, 358);
  assert.deepEqual(entries[0], {
    vocabPath: 'topics/07-colors',
    surface: 'مَكْتَبَة',
    notes: [],
    translation: '図書館',
    theme: 'colors',
    multiword: false,
  });
  assert.deepEqual(entries[1].notes, ['複数形: آذَان']);
});

test('行の順序を保つ（並べ替えると card_id が動く）', () => {
  const { entries } = read(
    HEADER +
      `ج\t三\ttopics/07-colors\tcolors\t\n` +
      `ب\t二\ttopics/07-colors\tcolors\t\n` +
      `أ\t一\ttopics/06-body\tbody\t\n`,
  );
  assert.deepEqual(entries.map((e) => e.surface), ['ج', 'ب', 'أ']);
});

test('注記は ` / ` で複数に割れる（cards.mjs が同じ区切りで組み直す）', () => {
  const { entries } = read(HEADER + `أ\t一\ttopics/07-colors\tcolors\t注記A / 注記B\n`);
  assert.deepEqual(entries[0].notes, ['注記A', '注記B']);
});

test('複数語は multiword になる（/v1/analyze に投げない）', () => {
  const { entries } = read(HEADER + `جَوَازُ سَفَرٍ\tパスポート\ttopics/07-colors\tcolors\t\n`);
  assert.equal(entries[0].multiword, true);
});

test('#mdx が1行も無ければ失敗する（version が動くため）', () => {
  assert.throws(
    () => read(`#items\t358\n` + `أ\t一\ttopics/07-colors\tcolors\t\n`),
    /#mdx 行が1つも無い/,
  );
});

test('#mdx の無い vocab_path があれば失敗する', () => {
  assert.throws(
    () => read(HEADER + `أ\t一\tscenes/01-airport\tairport\t\n`),
    /#mdx 行の無い vocab_path/,
  );
});

test('#mdx のハッシュが sha256 でなければ失敗する', () => {
  assert.throws(() => read(`#mdx\ttopics/07-colors\tdeadbeef\n`), /sha256 ではない/);
});

test('theme が vocab_path と食い違えば失敗する（黙って直さない）', () => {
  assert.throws(
    () => read(HEADER + `أ\t一\ttopics/07-colors\tbody\t\n`),
    /theme が vocab_path と食い違う/,
  );
});

test('列数が合わない行で失敗する', () => {
  assert.throws(() => read(HEADER + `أ\t一\n`), /列が 2 個ある/);
});

test('ファイルが無ければ書き出し手順を示して失敗する', () => {
  assert.throws(() => readVocabSource('/nonexistent/vocab-source.tsv'), /make vocab-source/);
});
