#!/usr/bin/env node
// verify.mjs
//
// 段階4 Q1 の完了条件を、生成物の実物に対して検査する。
//
//   node verify.mjs
//
// 単体テスト（`node --test test/`）が部品を見るのに対し、
// こちらは **出来上がった cards.json とリポジトリの状態**を見る。
//
// ⚠️ サイト側の検査（`npm run build` が cards.json を読まないこと・
//    `docs/` に差分が出ないこと）は **`arabic` に残っている。**
//    ここからは見えない（教材 MDX も Docusaurus のソースも別リポジトリ）。
//    移した先は `arabic` の語彙書き出し側である（MIGRATION-REPOS.md M2）。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { PATHS, REPO_ROOT, FREQUENCY } from './config.mjs';
import { readVocabSource } from './vocab-source.mjs';
import { readManualCardsTsv } from './manual.mjs';
import { readExcludeTsv } from './exclude.mjs';
import { readUnitsTsv } from './units.mjs';
import { readFrequencyOrder } from './ledger.mjs';
import { capThemeOf, themeOf } from './cards.mjs';
import { readSurfaceOverridesTsv } from './surface-overrides.mjs';
import { stripDiacritics } from './diacritics.mjs';
import { FORBIDDEN_CARD_KEYS } from './serialize.mjs';
import { fitsSurface, isMisaligned, PATTERN_POS } from './patterns.mjs';

let failures = 0;
const results = [];

function check(name, fn) {
  try {
    const detail = fn();
    results.push(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    failures += 1;
    results.push(`  ✗ ${name}\n      ${err.message.split('\n').join('\n      ')}`);
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function git(args, cwd = REPO_ROOT) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function build(outDir, env = {}) {
  execFileSync(process.execPath, [path.join(REPO_ROOT, 'build.mjs'), '--out', outDir, '--no-gloss'], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    stdio: 'pipe',
  });
}

const cardsFile = path.join(PATHS.cardsRepo, 'cards.json');
assert(fs.existsSync(cardsFile), `${cardsFile} が無い。先に build.mjs を回すこと`);
const cards = JSON.parse(fs.readFileSync(cardsFile, 'utf8'));
const byId = new Map(cards.cards.map((c) => [c.card_id, c]));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'darasa-vocab-verify-'));

// ---------------------------------------------------------------------------
// A. card_id の安定性 ← これが唯一の取り返しのつかない失敗（CLAUDE.md A-1）
// ---------------------------------------------------------------------------

check('2回生成してバイト単位で一致する', () => {
  const a = path.join(tmp, 'a');
  const b = path.join(tmp, 'b');
  build(a);
  build(b);
  for (const file of ['cards.json', 'roots.json']) {
    const left = fs.readFileSync(path.join(a, file));
    const right = fs.readFileSync(path.join(b, file));
    assert(left.equals(right), `${file} が一致しない（${left.length} vs ${right.length} バイト）`);
  }
  return `cards.json ${fs.statSync(path.join(a, 'cards.json')).size} バイト`;
});

check('版を上げても card_id が変わらない', () => {
  // 頻度補充の範囲を広げる = カードが増える = version が上がる。
  // そのときに既存カードの card_id と見出しが1つも動かないこと。
  const wider = path.join(tmp, 'wider');
  build(wider, { VOCAB_SCAN_TOP: String(FREQUENCY.scanTop + 500) });
  const next = JSON.parse(fs.readFileSync(path.join(wider, 'cards.json'), 'utf8'));
  assert(next.version !== cards.version, '版が上がっていない。検査になっていない');
  assert(next.cards.length > cards.cards.length, 'カードが増えていない。検査になっていない');

  const nextById = new Map(next.cards.map((c) => [c.card_id, c]));
  for (const card of cards.cards) {
    const after = nextById.get(card.card_id);
    assert(after, `card_id が消えた: ${card.card_id}`);
    assert(
      after.surface_diac === card.surface_diac,
      `card_id ${card.card_id} が別の語を指すようになった: ${card.surface_diac} → ${after.surface_diac}`,
    );
  }
  return `${cards.version.slice(0, 8)} → ${next.version.slice(0, 8)}、${cards.cards.length} → ${next.cards.length} 枚`;
});

