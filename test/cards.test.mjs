// card_id の採番とカードの組み立て（CLAUDE.md A-1 / PHASE4-PLAN.md §4.1）

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildVocabCards,
  buildFrequencyCards,
  buildRoots,
  findBareCollisions,
  findDiacCollisions,
  shortVocabPath,
  themeOf,
  capThemeOf,
} from '../cards.mjs';
import { serializeCard, FORBIDDEN_CARD_KEYS } from '../serialize.mjs';

const lexicon = {
  byId: new Map([
    ['لَوْن_1', { lemma_id: 'لَوْن_1', diac: 'لَوْن', bare: 'لون', key: 'لون', root_id: null, pos: 'noun' }],
    ['بَنْك_1', { lemma_id: 'بَنْك_1', diac: 'بَنْك', bare: 'بنك', key: 'بنك', root_id: 'ب.ن.ك', pos: 'noun' }],
    ['مَصْرِف_1', { lemma_id: 'مَصْرِف_1', diac: 'مَصْرِف', bare: 'مصرف', key: 'مصرف', root_id: 'ص.ر.ف', pos: 'noun' }],
    ['تَرْجَمَة_1', { lemma_id: 'تَرْجَمَة_1', diac: 'تَرْجَمَة', bare: 'ترجمة', key: 'ترجمه', root_id: 'ت.ر.ج.م', pos: 'noun' }],
    ['تَرْجَمَة_2', { lemma_id: 'تَرْجَمَة_2', diac: 'تَرْجَمَة', bare: 'ترجمة', key: 'ترجمه', root_id: 'ت.ر.ج.م', pos: 'noun' }],
    ['كِتاب_1', { lemma_id: 'كِتاب_1', diac: 'كِتاب', bare: 'كتاب', key: 'كتاب', root_id: 'ك.ت.ب', pos: 'noun' }],
  ]),
};

const entry = (over) => ({
  vocabPath: 'topics/07-colors',
  component: 'Flashcards',
  itemIndex: 0,
  partIndex: 0,
  partCount: 1,
  raw: '',
  surface: '',
  notes: [],
  dropped: [],
  translation: null,
  detail: null,
  multiword: false,
  ...over,
});

test('パスとテーマの導出', () => {
  assert.equal(shortVocabPath('topics/07-colors'), 'topics/07');
  assert.equal(shortVocabPath('scenes/01-airport'), 'scenes/01');
  assert.equal(themeOf('topics/07-colors'), 'colors');
  assert.equal(themeOf('parts-of-speech/08-nouns-of-instrument'), 'nouns-of-instrument');
});

test('cards.json の theme: 同じ種類の語のページだけに付き、場面のページは null', () => {
  // 場面のページは主題でまとまった語なので、導入の上限をかけない（cards.mjs のコメント）
  assert.equal(capThemeOf('topics/07-colors'), 'colors');
  assert.equal(capThemeOf('parts-of-speech/06-interrogatives'), 'interrogatives');
  assert.equal(capThemeOf('scenes/01-airport'), null);
  assert.equal(capThemeOf('scenes/10-business-meeting'), null);
  // ページ名そのもの（vocab-source.tsv との突き合わせに使う）は変わらない
  assert.equal(themeOf('scenes/01-airport'), 'airport');
});

test('場面のページの語は theme が null になる。card_id はページ名に依らない', () => {
  const entries = [
    entry({ vocabPath: 'scenes/08-bank', surface: 'بَنْكٌ', translation: '銀行' }),
    entry({ vocabPath: 'scenes/08-bank', surface: 'بِطَاقَةُ ائْتِمَانٍ', translation: 'クレジットカード', itemIndex: 1 }),
    entry({ surface: 'لَوْنٌ', translation: '色', itemIndex: 2 }),
  ];
  const lemmaOf = new Map([
    ['بَنْكٌ', { lemma_id: 'بَنْك_1' }],
    ['لَوْنٌ', { lemma_id: 'لَوْن_1' }],
  ]);
  const { cards } = buildVocabCards(entries, lemmaOf, lexicon);
  assert.deepEqual(
    [...cards.values()].map((c) => [c.card_id, c.theme]),
    [
      ['lex:بَنْك_1', null],
      ['vocab:scenes/08:02', null],
      ['lex:لَوْن_1', 'colors'],
    ],
  );
});

