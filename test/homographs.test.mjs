// 見出しが同じ別レンマの収集（段階5 計画書 §3.6）

import test from 'node:test';
import assert from 'node:assert/strict';

import { buildHomographIndex, homographsOf } from '../homographs.mjs';

/** 台帳の一部。عَيْن は見出しが同じ4レンマ、عَيَّن は無母音だけが同じ */
const rows = [
  { lemma_id: 'عَيْن_1', diac: 'عَيْن', pos: 'noun_prop', gloss_en: 'Ain;Ein' },
  { lemma_id: 'عَيْن_2', diac: 'عَيْن', pos: 'noun', gloss_en: 'eye' },
  { lemma_id: 'عَيْن_3', diac: 'عَيْن', pos: 'noun', gloss_en: 'water_spring' },
  { lemma_id: 'عَيَّن_1', diac: 'عَيَّن', pos: 'verb', gloss_en: 'appoint;assign' },
  { lemma_id: 'مَكْتَبَة_1', diac: 'مَكْتَبَة', pos: 'noun', gloss_en: 'libraries;bookstores' },
];
const lexicon = { rows, byId: new Map(rows.map((r) => [r.lemma_id, r])) };

test('見出しが同じ別レンマを返す（自分は入らない）', () => {
  const index = buildHomographIndex(lexicon);
  const found = homographsOf('عَيْن_2', lexicon, index);
  assert.deepEqual(found.map((h) => h.lemma_id), ['عَيْن_1', 'عَيْن_3']);
  assert.equal(found[0].gloss_en, 'Ain;Ein', '相手の gloss_en を渡していない');
});

test('無母音が同じだけのレンマは混ぜない', () => {
  // عَيَّن（任命する）は見出しが違うので学習者は区別できる。
  // key で寄せると入ってしまい、確信度が理由もなく下がる
  const index = buildHomographIndex(lexicon);
  const found = homographsOf('عَيْن_2', lexicon, index);
  assert.ok(!found.some((h) => h.lemma_id === 'عَيَّن_1'), 'key で寄せている');
});

test('見出しが唯一のレンマは空を返す', () => {
  const index = buildHomographIndex(lexicon);
  assert.deepEqual(homographsOf('مَكْتَبَة_1', lexicon, index), []);
});

test('among で絞ると、その集合の外のレンマは相手にならない', () => {
  // カードになっていないレンマは学習者の前に出てこない
  const index = buildHomographIndex(lexicon, { among: new Set(['عَيْن_2', 'عَيْن_3']) });
  assert.deepEqual(homographsOf('عَيْن_2', lexicon, index).map((h) => h.lemma_id), ['عَيْن_3']);
});

test('shadda の並びが違っても突き合う（NFC で照合する）', () => {
  // calima は shadda を母音記号の前に置くが、NFC は結合クラス順に並べ替える。
  // 素の文字列比較だと同じ見出しが別の組に割れる（台帳は 38,569 行のうち 5,416 行が該当）。
  //
  // ⚠️ **次の raw のリテラルを NFC で保存し直さないこと。** shadda(0651) が
  //    fatha(064E) の前にある並びが台帳の原形である。エディタや道具が正規化すると
  //    この検査は「同じ文字列どうしの比較」に化けて黙って通る。下の assert が見張る
  const raw = 'أَوَّل';
  const nfc = raw.normalize('NFC');
  assert.notEqual(raw, nfc, '前提が崩れている（この語は NFC で並びが変わるはず）');

  const pair = [
    { lemma_id: 'أَوَّل_1', diac: raw, pos: 'adj', gloss_en: 'first' },
    { lemma_id: 'أَوَّل_2', diac: nfc, pos: 'noun', gloss_en: 'beginning' },
  ];
  const lex = { rows: pair, byId: new Map(pair.map((r) => [r.lemma_id, r])) };
  const index = buildHomographIndex(lex);
  assert.deepEqual(homographsOf('أَوَّل_1', lex, index).map((h) => h.lemma_id), ['أَوَّل_2']);
});

test('索引の値は台帳の原形である（結合キーなのでバイト一致が要る）', () => {
  const raw = 'أَوَّل';
  const one = [{ lemma_id: 'أَوَّل_1', diac: raw, pos: 'adj', gloss_en: 'first' }];
  const lex = { rows: one, byId: new Map(one.map((r) => [r.lemma_id, r])) };
  const index = buildHomographIndex(lex);
  assert.deepEqual([...index.values()][0], ['أَوَّل_1']);
});