check('card_id が重複していない', () => {
  assert(byId.size === cards.cards.length, `${cards.cards.length - byId.size} 件の重複`);
  return `${byId.size} 枚`;
});

check('教材語彙と頻度補充の間に重複カードが1件もない', () => {
  const vocab = new Set(cards.cards.filter((c) => c.source === 'vocab').map((c) => c.card_id));
  const freq = cards.cards.filter((c) => c.source === 'frequency').map((c) => c.card_id);
  const dup = freq.filter((id) => vocab.has(id));
  assert(dup.length === 0, `重複: ${dup.slice(0, 5).join(', ')}`);
  return `教材 ${vocab.size} 枚 / 頻度補充 ${freq.length} 枚`;
});

// ---------------------------------------------------------------------------
// B. 教材語彙の網羅（PHASE4-PLAN.md §1.4 / §4.1）
// ---------------------------------------------------------------------------

// ⚠️ ここは **`vocab-source.tsv` の見出し**を見る。
//    教材 MDX の生の項目（358 語）は private 側にしか無いので、
//    「358 語ある」「重複が 153 語ある」は**書き出す側の検査**である
//    （MIGRATION-REPOS.md M2。`#items` 行だけがこちらに渡ってくる）。

check('教材語彙のすべての見出しにカードが存在する', () => {
  const { entries, itemCount } = readVocabSource(PATHS.vocabSource);
  assert(entries.length > 0, 'vocab-source.tsv に見出しが1件も無い');

  const covered = new Set();
  for (const card of cards.cards) {
    if (card.source === 'vocab') covered.add(card.card_id);
  }
  assert(covered.size > 0, '教材由来のカードが1枚も無い');

  // 見出しが1つももれなくカードに辿り着けること
  const map = JSON.parse(fs.readFileSync(path.join(PATHS.cache, 'surface-to-card.json'), 'utf8'));
  const missing = entries.filter((e) => !map[e.surface] || !byId.has(map[e.surface]));
  assert(
    missing.length === 0,
    `カードが無い見出し: ${missing.slice(0, 5).map((e) => e.surface).join(', ')}`,
  );
  const unique = new Set(entries.map((e) => e.surface));
  return (
    `見出し ${entries.length} 件（${unique.size} 種）が ${covered.size} 枚のカードに対応` +
    `（教材の項目 ${itemCount ?? '?'} 件）`
  );
});

check('同じ見出しが複数のカードに割れていない（重複が統合されている）', () => {
  const { entries } = readVocabSource(PATHS.vocabSource);

  // 統合の実体は「同じ見出しが必ず同じ card_id に落ちる」こと。
  //
  // ⚠️ 「同じ `surface_diac` のカードが2枚ある」を統合漏れと見なしてはいけない。
  //    نَقْدٌ（現金）と نَقْدًا（現金で）は `نَقْد_1` / `نَقْد_2` という**別のレンマ**で、
  //    calima では見出し形まで同じになる（VOCAB-DATA.md §4.2 の 6,123 件）。
  //    2枚あるのが正しい。
  const map = JSON.parse(fs.readFileSync(path.join(PATHS.cache, 'surface-to-card.json'), 'utf8'));
  const perSurface = new Map();
  for (const e of entries) {
    const cardId = map[e.surface];
    assert(cardId, `カードに辿り着かない見出し: ${e.surface}`);
    assert(byId.has(cardId), `存在しないカードを指している: ${e.surface} → ${cardId}`);
    if (!perSurface.has(e.surface)) perSurface.set(e.surface, new Set());
    perSurface.get(e.surface).add(cardId);
  }
  const split = [...perSurface.entries()].filter(([, ids]) => ids.size > 1);
  assert(split.length === 0, `同じ見出しが複数のカードに割れた: ${split.map(([s]) => s).join(', ')}`);

  const surfaces = perSurface.size;
  const targets = new Set(Object.values(map)).size;
  assert(surfaces >= targets, '見出しよりカードが多い（合流の計算が壊れている）');
  return `見出し ${surfaces} 種 → カード ${targets} 枚（${surfaces - targets} 種が合流）`;
});