test('lemma_id が付けば lex:、付かなければ vocab: の独自ID', () => {
  const entries = [
    entry({ surface: 'لَوْنٌ', translation: '色' }),
    entry({ surface: 'جَوَازُ سَفَرٍ', translation: 'パスポート', itemIndex: 1 }),
  ];
  const lemmaOf = new Map([['لَوْنٌ', { lemma_id: 'لَوْن_1' }]]);
  const { cards } = buildVocabCards(entries, lemmaOf, lexicon);
  assert.deepEqual([...cards.keys()], ['lex:لَوْن_1', 'vocab:topics/07:02']);
});

test('見出しは台帳の辞書形（教材のタンウィーン付きの形ではない）', () => {
  const entries = [entry({ surface: 'لَوْنٌ', translation: '色' })];
  const { cards } = buildVocabCards(entries, new Map([['لَوْنٌ', { lemma_id: 'لَوْن_1' }]]), lexicon);
  const card = cards.get('lex:لَوْن_1');
  assert.equal(card.surface_diac, 'لَوْن');
  assert.equal(card.surface_bare, 'لون');
});

test('スラッシュで割った語は2枚になる（1枚にまとめない）', () => {
  const entries = [
    entry({ surface: 'بَنْكٌ', translation: '銀行', partIndex: 0, partCount: 2 }),
    entry({ surface: 'مَصْرِفٌ', translation: '銀行', partIndex: 1, partCount: 2 }),
  ];
  const lemmaOf = new Map([
    ['بَنْكٌ', { lemma_id: 'بَنْك_1' }],
    ['مَصْرِفٌ', { lemma_id: 'مَصْرِف_1' }],
  ]);
  const { cards } = buildVocabCards(entries, lemmaOf, lexicon);
  assert.equal(cards.size, 2);
});

test('同音語 تَرْجَمَة_1 / _2 は別のカードになる', () => {
  const freq = [{ lemma_id: 'تَرْجَمَة_1' }, { lemma_id: 'تَرْجَمَة_2' }];
  const cards = buildFrequencyCards(freq, lexicon, new Set(), { scanTop: 10, pos: ['noun'], limit: null });
  assert.deepEqual([...cards.keys()], ['lex:تَرْجَمَة_1', 'lex:تَرْجَمَة_2']);
});

test('複数ファイルに出る語は1枚に統合される', () => {
  const entries = [
    entry({ vocabPath: 'scenes/04-shopping', surface: 'بِطَاقَةُ ائْتِمَانٍ', translation: 'クレジットカード' }),
    entry({ vocabPath: 'scenes/08-bank', surface: 'بِطَاقَةُ ائْتِمَانٍ', translation: 'クレジットカード' }),
    entry({ vocabPath: 'scenes/08-bank', surface: 'لَوْنٌ', translation: '色' }),
  ];
  const { cards } = buildVocabCards(entries, new Map([['لَوْنٌ', { lemma_id: 'لَوْن_1' }]]), lexicon);
  const own = [...cards.values()].filter((c) => !c.lemma_id);
  assert.equal(own.length, 1, '同じ語で2枚できてはいけない');
  assert.equal(own[0].card_id, 'vocab:scenes/04:01', '最初に出たファイルの番号を使う');
});

