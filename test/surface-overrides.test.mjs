// 見出しの差し替え（surface-overrides.tsv）

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { applySurfaceOverrides, readSurfaceOverridesTsv } from '../surface-overrides.mjs';

/** 台帳の一部。`راوَنْد_1` は calima が名詞と動詞を同居させている実例そのもの */
const makeLexicon = () => {
  const rows = [
    { lemma_id: 'راوَنْد_1', diac: 'راوَنْد', bare: 'راوند', key: 'راوند', root_id: null, pos: 'verb' },
    { lemma_id: 'كِتاب_1', diac: 'كِتاب', bare: 'كتاب', key: 'كتاب', root_id: 'ك.ت.ب', pos: 'noun' },
  ];
  return { rows, byId: new Map(rows.map((r) => [r.lemma_id, r])) };
};

/** 解析結果の代わり。`key` は解析器が返すものであって、生成器は作らない */
const analyzed = new Map([
  ['رَأَى', { key: 'راي', analyses: [{ lemma_id: 'راوَنْد_1' }, { lemma_id: 'رَأْي_1' }] }],
  ['مَكْتَب', { key: 'مكتب', analyses: [{ lemma_id: 'مَكْتَب_1' }] }],
  ['؟؟؟', { key: '', analyses: [{ lemma_id: 'راوَنْد_1' }] }],
]);

const row = (over = {}) => ({
  lemma_id: 'راوَنْد_1',
  surface_diac: 'رَأَى',
  reason: 'calima が別語を同じ lex キーに入れている',
  _line: 30,
  ...over,
});

const write = (text) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'surface-overrides-test-'));
  const file = path.join(dir, 'surface-overrides.tsv');
  fs.writeFileSync(file, text);
  return file;
};

// ---------------------------------------------------------------------------

test('ファイルが無くても空で通る（表が無いのは正常）', () => {
  assert.deepEqual(readSurfaceOverridesTsv('/does/not/exist.tsv'), []);
});

test('コメントと空行を飛ばして読む', () => {
  const file = write('# コメント\n\nراوَنْد_1\tرَأَى\t理由\n');
  const rows = readSurfaceOverridesTsv(file);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lemma_id, 'راوَنْد_1');
  assert.equal(rows[0].surface_diac, 'رَأَى');
  assert.equal(rows[0].reason, '理由');
});

test('見出しと bare と key を差し替える。lemma_id は動かさない', () => {
  const lexicon = makeLexicon();
  const applied = applySurfaceOverrides(lexicon, [row()], analyzed);

  const lex = lexicon.byId.get('راوَنْد_1');
  assert.equal(lex.lemma_id, 'راوَنْد_1', 'lemma_id が動くと card_id が動く');
  assert.equal(lex.diac, 'رَأَى');
  assert.equal(lex.bare, 'رأى', '母音を落とすだけ。字の異形は触らない');
  assert.equal(lex.key, 'راي', 'key は解析器が返したものを使う');
  assert.equal(lex.pos, 'verb', '品詞は直さない');

  assert.equal(applied.length, 1);
  assert.deepEqual(
    { lemma_id: applied[0].lemma_id, from: applied[0].from, to: applied[0].to },
    { lemma_id: 'راوَنْد_1', from: 'راوَنْد', to: 'رَأَى' },
  );
});

test('rows と byId は同じ実体なので、台帳の行としても差し替わっている', () => {
  const lexicon = makeLexicon();
  applySurfaceOverrides(lexicon, [row()], analyzed);
  assert.equal(lexicon.rows.find((r) => r.lemma_id === 'راوَنْد_1').diac, 'رَأَى');
});

test('関係のないレンマには触らない', () => {
  const lexicon = makeLexicon();
  applySurfaceOverrides(lexicon, [row()], analyzed);
  assert.deepEqual(lexicon.byId.get('كِتاب_1'), {
    lemma_id: 'كِتاب_1',
    diac: 'كِتاب',
    bare: 'كتاب',
    key: 'كتاب',
    root_id: 'ك.ت.ب',
    pos: 'noun',
  });
});

test('台帳に無い lemma_id は止める', () => {
  assert.throws(
    () => applySurfaceOverrides(makeLexicon(), [row({ lemma_id: 'لا_9' })], analyzed),
    /台帳に無い/,
  );
});

test('別語を書いた行は止める（その見出しがそのレンマの語形として解析されない）', () => {
  assert.throws(
    () => applySurfaceOverrides(makeLexicon(), [row({ surface_diac: 'مَكْتَب' })], analyzed),
    /語形として解析されない/,
  );
});

test('台帳の見出しと同じ行は止める（上流が直ったら行を消す合図）', () => {
  assert.throws(
    () => applySurfaceOverrides(makeLexicon(), [row({ surface_diac: 'راوَنْد' })], analyzed),
    /台帳の見出しと同じ/,
  );
});

test('動詞の規則（語末に َ を補う）と同じ行は止める（生成器が同じ見出しを作るので要らない）', () => {
  // 以前は طَلَب-u_1 → طَلَبَ のように1語ずつ書いていた。citation.mjs が規則で補う
  assert.throws(
    () => applySurfaceOverrides(makeLexicon(), [row({ surface_diac: 'راوَنْدَ' })], analyzed),
    /動詞の見出しの規則/,
  );
});

test('名詞には動詞の規則を当てない（語末に َ を付けた見出しでも止めない）', () => {
  const lexicon = makeLexicon();
  const analyzedNoun = new Map([['كِتابَ', { key: 'كتاب', analyses: [{ lemma_id: 'كِتاب_1' }] }]]);
  const applied = applySurfaceOverrides(
    lexicon,
    [row({ lemma_id: 'كِتاب_1', surface_diac: 'كِتابَ' })],
    analyzedNoun,
  );
  assert.equal(applied.length, 1);
  assert.equal(lexicon.byId.get('كِتاب_1').diac, 'كِتابَ');
});

test('見出しが空の行は止める', () => {
  assert.throws(
    () => applySurfaceOverrides(makeLexicon(), [row({ surface_diac: '' })], analyzed),
    /見出しが空/,
  );
});

test('同じ lemma_id を2行書いたら止める', () => {
  assert.throws(
    () => applySurfaceOverrides(makeLexicon(), [row(), row({ surface_diac: 'رَأَى ' })], analyzed),
    /重複/,
  );
});

test('解析器が key を返さなかったら止める', () => {
  assert.throws(
    () => applySurfaceOverrides(makeLexicon(), [row({ surface_diac: '؟؟؟' })], analyzed),
    /key を返さなかった/,
  );
});

test('空の表なら何も起きない', () => {
  const lexicon = makeLexicon();
  assert.deepEqual(applySurfaceOverrides(lexicon, [], analyzed), []);
  assert.equal(lexicon.byId.get('راوَنْد_1').diac, 'راوَنْد');
});
