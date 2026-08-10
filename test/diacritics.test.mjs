// 母音記号の除去（CLAUDE.md A-6 / B-3）
//
// この文字クラスは `arabic/src/components/Arabic.tsx` の removeDiacritics と
// **同じでなければならない。** 教材ページとカードで同じ語が違う姿になってはいけない。
//
// `arabic` は private リポジトリなので、ここから Arabic.tsx を読むことはできない。
// 代わりに**台帳の `bare` 列**と突き合わせる。台帳は解析器が正規化して作ったもので、
// そちらとずれた時点で `surface_bare` が壊れる。写しの一致より強い検査である。

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { stripDiacritics } from '../diacritics.mjs';
import { PATHS } from '../config.mjs';
import { readLexicon } from '../ledger.mjs';

test('タンウィーンとハラカだけを落とす', () => {
  assert.equal(stripDiacritics('لَوْنٌ'), 'لون');
  assert.equal(stripDiacritics('أُذُنٌ'), 'أذن');
});

test('字の異形は変えない（正規化を自前で書かない）', () => {
  // أ を ا にしない、ة を ه にしない。それは解析器の仕事である
  assert.equal(stripDiacritics('أ'), 'أ');
  assert.equal(stripDiacritics('مَكْتَبَة'), 'مكتبة');
});

test('アラビア数字（٠-٩）を落とさない', () => {
  // 文字クラスの上端を書き間違えると U+0660-0669 が範囲に入る
  assert.equal(stripDiacritics('١٢٣'), '١٢٣');
});

test('台帳の bare 列を再現する', (t) => {
  if (!fs.existsSync(PATHS.lexicon)) {
    t.skip(`台帳が無いので飛ばす: ${PATHS.lexicon}（cd ../darasa-morph && make handoff）`);
    return;
  }
  const { rows } = readLexicon(PATHS.lexicon);
  const mismatched = rows.filter((r) => stripDiacritics(r.diac) !== r.bare);
  assert.equal(
    mismatched.length,
    0,
    `台帳の bare と食い違う: ${mismatched.slice(0, 3).map((r) => r.lemma_id)}`,
  );
});