test('vocab: の連番は解析結果に依らず、MDX の出現順で決まる', () => {
  const entries = [
    entry({ surface: 'أ' }),
    entry({ surface: 'ب', itemIndex: 1 }),
    entry({ surface: 'ج', itemIndex: 2 }),
  ];
  // 真ん中の語にレンマIDが付いても、3番目の語の番号は 03 のままであること
  const withLemma = buildVocabCards(entries, new Map([['ب', { lemma_id: 'لَوْن_1' }]]), lexicon);
  const without = buildVocabCards(entries, new Map(), lexicon);
  assert.ok(withLemma.cards.has('vocab:topics/07:03'));
  assert.ok(without.cards.has('vocab:topics/07:03'));
});

test('括弧の注記は note に入り、見出しには残らない', () => {
  const entries = [entry({ surface: 'أُذُنٌ', notes: ['複数形: آذَانٌ'], translation: '耳' })];
  const { cards } = buildVocabCards(entries, new Map(), lexicon);
  const card = [...cards.values()][0];
  assert.equal(card.note, '複数形: آذَانٌ');
  assert.ok(!card.surface_diac.includes('('));
});

test('頻度補充は教材カードと重複しない', () => {
  const taken = new Set(['lex:كِتاب_1']);
  const freq = [{ lemma_id: 'كِتاب_1' }, { lemma_id: 'بَنْك_1' }];
  const cards = buildFrequencyCards(freq, lexicon, taken, { scanTop: 10, pos: ['noun'], limit: null });
  assert.deepEqual([...cards.keys()], ['lex:بَنْك_1']);
});

test('品詞フィルタと上限が効く', () => {
  const freq = [{ lemma_id: 'كِتاب_1' }, { lemma_id: 'بَنْك_1' }, { lemma_id: 'مَصْرِف_1' }];
  const limited = buildFrequencyCards(freq, lexicon, new Set(), { scanTop: 10, pos: ['noun'], limit: 2 });
  assert.equal(limited.size, 2);
  const none = buildFrequencyCards(freq, lexicon, new Set(), { scanTop: 10, pos: ['verb'], limit: null });
  assert.equal(none.size, 0);
});

test('直列化したカードに freq / freq_rank / gloss_en が入らない', () => {
  const card = {
    card_id: 'lex:كِتاب_1',
    surface_diac: 'كِتاب',
    surface_bare: 'كتاب',
    key: 'كتاب',
    gloss_ja: '本',
    note: null,
    pos: 'noun',
    root_id: 'ك.ت.ب',
    source: 'frequency',
    vocab_path: null,
    theme: null,
    // 内部でしか使わないもの。ここから漏れないことを確かめる
    lemma_id: 'كِتاب_1',
    freq: 12345,
    freq_rank: 1,
    gloss_en: 'book',
  };
  const out = serializeCard(card);
  for (const key of FORBIDDEN_CARD_KEYS) assert.ok(!(key in out), `${key} が漏れている`);
  // 11 欄 + unit（頻度語の束。units.mjs）+ pattern（見出しの型。patterns.mjs）
  assert.equal(Object.keys(out).length, 13);
});

test('語根索引は root_id が null のカードを含まない', () => {
  const cards = [
    { card_id: 'a', root_id: 'ك.ت.ب' },
    { card_id: 'b', root_id: null },
    { card_id: 'c', root_id: 'ك.ت.ب' },
  ];
  assert.deepEqual(buildRoots(cards), [{ root_id: 'ك.ت.ب', card_ids: ['a', 'c'] }]);
});

test('衝突の検出は解析器の key で行い、key が無いカードは対象外', () => {
  const cards = [
    { card_id: 'a', key: 'ترجمه', surface_diac: 'تَرْجَمَة' },
    { card_id: 'b', key: 'ترجمه', surface_diac: 'تَرْجَمَة' },
    { card_id: 'c', key: null, surface_diac: 'x' },
    { card_id: 'd', key: null, surface_diac: 'y' },
  ];
  assert.deepEqual(findBareCollisions(cards), [{ key: 'ترجمه', card_ids: ['a', 'b'] }]);
  assert.deepEqual(findDiacCollisions(cards), [{ diac: 'تَرْجَمَة', card_ids: ['a', 'b'] }]);
});
