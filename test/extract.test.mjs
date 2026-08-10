// 抽出と正規化（PHASE4-PLAN.md §4.1）

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { extractFromSource, extractAll } from '../extract.mjs';
import { splitParenthetical, splitAlternatives, cleanItem, stripDiacritics } from '../clean.mjs';
import { PATHS, REPO_ROOT } from '../config.mjs';
import { readLexicon } from '../ledger.mjs';

test('items={[...]} を AST から取り出す', () => {
  const src = `
import { Flashcards } from '@site/src/components/Quiz';

<Flashcards
  title="色"
  items={[
    { arabic: "لَوْنٌ (lawn)", translation: "色", detail: "女性形: -" },
    { arabic: "أَبْيَضُ", translation: "白" },
  ]}
/>
`;
  const items = extractFromSource(src, 'topics/07-colors');
  assert.equal(items.length, 2);
  assert.equal(items[0].arabic, 'لَوْنٌ (lawn)');
  assert.equal(items[1].translation, '白');
});

test('文字列の中の ]} や } で壊れない', () => {
  const src = `<WordMatch items={[{ arabic: "س", translation: "]} は括弧" }]} />`;
  const items = extractFromSource(src, 'x');
  assert.equal(items.length, 1);
  assert.equal(items[0].translation, ']} は括弧');
});

test('items を持たない用法（src=）は無視する', () => {
  const src = `<Flashcards src="/cards.json" title="外部" />`;
  assert.deepEqual(extractFromSource(src, 'x'), []);
});

test('括弧の分離 — 複数形の注記は残し、翻字は捨てる', () => {
  const plural = splitParenthetical('أُذُنٌ (ج: آذَانٌ)');
  assert.equal(plural.headword, 'أُذُنٌ');
  assert.deepEqual(plural.notes, ['複数形: آذَانٌ']);

  const translit = splitParenthetical('لَوْنٌ (lawn)');
  assert.equal(translit.headword, 'لَوْنٌ');
  assert.deepEqual(translit.notes, []);
  assert.deepEqual(translit.dropped, ['lawn']);
});

test('スラッシュは別カードに割る（1枚にしない）', () => {
  assert.deepEqual(splitAlternatives('بَنْكٌ / مَصْرِفٌ'), ['بَنْكٌ', 'مَصْرِفٌ']);
  assert.deepEqual(splitAlternatives('إِذَا / إِنْ / لَوْ'), ['إِذَا', 'إِنْ', 'لَوْ']);
});

test('タンウィーンを自前で剥がさない（解析器に渡す形のまま）', () => {
  const [card] = cleanItem({ vocabPath: 'x', component: 'Flashcards', index: 0, arabic: 'لَوْنٌ', translation: '色', detail: null });
  assert.equal(card.surface, 'لَوْنٌ');
  assert.ok(card.surface.includes('ٌ'), 'ダンマタンが残っていること');
});

test('母音記号の除去は Arabic.tsx と同じ規則で、台帳の bare を再現する', () => {
  // src/components/Arabic.tsx の removeDiacritics と同じ文字クラスであること
  const arabicTsx = fs.readFileSync(path.join(REPO_ROOT, 'src/components/Arabic.tsx'), 'utf8');
  assert.ok(
    arabicTsx.includes('[\\u064B-\\u065F\\u0670]'),
    'Arabic.tsx の文字クラスが変わっている。clean.mjs の DIACRITICS も合わせること',
  );

  const { rows } = readLexicon(PATHS.lexicon);
  const mismatched = rows.filter((r) => stripDiacritics(r.diac) !== r.bare);
  assert.equal(mismatched.length, 0, `台帳の bare と食い違う: ${mismatched.slice(0, 3).map((r) => r.lemma_id)}`);
});

test('MDX を1文字も書き換えていない（CLAUDE.md A-5）', () => {
  // 抽出を通したあとに docs/ に差分が出ていないこと。
  // QuestionId.ts が問題文の内容ハッシュで ID を作っているので、
  // 編集すると過去の回答が失効し WordMatch の出題が壊れる。
  extractAll(PATHS.vocabDocs);
  const diff = execFileSync('git', ['status', '--porcelain', '--', 'docs'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(diff.trim(), '', `docs/ に差分がある:\n${diff}`);
});

test('教材語彙は 358 語ある（PHASE4-PLAN.md §1.4 の実測と合う）', () => {
  const { items } = extractAll(PATHS.vocabDocs);
  assert.equal(new Set(items.map((i) => i.arabic)).size, 358);
});