check('入力（vocab-source.tsv / overrides.tsv）を書き換えていない', () => {
  // 生成器は cards.json / roots.json / REPORT.md しか書かない。
  // ⚠️ overrides.tsv を触ると card_id の対応が変わり、学習履歴が別のカードに移る
  //    （MIGRATION-REPOS.md §3 のリスク表）。
  //
  // ⚠️ **include.tsv / manual-cards.tsv はここで見ない。**
  //    あれは人がその場で行を足す入力なので、「未コミットの差分がある」状態が
  //    正常系である。git の状態で見ると、足すたびに検査が落ちて意味を失う。
  //    「生成器が書き換えない」ことは build.mjs が入力のハッシュで直接見ている。
  const diff = git(
    ['status', '--porcelain', '--', 'vocab-source.tsv', 'overrides.tsv'],
    PATHS.cardsRepo,
  ).trim();
  assert(diff === '', `入力に差分がある:\n${diff}`);
  return '差分なし';
});

check('vocab: と manual: が混ざっていない（段階5 §3.7）', () => {
  // ⚠️ `vocab:` は教材の MDX が正なので、教材から語が消えれば消える。
  //    `manual:` は手で消したときだけ消える。混ぜると、教材を編集したときに
  //    手で足したカードが黙って消える。
  const declared = new Set(readManualCardsTsv(PATHS.manualCards).map((row) => row.card_id));
  const manual = cards.cards.filter((c) => c.card_id.startsWith('manual:'));
  const vocab = cards.cards.filter((c) => c.card_id.startsWith('vocab:'));

  for (const card of manual) {
    assert(card.source === 'manual', `${card.card_id} の source が manual でない: ${card.source}`);
    assert(declared.has(card.card_id), `${card.card_id} が manual-cards.tsv に無い`);
    assert(card.vocab_path === null, `${card.card_id} に vocab_path がある（教材由来に見える）`);
  }
  for (const card of vocab) {
    assert(card.source === 'vocab', `${card.card_id} の source が vocab でない: ${card.source}`);
    assert(!declared.has(card.card_id), `${card.card_id} が manual-cards.tsv にもある`);
  }
  // 接頭辞は3つだけ。増やすときは「いつ消えるか」を決めてからにすること
  const unknown = cards.cards.filter((c) => !/^(lex|vocab|manual):/.test(c.card_id));
  assert(unknown.length === 0, `知らない接頭辞: ${unknown.slice(0, 3).map((c) => c.card_id)}`);

  return `vocab: ${vocab.length} 枚 / manual: ${manual.length} 枚`;
});

check('見出しの差し替えが cards.json に反映されている', () => {
  // ⚠️ 直すのは**表示だけ**である。card_id（＝ lemma_id）が動いていないことも一緒に見る。
  //    動いていたら学習履歴が別のカードへ移っている（CLAUDE.md A-1）。
  const rows = readSurfaceOverridesTsv(PATHS.surfaceOverrides);
  if (rows.length === 0) return '表が空';

  const missing = [];
  for (const row of rows) {
    const card = byId.get(`lex:${row.lemma_id}`);
    if (!card) {
      // カードになっていないレンマ。頻度の範囲を狭めれば起こりうるので落とさない
      missing.push(row.lemma_id);
      continue;
    }
    assert(
      card.surface_diac === row.surface_diac,
      `${card.card_id} の見出しが差し替わっていない: ${card.surface_diac}（表は ${row.surface_diac}）`,
    );
    assert(
      card.surface_bare === stripDiacritics(row.surface_diac),
      `${card.card_id} の surface_bare が見出しと合っていない: ${card.surface_bare}`,
    );
    // key は無母音の衝突判定に使う。差し替えた見出しのものに揃っていないと、
    // 「母音を付けて出す」判定が別の語の組で行われる（CLAUDE.md A-6）
    assert(card.key, `${card.card_id} に key が無い`);
    assert(
      card.key === stripDiacritics(card.key),
      `${card.card_id} の key に母音記号が残っている: ${card.key}`,
    );
  }
  const applied = rows.length - missing.length;
  return (
    `${applied} / ${rows.length} 件が反映` +
    (missing.length ? `（カードが無い: ${missing.join(', ')}）` : '')
  );
});

