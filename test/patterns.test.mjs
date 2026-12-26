// 見出しの型（patterns.mjs）
//
// 候補は calima-msa-r13 を morphcli analyze --schema で引いた実際の値から取ってある。

import test from 'node:test';
import assert from 'node:assert/strict';

import { fillPattern, fitsSurface, isMisaligned, pickPattern } from '../patterns.mjs';
import { serializeCard } from '../serialize.mjs';

const cand = (lemma_id, pattern, root_id = null, proclitics = 0) => ({ lemma_id, pattern, root_id, proclitics });

test('型の数字に語根の子音を嵌める', () => {
  assert.equal(fillPattern('مَ1ْ2َ3', 'ك.ت.ب'), 'مَكْتَب');
  assert.equal(fillPattern('ٱِ1ْتِ2ا3', 'م.ح.ن'), 'ٱِمْتِحان');
  // 四子音
  assert.equal(fillPattern('1ُ2ْ3ُ4', 'ف.ن.د.ق'), 'فُنْدُق');
  // 語根より多い位置を指していたら嵌められない
  assert.equal(fillPattern('1ُ2ْ3ُ4', 'ك.ت.ب'), null);
});

test('語根が無いときは、数字の位置に1文字ずつ入り、他が一致するかで見る', () => {
  assert.equal(fitsSurface('1ا3َ', 'قالَ'), true);
  assert.equal(fitsSurface('أَ2َ3َ', 'أَكَلَ'), true);
  // 型の外の文字や母音記号が1つでも違えば合わない
  assert.equal(fitsSurface('مَ1ْ2َ3', 'مُعْظَم'), false);
  assert.equal(fitsSurface('أَ1ْ2ِ3', 'أَحْمَر'), false);
  // 数字にぶら下がる母音記号も一致を求める（能動 كَتَبَ と受動 كُتِبَ を取り違えない）
  assert.equal(fitsSurface('1َ2َ3َ', 'كُتِبَ'), false);
  // 長さが違えば合わない（語末の母音が無い型）
  assert.equal(fitsSurface('1َ2ْ3', 'تَحْتَ'), false);
});

test('見出しをそのまま書き表す型を採る', () => {
  const analyses = [
    cand('مَكْتَب_1', 'مَ1ْ2َ3', 'ك.ت.ب'),
    // 格語尾の付いた候補は見出しと合わないので採らない
    cand('مَكْتَب_1', 'مَ1ْ2َ3ٌ', 'ك.ت.ب'),
    cand('مَكْتَب_1', 'مَ1ْ2َ3ِ', 'ك.ت.ب'),
  ];
  assert.deepEqual(pickPattern({ lemma_id: 'مَكْتَب_1', surface_diac: 'مَكْتَب', pos: 'noun' }, analyses), {
    pattern: 'مَ1ْ2َ3',
    reason: 'ok',
  });
});

test('動詞は見出し（完了形3人称男性単数）の型を採る。受動の型は採らない', () => {
  const analyses = [
    cand('كِتاب_1', '1ُ2ُ3', 'ك.ت.ب'),
    cand('كَتَب-u_1', '1َ2َ3َ', 'ك.ت.ب'),
    cand('كَتَب-u_1', '1ُ2ِ3َ', 'ك.ت.ب'),
  ];
  assert.equal(pickPattern({ lemma_id: 'كَتَب-u_1', surface_diac: 'كَتَبَ', pos: 'verb' }, analyses).pattern, '1َ2َ3َ');
});

test('ハムザト・ワスルの見出しも、語根を嵌めて一致すれば採る', () => {
  // 候補の綴り（diac）は اِمْتِحان だが、型は ٱ で書かれていて見出しと一致する
  const analyses = [cand('ٱِمْتِحان_1', 'ٱِ1ْتِ2ا3', 'م.ح.ن'), cand('ٱِمْتِحان_1', 'ٱِ1ْتِ2ا3ٌ', 'م.ح.ن')];
  assert.equal(pickPattern({ lemma_id: 'ٱِمْتِحان_1', surface_diac: 'ٱِمْتِحان', pos: 'noun' }, analyses).pattern, 'ٱِ1ْتِ2ا3');
});

test('見出しと合わない型は載せない（場所の名詞でない語を場所の名詞の課へつながない）', () => {
  const analyses = [cand('مُعْظَم_1', 'مَ1ْ2َ3', 'ع.ظ.م')];
  assert.deepEqual(pickPattern({ lemma_id: 'مُعْظَم_1', surface_diac: 'مُعْظَم', pos: 'noun' }, analyses), {
    pattern: null,
    reason: 'mismatch',
  });
});

test('語根が無い語は骨組みで照合する', () => {
  const analyses = [cand('قال-u_1', '1ا3َ')];
  assert.equal(pickPattern({ lemma_id: 'قال-u_1', surface_diac: 'قالَ', pos: 'verb' }, analyses).pattern, '1ا3َ');
});

test('合う型が2つ以上あれば決めない', () => {
  // 語根が無いので、ل が語根の2番目か3番目かを決められない
  const analyses = [cand('عالِي_1', '1ا2ِي'), cand('عالِي_1', '1ا3ِي')];
  assert.deepEqual(pickPattern({ lemma_id: 'عالِي_1', surface_diac: 'عالِي', pos: 'adj' }, analyses), {
    pattern: null,
    reason: 'ambiguous',
  });
});

