// 動詞の見出しを完了形3人称男性単数にする（citation.mjs）

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { verbCitationForm, applyVerbCitationForms } from '../citation.mjs';
import { stripDiacritics } from '../diacritics.mjs';
import { findDiacCollisions } from '../cards.mjs';
import { PATHS } from '../config.mjs';
import { readLexicon } from '../ledger.mjs';

const FATHA = '\u064E';
const SHADDA = '\u0651';

// ---------------------------------------------------------------------------
// 規則
// ---------------------------------------------------------------------------

test('子音字で終わる動詞には َ を足す', () => {
  assert.equal(verbCitationForm('ذَهَب'), 'ذَهَب' + FATHA);
  assert.equal(verbCitationForm('كَتَب'), 'كَتَب' + FATHA);
  // 中の母音が書かれていない見出し（くぼみ動詞）も同じ
  assert.equal(verbCitationForm('قال'), 'قال' + FATHA);
  // 受動の完了形
  assert.equal(verbCitationForm('ٱُتُّخِذ'), 'ٱُتُّخِذ' + FATHA);
});

test('ハムザで終わる動詞にも َ を足す', () => {
  assert.equal(verbCitationForm('قَرَأ'), 'قَرَأ' + FATHA);
  assert.equal(verbCitationForm('جاء'), 'جاء' + FATHA);
});

test('ـِي・ـُو で終わる動詞（第3語根が弱い動詞の一部）にも َ を足す', () => {
  assert.equal(verbCitationForm('بَقِي'), 'بَقِي' + FATHA); // بَقِيَ
  assert.equal(verbCitationForm('حَلُو'), 'حَلُو' + FATHA); // حَلُوَ
});

test('シャッダで終わる動詞は、シャッダの後に َ を足す（データの並び順に揃える）', () => {
  const form = verbCitationForm('ظَنّ');
  assert.equal(form, 'ظَنّ' + FATHA);
  assert.deepEqual([...form.slice(-2)], [SHADDA, FATHA]);
});

test('ا・ى・آ で終わる動詞には何も足さない（完了形に短母音は付かない）', () => {
  assert.equal(verbCitationForm('رَأَى'), 'رَأَى');
  assert.equal(verbCitationForm('مَشَى'), 'مَشَى');
  assert.equal(verbCitationForm('دَعا'), 'دَعا');
});

test('既に母音記号で終わる見出しは変えない', () => {
  assert.equal(verbCitationForm('لَيْسَ'), 'لَيْسَ');
  assert.equal(verbCitationForm('ذَهَبَ'), 'ذَهَبَ');
});

test('シャッダと母音の並びがどちらでも、母音を二重に足さない', () => {
  // データの多くは「シャッダ → 母音」、一部は NFC の「母音 → シャッダ」で書いてある。
  // ⚠️ 並びを取り違えないよう、ここだけは符号位置で書く
  const shaddaThenFatha = '\u0638\u064E\u0646\u0651\u064E'; // ظَنَّ（データの並び）
  const fathaThenShadda = '\u0638\u064E\u0646\u064E\u0651'; // ظَنَّ（NFC の並び）
  assert.equal(verbCitationForm(shaddaThenFatha), shaddaThenFatha);
  assert.equal(verbCitationForm(fathaThenShadda), fathaThenShadda);
});

test('ファトハの後の و・ي で終わる見出しは変えない（足すと実在しない形になる）', () => {
  assert.equal(verbCitationForm('شَأَو'), 'شَأَو');
});

test('2回当てても1回と同じ（冪等）', () => {
  for (const diac of ['ذَهَب', 'ظَنّ', 'رَأَى', 'لَيْسَ', 'بَقِي', 'شَأَو', 'قال']) {
    const once = verbCitationForm(diac);
    assert.equal(verbCitationForm(once), once, diac);
  }
});

test('無母音の形は変わらない（bare と key がそのまま使える）', () => {
  for (const diac of ['ذَهَب', 'ظَنّ', 'قال', 'جاء', 'بَقِي']) {
    assert.equal(stripDiacritics(verbCitationForm(diac)), stripDiacritics(diac), diac);
  }
});

test('空の見出しはそのまま返す', () => {
  assert.equal(verbCitationForm(''), '');
});

// ---------------------------------------------------------------------------
// 台帳への適用
// ---------------------------------------------------------------------------