check('exclude.tsv のレンマがカードになっていない', () => {
  const rows = readExcludeTsv(PATHS.exclude);
  if (rows.length === 0) return '外す指定は無い';
  const leaked = rows.filter((row) => byId.has(`lex:${row.lemma_id}`));
  assert(
    leaked.length === 0,
    `外したはずのレンマがカードにある: ${leaked.slice(0, 5).map((r) => r.lemma_id).join(', ')}`,
  );
  return `${rows.length} 行、カードへの流入 0 件`;
});

check('訳語つきのカードに、見出しが同じ組が1つも無い', () => {
  // 母音を付けても見出しが同じで、どちらにも訳語がある組は、表を見ただけでは
  // どちらの訳を答えればよいか決まらない。**問題として成立していない**（CLAUDE.md A-6）。
  //
  // ⚠️ 訳語の無いカードは出題されないので数えない。訳語を確認して manual に上げた
  //    ときにここで止まったら、exclude.tsv で片方を外すか、surface-overrides.tsv で
  //    見出しを区別すること（REPORT.md §4.1 に組の一覧が出る）。
  const byFront = new Map();
  for (const card of cards.cards) {
    if (!card.gloss_ja) continue;
    if (!byFront.has(card.surface_diac)) byFront.set(card.surface_diac, []);
    byFront.get(card.surface_diac).push(card.card_id);
  }
  const groups = [...byFront.values()].filter((ids) => ids.length > 1);
  assert(
    groups.length === 0,
    `${groups.length} 組: ${groups.slice(0, 5).map((ids) => ids.join(' / ')).join('、')}`,
  );
  return `訳語つき ${[...byFront.values()].reduce((n, ids) => n + ids.length, 0)} 枚`;
});

check('束の語が束ごとにまとまり、units.tsv の順に、束の中は頻度順に並んでいる', () => {
  // サイトは cards.json の並び順のとおりに新しいカードを入れる。
  // 束がばらけていたら「束ごとに入れる」が成り立たない
  const rows = readUnitsTsv(PATHS.units);
  if (rows.length === 0) return '束は無い';
  const order = [];
  for (const row of rows) if (!order.includes(row.unit)) order.push(row.unit);

  const freq = cards.cards.filter((c) => c.source === 'frequency');
  const seen = [];
  let unbundledStarted = false;
  for (const card of freq) {
    if (!card.unit) {
      unbundledStarted = true;
      continue;
    }
    assert(!unbundledStarted, `束に入っていない語のあとに束の語がある: ${card.card_id}（${card.unit}）`);
    if (seen[seen.length - 1] !== card.unit) {
      assert(!seen.includes(card.unit), `束「${card.unit}」が2か所に割れている: ${card.card_id}`);
      seen.push(card.unit);
    }
  }
  const expected = order.filter((name) => seen.includes(name));
  assert(
    JSON.stringify(seen) === JSON.stringify(expected),
    `束の順が units.tsv と違う: ${seen.slice(0, 5).join(' → ')}…`,
  );

  // 束の中は頻度順。頻度の数値は cards.json に無いので台帳から引く（ビルド時と同じ材料）
  const rankOf = new Map(readFrequencyOrder(PATHS.lemmaFreq).map((f) => [f.lemma_id, f.rank]));
  for (const name of seen) {
    const ranks = freq.filter((c) => c.unit === name).map((c) => rankOf.get(c.card_id.slice(4)));
    for (let i = 1; i < ranks.length; i += 1) {
      assert(ranks[i - 1] < ranks[i], `束「${name}」の中が頻度順になっていない`);
    }
  }
  return `束 ${seen.length} 個 / 束の語 ${freq.filter((c) => c.unit).length} 語`;
});

check('束に入っているのは頻度補充の語だけ', () => {
  // 教材の語は教材のページの並びで、include.tsv の語は頻度順より前に出る。
  // 束はそのどちらも動かさない
  const stray = cards.cards.filter((c) => c.unit && c.source !== 'frequency');
  assert(stray.length === 0, `頻度補充でないカードに束が付いている: ${stray.slice(0, 5).map((c) => c.card_id).join(', ')}`);
  return 'なし';
});