test('語根があれば、語根で取り違えを除く', () => {
  // 骨組みだけなら両方合うが、語根 ع.ل.و を嵌めると 1ا2ِي だけが عالِي になる
  const analyses = [cand('عالِي_1', '1ا2ِي', 'ع.ل.و'), cand('عالِي_1', '1ا3ِي', 'ع.ل.و')];
  assert.equal(pickPattern({ lemma_id: 'عالِي_1', surface_diac: 'عالِي', pos: 'adj' }, analyses).pattern, '1ا2ِي');
});

test('別のレンマの候補・前接語の付いた候補・型の無い候補は見ない', () => {
  // 見出しを差し替えたカード（台帳のレンマと別の語の綴りになっている）は型を持たない
  const otherLemma = [cand('رَأَى-a_1', '1َأَى')];
  assert.deepEqual(pickPattern({ lemma_id: 'راوَنْد_1', surface_diac: 'رَأَى', pos: 'verb' }, otherLemma), {
    pattern: null,
    reason: 'no-candidate',
  });
  const withProclitic = [cand('مَكْتَب_1', 'مَ1ْ2َ3', 'ك.ت.ب', 1)];
  assert.equal(pickPattern({ lemma_id: 'مَكْتَب_1', surface_diac: 'مَكْتَب', pos: 'noun' }, withProclitic).pattern, null);
  const noPattern = [cand('فِيلْم_1', null), cand('فِيلْم_1', '')];
  // 語根の位置が1つも無い「型」は語そのもの。型として出さない
  const noSlot = [cand('أَيّ_1', 'أَيّ')];
  assert.equal(pickPattern({ lemma_id: 'أَيّ_1', surface_diac: 'أَيّ', pos: 'noun' }, noSlot).reason, 'no-candidate');
  assert.equal(pickPattern({ lemma_id: 'فِيلْم_1', surface_diac: 'فِيلْم', pos: 'noun' }, noPattern).reason, 'no-candidate');
  assert.equal(pickPattern({ lemma_id: 'فِيلْم_1', surface_diac: 'فِيلْم', pos: 'noun' }, undefined).reason, 'no-candidate');
});

test('cards.json の1枚には pattern の欄が必ずあり、無ければ null', () => {
  const card = serializeCard({ card_id: 'vocab:topics/07:01', surface_diac: 'x' });
  assert.ok('pattern' in card);
  assert.equal(card.pattern, null);
  const keys = Object.keys(serializeCard({ card_id: 'lex:مَكْتَب_1', pattern: 'مَ1ْ2َ3' }));
  // 語根の隣に置く
  assert.equal(keys[keys.indexOf('root_id') + 1], 'pattern');
});

test('語根の位置を取り違えた型は採らない（接頭辞の م に数字を置いている）', () => {
  assert.equal(isMisaligned('1ُمَ2ِّ3'), true);
  assert.equal(isMisaligned('1َمْ2َ3َة'), true);
  assert.equal(isMisaligned('2ُؤْتَمَ3'), true);
  // 弱い子音・接辞の文字は数字の後ろに文字で出てよい
  assert.equal(isMisaligned('1ا3َ'), false);
  assert.equal(isMisaligned('مَوْ2ِ3'), false);
  assert.equal(isMisaligned('1َ2ِيَّة'), false);
  assert.equal(isMisaligned('1ا2ِ3ات'), false);
  // 第VIII形の挿入辞 ت が ط / د に同化した形
  assert.equal(isMisaligned('ٱِ1ْطِ2ا3'), false);
  assert.equal(isMisaligned('ٱِ1ْدِ2ا3'), false);
  // 数字より前の接頭辞は見ない
  assert.equal(isMisaligned('مُسْتَ1ْ2ِ3'), false);

  // 語根を嵌めると見出しに一致するが、型としては取り違えている → 載せない
  const analyses = [cand('مُمَرِّض_1', '1ُمَ2ِّ3', 'م.ر.ض')];
  assert.deepEqual(pickPattern({ lemma_id: 'مُمَرِّض_1', surface_diac: 'مُمَرِّض', pos: 'noun' }, analyses), {
    pattern: null,
    reason: 'misaligned',
  });
  // 正しい型も並んでいれば、そちらを採る
  const both = [...analyses, cand('مُمَرِّض_1', 'مُ1َ2ِّ3', 'م.ر.ض')];
  assert.equal(pickPattern({ lemma_id: 'مُمَرِّض_1', surface_diac: 'مُمَرِّض', pos: 'noun' }, both).pattern, 'مُ1َ2ِّ3');
});

test('型を付けるのは名詞・動詞・形容詞だけ', () => {
  const analyses = [cand('فِي_1', '1ِي')];
  assert.deepEqual(pickPattern({ lemma_id: 'فِي_1', surface_diac: 'فِي', pos: 'prep' }, analyses), {
    pattern: null,
    reason: 'pos',
  });
  assert.equal(pickPattern({ lemma_id: 'فِي_1', surface_diac: 'فِي', pos: 'noun' }, analyses).pattern, '1ِي');
  for (const pos of ['adv', 'noun_prop', 'pron_interrog', 'conj', null]) {
    assert.equal(pickPattern({ lemma_id: 'فِي_1', surface_diac: 'فِي', pos }, analyses).reason, 'pos');
  }
});
