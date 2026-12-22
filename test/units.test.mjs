// 頻度語の束（units.tsv）

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { readUnitsTsv, checkUnits, arrangeByUnits, summarizeUnits } from '../units.mjs';
import { buildFrequencyCards } from '../cards.mjs';
import { serializeCard } from '../serialize.mjs';

const row = (lemma_id, diac, pos = 'noun') => [
  lemma_id,
  { lemma_id, diac, bare: diac, key: diac, root_id: null, pos },
];

/** 頻度順に並んだ6語。束は「暮らし」「政治」の2つを作る */
const lexicon = {
  byId: new Map([
    row('رَئِيس_1', 'رَئِيس'),
    row('مَدِينَة_1', 'مَدِينَة'),
    row('حُكُومَة_1', 'حُكُومَة'),
    row('شارِع_1', 'شارِع'),
    row('سُورِيّ_1', 'سُورِيّ', 'adj'),
    row('مِصْرِيّ_1', 'مِصْرِيّ', 'adj'),
    row('كِتاب_1', 'كِتاب'),
    row('لَيْسَ_1', 'لَيْسَ', 'verb'),
  ]),
};
const freqOrder = [
  'رَئِيس_1',
  'مَدِينَة_1',
  'حُكُومَة_1',
  'شارِع_1',
  'سُورِيّ_1',
  'مِصْرِيّ_1',
].map((lemma_id, i) => ({ lemma_id, rank: i + 1 }));
const FREQUENCY = { scanTop: 10, pos: ['noun', 'verb', 'adj'], limit: null };

const freqCards = () => buildFrequencyCards(freqOrder, lexicon, new Set(), FREQUENCY);

const ctx = (over = {}) => ({
  frequencyIds: new Set(freqOrder.map((f) => f.lemma_id)),
  vocabCardIds: new Set(['lex:كِتاب_1']),
  includeIds: new Set(['لَيْسَ_1']),
  excludedIds: new Set(),
  ...over,
});

const write = (text) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'units-test-'));
  const file = path.join(dir, 'units.tsv');
  fs.writeFileSync(file, text);
  return file;
};

const rowsOf = (...lines) => lines.map(([unit, lemma_id, theme = null], i) => ({
  unit,
  lemma_id,
  theme,
  _line: i + 1,
}));

// ---------------------------------------------------------------------------

test('ファイルが無くても空で通る（束が無いのは正常）', () => {
  assert.deepEqual(readUnitsTsv('/does/not/exist.tsv'), []);
});

test('コメントと空行を飛ばし、theme 列は空なら null として読む', () => {
  const file = write('# 束\n\n暮らし\tمَدِينَة_1\n政治\tسُورِيّ_1\tcountries-nationalities\n');
  assert.deepEqual(readUnitsTsv(file), [
    { unit: '暮らし', lemma_id: 'مَدِينَة_1', theme: null, _line: 3 },
    { unit: '政治', lemma_id: 'سُورِيّ_1', theme: 'countries-nationalities', _line: 4 },
  ]);
});

test('束の順は表に最初に現れた順。束の中は頻度順（表の行の順は効かない）', () => {
  const units = checkUnits(
    rowsOf(['暮らし', 'شارِع_1'], ['政治', 'حُكُومَة_1'], ['暮らし', 'مَدِينَة_1'], ['政治', 'رَئِيس_1']),
    lexicon,
    ctx(),
  );
  assert.deepEqual(units.order, ['暮らし', '政治']);

  const arranged = arrangeByUnits(freqCards(), units);
  assert.deepEqual(
    [...arranged.values()].map((c) => [c.lemma_id, c.unit]),
    [
      // 暮らし（頻度順: مَدِينَة 2位 → شارِع 4位）
      ['مَدِينَة_1', '暮らし'],
      ['شارِع_1', '暮らし'],
      // 政治（رَئِيس 1位 → حُكُومَة 3位）
      ['رَئِيس_1', '政治'],
      ['حُكُومَة_1', '政治'],
      // 束に入っていない語は、すべての束のあとに頻度順
      ['سُورِيّ_1', null],
      ['مِصْرِيّ_1', null],
    ],
  );
});

test('並べ替えても card_id の集合は変わらない（並びは card_id の材料ではない）', () => {
  const before = [...freqCards().keys()].sort();
  const units = checkUnits(rowsOf(['政治', 'مِصْرِيّ_1'], ['暮らし', 'شارِع_1']), lexicon, ctx());
  const after = [...arrangeByUnits(freqCards(), units).keys()].sort();
  assert.deepEqual(after, before);
});