check('訳語つきの頻度語がすべてどこかの束に入っている', () => {
  // 束に入っていない語は、すべての束のあとに回る。訳語を manual に上げても
  // 束に入れ忘れると、700 語以上あとまで出てこない。ここで止めて気づかせる
  if (readUnitsTsv(PATHS.units).length === 0) return '束は無い（頻度順のまま）';
  const unbundled = cards.cards.filter((c) => c.source === 'frequency' && c.gloss_ja && !c.unit);
  assert(
    unbundled.length === 0,
    `${unbundled.length} 語: ${unbundled.slice(0, 5).map((c) => `${c.surface_diac}（${c.gloss_ja}）`).join('、')}\n` +
      'units.tsv のどこかの束に入れること（REPORT.md §1.2 に一覧が出る）',
  );
  return `訳語つきの頻度語 ${cards.cards.filter((c) => c.source === 'frequency' && c.gloss_ja).length} 語すべて`;
});

check('場面のページの語に theme が無い（導入の上限をかけない）', () => {
  // theme はサイトが「同じ種類の語は1日 N 枚まで」に使う。場面のページの語は
  // 主題でまとまった組なので上限をかけない（cards.mjs の THEMATIC_VOCAB_DIRS）
  let scenes = 0;
  for (const card of cards.cards.filter((c) => c.source === 'vocab')) {
    assert(
      card.theme === capThemeOf(card.vocab_path),
      `${card.card_id} の theme が規則と違う: ${card.theme}（${card.vocab_path}）`,
    );
    if (card.theme === null && themeOf(card.vocab_path) !== null) scenes += 1;
  }
  return `上限をかけない教材の語 ${scenes} 枚`;
});

check('型（pattern）は見出しを書き表しているものだけで、Buckwalter を含まない', () => {
  // 型は答えの面に出る。見出しと合わない型を出すと、別の種類の語の課へつないでしまう（patterns.mjs）
  let withPattern = 0;
  for (const card of cards.cards) {
    assert('pattern' in card, `${card.card_id} に pattern の欄が無い`);
    if (card.pattern === null) continue;
    withPattern += 1;
    assert(typeof card.pattern === 'string' && /[1-4]/.test(card.pattern), `${card.card_id} の型に語根の位置が無い: ${card.pattern}`);
    // 数字 1〜4 以外はアラビア文字と記号だけ（Buckwalter の * $ < > や英字は学習者が読めないので出さない）
    assert(/^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF1-4]+$/.test(card.pattern), `${card.card_id} の型に想定外の文字: ${card.pattern}`);
    assert(card.card_id.startsWith('lex:'), `${card.card_id} はレンマが無いのに型がある`);
    assert(fitsSurface(card.pattern, card.surface_diac), `${card.card_id} の型が見出しと合わない: ${card.pattern} / ${card.surface_diac}`);
    assert(!isMisaligned(card.pattern), `${card.card_id} の型は語根の位置を取り違えている: ${card.pattern}`);
    assert(PATTERN_POS.has(card.pos), `${card.card_id} は名詞・動詞・形容詞でないのに型がある: ${card.pos}`);
  }
  return `型あり ${withPattern} / ${cards.cards.length} 枚`;
});

check('手で拾ったレンマが重複していない', () => {
  const ids = cards.cards.map((c) => c.card_id);
  assert(new Set(ids).size === ids.length, 'card_id が重複している');
  const include = cards.cards.filter((c) => c.source === 'include');
  for (const card of include) {
    assert(card.card_id.startsWith('lex:'), `${card.card_id} が lex: で始まっていない`);
  }
  return include.length ? `include ${include.length} 枚` : '手で拾ったレンマは無い';
});

// ---------------------------------------------------------------------------
// C. cards.json の中身（ライセンスと訳語の規律）
// ---------------------------------------------------------------------------

check('cards.json に freq / freq_rank が含まれていない', () => {
  const text = fs.readFileSync(cardsFile, 'utf8');
  for (const key of ['"freq"', '"freq_rank"', '"rank"']) {
    assert(!text.includes(key), `${key} が見つかった`);
  }
  for (const card of cards.cards) {
    for (const key of FORBIDDEN_CARD_KEYS) assert(!(key in card), `${card.card_id} に ${key}`);
  }
  return '禁止キーなし';
});

