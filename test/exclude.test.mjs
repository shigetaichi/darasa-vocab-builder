// 頻度補充から外すレンマ（exclude.tsv）

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readExcludeTsv, checkExclusions, partitionExclusions } from '../exclude.mjs';
import { buildFrequencyCards } from '../cards.mjs';

/**
 * 台帳の一部。`لَيِس-a_1`（勇敢である）は ليس「〜ではない」の頻度を吸って
 * 上位に入った実例そのもの。`لَيْسَ_1` が本来の語
 */
const lexicon = {
  byId: new Map([
    ['لَيِس-a_1', { lemma_id: 'لَيِس-a_1', diac: 'لَيِس', bare: 'ليس', key: 'ليس', root_id: null, pos: 'verb' }],
    ['كِتاب_1', { lemma_id: 'كِتاب_1', diac: 'كِتاب', bare: 'كتاب', key: 'كتاب', root_id: 'ك.ت.ب', pos: 'noun' }],
    ['قَلَم_1', { lemma_id: 'قَلَم_1', diac: 'قَلَم', bare: 'قلم', key: 'قلم', root_id: 'ق.ل.م', pos: 'noun' }],
    ['لَيْسَ_1', { lemma_id: 'لَيْسَ_1', diac: 'لَيْسَ', bare: 'ليس', key: 'ليس', root_id: null, pos: 'verb' }],
    ['فِي_1', { lemma_id: 'فِي_1', diac: 'فِي', bare: 'في', key: 'في', root_id: null, pos: 'prep' }],
  ]),
};

const freqOrder = [
  { lemma_id: 'فِي_1', rank: 1 },
  { lemma_id: 'لَيِس-a_1', rank: 2 },
  { lemma_id: 'كِتاب_1', rank: 3 },
  { lemma_id: 'قَلَم_1', rank: 4 },
];
const FREQUENCY = { scanTop: 10, pos: ['noun', 'verb', 'adj'], limit: null };

const write = (text) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exclude-test-'));
  const file = path.join(dir, 'exclude.tsv');
  fs.writeFileSync(file, text);
  return file;
};

const ctx = (over = {}) => ({ vocabCardIds: new Set(), includeIds: new Set(), ...over });

// ---------------------------------------------------------------------------

test('ファイルが無くても空で通る（外す指定が無いのは正常）', () => {
  assert.deepEqual(readExcludeTsv('/does/not/exist.tsv'), []);
});

test('コメントと空行を飛ばして読み、行番号を持つ', () => {
  const file = write('# コメント\n\nلَيِس-a_1\tليس の頻度を吸っている\n');
  const rows = readExcludeTsv(file);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lemma_id, 'لَيِس-a_1');
  assert.equal(rows[0].reason, 'ليس の頻度を吸っている');
  assert.equal(rows[0]._line, 3);
});

test('外したレンマは頻度補充に入らず、ほかのカードは動かない', () => {
  const rows = [{ lemma_id: 'لَيِس-a_1', reason: '理由', _line: 1 }];
  const excluded = checkExclusions(rows, lexicon, ctx());
  const taken = new Set();
  const before = buildFrequencyCards(freqOrder, lexicon, taken, FREQUENCY);
  const after = buildFrequencyCards(
    freqOrder,
    lexicon,
    new Set([...taken, ...[...excluded].map((id) => `lex:${id}`)]),
    FREQUENCY,
  );
  assert.deepEqual([...before.keys()], ['lex:لَيِس-a_1', 'lex:كِتاب_1', 'lex:قَلَم_1']);
  assert.deepEqual([...after.keys()], ['lex:كِتاب_1', 'lex:قَلَم_1']);
  // card_id は位置に依らない。残ったカードの中身は1バイトも変わらない
  for (const id of after.keys()) assert.deepEqual(after.get(id), before.get(id));
});

test('台帳に無い lemma_id は止める（NFC で正規化した綴りの検出）', () => {
  const rows = [{ lemma_id: 'لَيِس-a_9', reason: '理由', _line: 4 }];
  assert.throws(() => checkExclusions(rows, lexicon, ctx()), /台帳に無い.*4 行目|4 行目.*台帳に無い/s);
});

test('理由の無い行は止める', () => {
  const rows = [{ lemma_id: 'لَيِس-a_1', reason: '', _line: 2 }];
  assert.throws(() => checkExclusions(rows, lexicon, ctx()), /理由が空/);
});

test('重複した行は止める', () => {
  const rows = [
    { lemma_id: 'لَيِس-a_1', reason: '理由', _line: 1 },
    { lemma_id: 'لَيِس-a_1', reason: '理由', _line: 2 },
  ];
  assert.throws(() => checkExclusions(rows, lexicon, ctx()), /重複/);
});

test('教材の語は外せない（overrides.tsv で直す）', () => {
  const rows = [{ lemma_id: 'كِتاب_1', reason: '理由', _line: 1 }];
  assert.throws(
    () => checkExclusions(rows, lexicon, ctx({ vocabCardIds: new Set(['lex:كِتاب_1']) })),
    /教材の語は外せない/,
  );
});

test('include.tsv と同じレンマは止める', () => {
  const rows = [{ lemma_id: 'لَيْسَ_1', reason: '理由', _line: 1 }];
  assert.throws(
    () => checkExclusions(rows, lexicon, ctx({ includeIds: new Set(['لَيْسَ_1']) })),
    /include\.tsv にもある/,
  );
});

test('効いた行と効かなかった行を分ける（範囲外・品詞が対象外は止めない）', () => {
  const rows = [
    { lemma_id: 'لَيِس-a_1', reason: '頻度を吸っている', _line: 1 },
    // 前置詞は頻度補充の品詞に入らないので、外さなくてもカードにならない
    { lemma_id: 'فِي_1', reason: '品詞が対象外', _line: 2 },
  ];
  const excluded = checkExclusions(rows, lexicon, ctx());
  assert.equal(excluded.size, 2);
  const wouldBe = new Set(buildFrequencyCards(freqOrder, lexicon, new Set(), FREQUENCY).keys());
  const { applied, unused } = partitionExclusions(rows, wouldBe);
  assert.deepEqual(applied.map((e) => e.lemma_id), ['لَيِس-a_1']);
  assert.deepEqual(unused.map((e) => e.lemma_id), ['فِي_1']);
});