test('束が無ければ頻度順のまま、unit は null', () => {
  const units = checkUnits([], lexicon, ctx());
  const arranged = arrangeByUnits(freqCards(), units);
  assert.deepEqual([...arranged.keys()], [...freqCards().keys()]);
  for (const card of arranged.values()) assert.equal(card.unit, null);
});

test('theme を書いた語だけに theme が付く（同じ種類の語に上限をかけるため）', () => {
  const units = checkUnits(
    rowsOf(
      ['中東', 'سُورِيّ_1', 'countries-nationalities'],
      ['中東', 'مِصْرِيّ_1', 'countries-nationalities'],
      ['中東', 'حُكُومَة_1'],
    ),
    lexicon,
    ctx(),
  );
  const byId = new Map([...arrangeByUnits(freqCards(), units).values()].map((c) => [c.lemma_id, c]));
  assert.equal(byId.get('سُورِيّ_1').theme, 'countries-nationalities');
  assert.equal(byId.get('مِصْرِيّ_1').theme, 'countries-nationalities');
  assert.equal(byId.get('حُكُومَة_1').theme, null);
  assert.equal(byId.get('رَئِيس_1').theme, null);
});

test('cards.json の1枚に unit が出る。束に入っていないカードは null', () => {
  const units = checkUnits(rowsOf(['政治', 'رَئِيس_1']), lexicon, ctx());
  const cards = [...arrangeByUnits(freqCards(), units).values()].map(serializeCard);
  assert.equal(cards[0].unit, '政治');
  assert.equal(cards[1].unit, null);
  // unit は theme の直後に置く（キーの順は serialize.mjs が唯一の正）
  const keys = Object.keys(cards[0]);
  assert.equal(keys[keys.indexOf('theme') + 1], 'unit');
});

// --- 止める場合 -------------------------------------------------------------

test('同じ語を2つの束に書いたら止める（どちらに出すか決まらない）', () => {
  assert.throws(
    () => checkUnits(rowsOf(['暮らし', 'شارِع_1'], ['政治', 'شارِع_1']), lexicon, ctx()),
    /lemma_id が重複している.*暮らし.*政治/,
  );
});

test('束の名前が空なら止める', () => {
  assert.throws(() => checkUnits(rowsOf(['', 'شارِع_1']), lexicon, ctx()), /束の名前が空/);
});

test('台帳に無い id は止める（NFC で正規化した綴りなど）', () => {
  assert.throws(
    () => checkUnits(rowsOf(['暮らし', 'شارع_1']), lexicon, ctx()),
    /台帳に無い[\s\S]*台帳の原形/,
  );
});

test('教材の語は束に入れない（教材のページの並びで入る）', () => {
  assert.throws(
    () => checkUnits(rowsOf(['暮らし', 'كِتاب_1']), lexicon, ctx()),
    /教材の語は束に入れない/,
  );
});

test('include.tsv の語は束に入れない（後ろへ下がってしまう）', () => {
  assert.throws(
    () => checkUnits(rowsOf(['暮らし', 'لَيْسَ_1']), lexicon, ctx()),
    /include\.tsv の語は束に入れない/,
  );
});

test('exclude.tsv で外した語は止める', () => {
  assert.throws(
    () =>
      checkUnits(rowsOf(['暮らし', 'شارِع_1']), lexicon, ctx({ excludedIds: new Set(['شارِع_1']) })),
    /exclude\.tsv で外した語/,
  );
});

test('頻度補充のカードになっていない語は止める（古い行を黙って残さない）', () => {
  assert.throws(
    () =>
      checkUnits(
        rowsOf(['暮らし', 'شارِع_1']),
        lexicon,
        ctx({ frequencyIds: new Set(['رَئِيس_1']) }),
      ),
    /頻度補充のカードになっていない/,
  );
});

test('theme の綴りが教材のテーマ名の形でなければ止める（打ち間違いで上限が割れる）', () => {
  assert.throws(
    () => checkUnits(rowsOf(['中東', 'سُورِيّ_1', '国籍']), lexicon, ctx()),
    /theme の綴りが不正/,
  );
});

test('束ごとの語数・訳語つきの数・theme の内訳をまとめる', () => {
  const units = checkUnits(
    rowsOf(['政治', 'رَئِيس_1'], ['政治', 'سُورِيّ_1', 'countries-nationalities'], ['暮らし', 'شارِع_1']),
    lexicon,
    ctx(),
  );
  const cards = [...arrangeByUnits(freqCards(), units).values()];
  cards.find((c) => c.lemma_id === 'رَئِيس_1').gloss_ja = '大統領';
  assert.deepEqual(summarizeUnits(cards, units.order), [
    { name: '政治', cards: 2, glossed: 1, themes: { 'countries-nationalities': 1 } },
    { name: '暮らし', cards: 1, glossed: 0, themes: {} },
  ]);
});