const makeLexicon = () => {
  const rows = [
    { lemma_id: 'ذَهَب-a_1', diac: 'ذَهَب', bare: 'ذهب', key: 'ذهب', root_id: 'ذ.ه.ب', pos: 'verb' },
    { lemma_id: 'ذَهَب_1', diac: 'ذَهَب', bare: 'ذهب', key: 'ذهب', root_id: 'ذ.ه.ب', pos: 'noun' },
    { lemma_id: 'رَأَى-a_1', diac: 'رَأَى', bare: 'رأى', key: 'راي', root_id: 'ر.أ.ي', pos: 'verb' },
    { lemma_id: 'طَلَب-u_1', diac: 'طَلَبَ', bare: 'طلب', key: 'طلب', root_id: 'ط.ل.ب', pos: 'verb' },
  ];
  return { rows, byId: new Map(rows.map((r) => [r.lemma_id, r])) };
};

test('動詞だけを書き換える。名詞には触らない', () => {
  const lexicon = makeLexicon();
  const changed = applyVerbCitationForms(lexicon);
  assert.deepEqual([...changed], ['ذَهَب-a_1']);
  assert.equal(lexicon.byId.get('ذَهَب-a_1').diac, 'ذَهَب' + FATHA);
  assert.equal(lexicon.byId.get('ذَهَب_1').diac, 'ذَهَب');
});

test('lemma_id・bare・key・root_id・pos は動かさない（card_id が変わらない）', () => {
  const lexicon = makeLexicon();
  const before = lexicon.rows.map(({ diac, ...rest }) => rest);
  applyVerbCitationForms(lexicon);
  assert.deepEqual(lexicon.rows.map(({ diac, ...rest }) => rest), before);
});

test('見出しを人が差し替えたレンマには触らない', () => {
  const lexicon = makeLexicon();
  const changed = applyVerbCitationForms(lexicon, new Set(['ذَهَب-a_1']));
  assert.equal(changed.size, 0);
  assert.equal(lexicon.byId.get('ذَهَب-a_1').diac, 'ذَهَب');
});

test('同じ綴りの動詞と名詞が、母音付きの見出しで区別できるようになる', () => {
  const lexicon = makeLexicon();
  const toCards = () =>
    lexicon.rows
      .filter((r) => r.lemma_id.startsWith('ذَهَب'))
      .map((r) => ({ card_id: `lex:${r.lemma_id}`, surface_diac: r.diac }));
  assert.equal(findDiacCollisions(toCards()).length, 1);
  applyVerbCitationForms(lexicon);
  assert.equal(findDiacCollisions(toCards()).length, 0);
});

// ---------------------------------------------------------------------------
// 台帳の実物（隣に darasa-morph があるときだけ）
// ---------------------------------------------------------------------------

test('台帳の動詞すべてで、無母音の形が変わらず、語末が母音か長母音になる', (t) => {
  if (!fs.existsSync(PATHS.lexicon)) {
    t.skip(`台帳が無いので飛ばす: ${PATHS.lexicon}（cd ../darasa-morph && make handoff）`);
    return;
  }
  const lexicon = readLexicon(PATHS.lexicon);
  // NOAN_0 のような解析不能の目印（ラテン文字）は規則の対象外。そのまま通るのが正しい
  const verbs = lexicon.rows.filter((r) => r.pos === 'verb' && /[\u0600-\u06FF]/.test(r.diac));
  assert.ok(verbs.length > 0, '台帳に動詞が無い');

  const bareChanged = [];
  const unvowelled = [];
  for (const row of verbs) {
    const form = verbCitationForm(row.diac);
    if (stripDiacritics(form) !== row.bare) bareChanged.push(row.lemma_id);
    const last = form.at(-1);
    const ok =
      /[\u064B-\u065F\u0670]/.test(last) || // 母音記号で終わる
      ['\u0627', '\u0649', '\u0622'].includes(last) || // ا ى آ
      ((last === '\u0648' || last === '\u064A') && form.at(-2) === FATHA); // ـَو ـَي
    if (!ok) unvowelled.push(row.lemma_id);
  }
  assert.equal(bareChanged.length, 0, `bare が変わった: ${bareChanged.slice(0, 3)}`);
  assert.equal(unvowelled.length, 0, `語末に母音が無い: ${unvowelled.slice(0, 5)}`);
});