check('gloss_en が cards.json に1件も含まれていない', () => {
  const text = fs.readFileSync(cardsFile, 'utf8');
  assert(!text.includes('gloss_en'), 'gloss_en が見つかった');
  return 'なし';
});

check('cards.json に source: mt 由来の訳語が1件も入っていない', () => {
  const glossText = fs.existsSync(PATHS.glossLemma) ? fs.readFileSync(PATHS.glossLemma, 'utf8') : '';
  const nonManual = new Map();
  for (const line of glossText.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const [id, ja, source] = line.split('\t');
    if (source !== 'manual') nonManual.set(`lex:${id}`, ja);
  }
  const leaked = cards.cards.filter((c) => nonManual.has(c.card_id) && c.gloss_ja === nonManual.get(c.card_id));
  assert(leaked.length === 0, `mt / dict の訳が載っている: ${leaked.slice(0, 3).map((c) => c.card_id)}`);
  const glossed = cards.cards.filter((c) => c.gloss_ja).length;
  return `訳語つき ${glossed} 枚、manual 以外の流入 0 件`;
});

check('cards.json に version（入力のハッシュ）が入っている', () => {
  assert(typeof cards.version === 'string' && cards.version.length >= 16, `version が不正: ${cards.version}`);
  assert(!('generated_at' in cards), '生成時刻が入っている（バイト一致検査が骨抜きになる）');
  return cards.version;
});

check('root_id が null のカードの割合が 60.5% と整合する', () => {
  const nullCount = cards.cards.filter((c) => !c.root_id).length;
  const ratio = nullCount / cards.cards.length;
  // 台帳全体で 39.5%。カード集合は品詞で絞ってあるので完全一致はしない
  assert(ratio > 0.3 && ratio < 0.5, `null 率 ${(ratio * 100).toFixed(1)}% は台帳の 39.5% から離れすぎ`);
  return `${nullCount} / ${cards.cards.length} = ${(ratio * 100).toFixed(1)}%（台帳は 39.5%）`;
});

// ---------------------------------------------------------------------------
// D. 配布物の分離（PHASE4-PLAN.md §4.13）
// ---------------------------------------------------------------------------

check('生成器のリポジトリに cards.json がコミットされていない', () => {
  // 生成器は MIT、生成物は GPL v2。**同じリポジトリに置かない**のが分けた理由である
  const tracked = git(['ls-files']).split('\n').filter((f) => /cards\.json$|roots\.json$/.test(f));
  assert(tracked.length === 0, `追跡されている: ${tracked.join(', ')}`);
  return '追跡なし';
});

check('cards.json / roots.json / 中間ファイルが .gitignore されている', () => {
  const targets = ['cards.json', 'roots.json', '.cache/analyze.json'];
  for (const target of targets) {
    // --no-index を付ける。付けないと「追跡済みだから無視されていない」と答えて
    // 規則そのものが壊れていても気づけない（darasa-morph の Makefile と同じ理由）
    try {
      git(['check-ignore', '--no-index', '-q', target]);
    } catch {
      throw new Error(`.gitignore に載っていない: ${target}`);
    }
  }
  return targets.join(', ');
});

check('gloss_en を含む中間ファイルが .gitignore されている', () => {
  const cacheFile = path.join(PATHS.cache, 'analyze.json');
  assert(fs.existsSync(cacheFile), `${cacheFile} が無い（先に build.mjs を回すこと）`);
  const text = fs.readFileSync(cacheFile, 'utf8');
  assert(text.includes('gloss_en'), '中間ファイルに gloss_en が無い。検査になっていない');
  const rel = path.relative(REPO_ROOT, cacheFile);
  git(['check-ignore', '--no-index', '-q', rel]);
  return `${rel}（gloss_en を含む）が無視対象`;
});

