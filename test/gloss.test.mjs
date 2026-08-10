// 訳語オーバーレイのバリデータ（PHASE4-PLAN.md §4.2）

import test from 'node:test';
import assert from 'node:assert/strict';

import { checkWrite, applyGloss, byteCompare, publishableGlosses, fulfillment } from '../gloss.mjs';

const row = (over = {}) => ({
  id: 'كِتاب_1',
  ja: '本',
  source: 'manual',
  confidence: '1.0',
  reviewed_at: '2026-08-10',
  ...over,
});

test('mt の再生成が manual の行を上書きしない', () => {
  const existing = row();
  const incoming = row({ ja: '書籍（機械訳）', source: 'mt', confidence: '0.6', reviewed_at: '' });
  const verdict = checkWrite(existing, incoming);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /manual/);
});

test('reviewed_at を落とす置き換えを止める', () => {
  const existing = row({ source: 'dict' });
  const incoming = row({ source: 'dict', ja: '別の訳', reviewed_at: '' });
  assert.equal(checkWrite(existing, incoming).ok, false);
});

test('source が無い・不正な行を受け付けない', () => {
  assert.equal(checkWrite(null, row({ source: '' })).ok, false);
  assert.equal(checkWrite(null, row({ source: 'guess' })).ok, false);
  assert.equal(checkWrite(null, row({ ja: '' })).ok, false);
});

test('新規は入る。同じ内容なら触らない', () => {
  assert.deepEqual(checkWrite(null, row()), { ok: true, action: 'insert' });
  assert.deepEqual(checkWrite(row(), row()), { ok: true, action: 'keep' });
});

test('applyGloss は mt のバッチで manual を壊さず、壊そうとした行を報告する', () => {
  const rows = new Map([['كِتاب_1', row()]]);
  const result = applyGloss(rows, [
    row({ ja: '書籍（機械訳）', source: 'mt', reviewed_at: '' }),
    row({ id: 'قَلَم_1', ja: 'ペン（機械訳）', source: 'mt', confidence: '0.6', reviewed_at: '' }),
  ]);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.rows.get('كِتاب_1').ja, '本', '確認済みの訳が残っていること');
  assert.deepEqual(result.inserted, ['قَلَم_1']);
});

test('教材からの流し込みは、人が直した manual を黙って上書きしない', () => {
  const rows = new Map([['كِتاب_1', row({ ja: '本（人が直した）' })]]);
  const result = applyGloss(rows, [row({ ja: '本' })]);
  assert.equal(result.rows.get('كِتاب_1').ja, '本（人が直した）');
  assert.deepEqual(result.kept, ['كِتاب_1']);
});

test('cards.json に載るのは manual だけ', () => {
  const rows = new Map([
    ['a_1', row({ id: 'a_1', source: 'manual', ja: '確認済み' })],
    ['b_1', row({ id: 'b_1', source: 'mt', ja: '下訳' })],
    ['c_1', row({ id: 'c_1', source: 'dict', ja: '辞書' })],
  ]);
  const publishable = publishableGlosses(rows);
  assert.deepEqual([...publishable.keys()], ['a_1']);
});

test('充足率は manual と mt を別々に、素と頻度加重の両方で出す', () => {
  const rows = new Map([
    ['a_1', row({ id: 'a_1', source: 'manual', ja: 'x' })],
    ['b_1', row({ id: 'b_1', source: 'mt', ja: 'y' })],
  ]);
  const freqOf = new Map([['a_1', 900], ['b_1', 90], ['c_1', 10]]);
  const f = fulfillment(rows, new Set(['a_1', 'b_1', 'c_1']), freqOf);
  assert.equal(f.manual.count, 1);
  assert.equal(f.mt.count, 1);
  assert.equal(f.manual.plain.toFixed(3), (1 / 3).toFixed(3));
  assert.equal(f.manual.weighted.toFixed(3), '0.900', '頻出語を埋めると加重は先に上がる');
});

test('id の並びは LC_ALL=C sort と同じ（UTF-8 のバイト順）', () => {
  const ids = ['كِتاب_10', 'كِتاب_2', 'آب-u_1'];
  const sorted = ids.slice().sort(byteCompare);
  assert.deepEqual(sorted, ['آب-u_1', 'كِتاب_10', 'كِتاب_2']);
});