check('公開リポジトリの外を読まない', () => {
  // 生成器が読むのは、このリポジトリと**公開されている兄弟3つ**だけである。
  // private な arabic を読み始めると、公開リポジトリだけでは再現できなくなる
  // （MIGRATION-REPOS.md §2 の受け入れテスト）。
  //
  // ⚠️ ソースを文字列で grep する検査にしないこと。`DIRECTIVES.mdx` のような
  //    無関係な字面に当たるうえ、検査そのものの行が自分に当たる。
  //    見るべきは**解決済みのパス**である。
  const siblings = path.resolve(REPO_ROOT, '..');
  const allowed = ['darasa-vocab-cards', 'darasa-morph', 'darasa-gloss-ja'].map((r) =>
    path.join(siblings, r),
  );
  const outside = [];
  for (const [name, target] of Object.entries(PATHS)) {
    const resolved = path.resolve(target);
    const ok =
      resolved === REPO_ROOT ||
      resolved.startsWith(REPO_ROOT + path.sep) ||
      allowed.some((dir) => resolved === dir || resolved.startsWith(dir + path.sep));
    if (!ok) outside.push(`${name} → ${resolved}`);
  }
  assert(outside.length === 0, `公開リポジトリの外を指している:\n${outside.join('\n')}`);
  return `${Object.keys(PATHS).length} 個のパスすべてが自分か公開3リポジトリの中`;
});

check('darasa-vocab-cards に LICENSE / NOTICE / README がある', () => {
  const license = fs.readFileSync(path.join(PATHS.cardsRepo, 'LICENSE'), 'utf8');
  assert(license.includes('GNU GENERAL PUBLIC LICENSE'), 'LICENSE が GPL の全文でない');
  assert(license.includes('Version 2, June 1991'), 'LICENSE が version 2 でない');
  assert(license.includes('END OF TERMS AND CONDITIONS'), 'LICENSE が途中で切れている');

  const notice = fs.readFileSync(path.join(PATHS.cardsRepo, 'NOTICE'), 'utf8');
  for (const who of ['CAMeL Lab', 'Aramorph 1.2.1', 'Linguistic Data Consortium', 'QAMUS', 'Pennsylvania', 'Dehdari']) {
    assert(notice.includes(who), `NOTICE に ${who} が無い`);
  }

  // GPL v2 が求めるのは「対応するソース」に辿り着けることである。
  //
  // ⚠️ **具体的な make の手順が cards 側にあることを求めない。**
  //    手順は生成器（このリポジトリ）の README に一本化した。
  //    2箇所に書くと必ず片方が古くなる。cards 側に要るのは**案内**である。
  const readme = fs.readFileSync(path.join(PATHS.cardsRepo, 'README.md'), 'utf8');
  assert(
    readme.includes('darasa-vocab-builder'),
    'README が生成器（darasa-vocab-builder）を指していない。「対応するソース」に辿り着けない',
  );
  assert(
    notice.includes('darasa-vocab-builder'),
    'NOTICE が生成器（darasa-vocab-builder）を指していない',
  );
  return `LICENSE ${license.split('\n').length} 行 / NOTICE / README`;
});

check('CAMeL 頻度リストを NOTICE に書いていない（派生元に含めていない）', () => {
  const notice = fs.readFileSync(path.join(PATHS.cardsRepo, 'NOTICE'), 'utf8');
  const claimsDerivation = /CC BY-SA[^\n]*\n?[^\n]*派生元に含まれ(る|ている)(?!ない)/.test(notice);
  assert(!claimsDerivation, 'NOTICE が頻度リストを派生元として挙げている');
  assert(notice.includes('派生元に含まれていない'), 'NOTICE に「含まれていない」の明記が無い');
  return '明記あり';
});

check('入力をこのリポジトリにコピーしていない', () => {
  // 台帳・訳語・教材語彙はすべて隣から読む。コピーもコミットもしない
  const tracked = git(['ls-files']).split('\n');
  const copied = tracked.filter((f) =>
    /(^|\/)(lexicon|lemma-freq|lexicon-collisions|gloss-worklist|vocab-source|overrides|units|lemma)\.tsv$/.test(f),
  );
  assert(copied.length === 0, `台帳が入っている: ${copied.join(', ')}`);
  return 'なし';
});

// ---------------------------------------------------------------------------

process.stdout.write(results.join('\n') + '\n');
fs.rmSync(tmp, { recursive: true, force: true });

if (failures > 0) {
  process.stderr.write(`\n${failures} 件の検査に失敗した\n`);
  process.exit(1);
}
process.stdout.write(`\n${results.length} 件すべて通った\n`);
