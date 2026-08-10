#!/usr/bin/env node
// scripts/build-vocab/verify.mjs
//
// 段階4 Q1 の完了条件を、生成物の実物に対して検査する。
//
//   node scripts/build-vocab/verify.mjs
//
// 単体テスト（`node --test scripts/build-vocab/test/`）が部品を見るのに対し、
// こちらは **出来上がった cards.json とリポジトリの状態**を見る。

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { PATHS, REPO_ROOT, FREQUENCY } from './config.mjs';
import { extractAll } from './extract.mjs';
import { cleanItem } from './clean.mjs';
import { FORBIDDEN_CARD_KEYS } from './serialize.mjs';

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
  execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts/build-vocab/build.mjs'), '--out', outDir, '--no-gloss'], {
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

check('教材語彙 358 語すべてにカードが存在する', () => {
  const { items } = extractAll(PATHS.vocabDocs);
  const raw = new Set(items.map((i) => i.arabic));
  assert(raw.size === 358, `教材語彙が ${raw.size} 語になっている（358 のはず）`);

  // 括弧・スラッシュを処理したあとの見出しが、すべてどれかのカードに載っていること
  const entries = items.flatMap(cleanItem);
  const covered = new Set();
  for (const card of cards.cards) {
    if (card.source === 'vocab') covered.add(card.card_id);
  }
  assert(covered.size > 0, '教材由来のカードが1枚も無い');

  // 教材の 358 語が、1語ももれなくカードに辿り着けること。
  // 括弧を外しスラッシュで割った見出しの**すべて**が対象である。
  const map = JSON.parse(fs.readFileSync(path.join(PATHS.cache, 'surface-to-card.json'), 'utf8'));
  const byRaw = new Map();
  for (const item of items) {
    const targets = cleanItem(item).map((e) => map[e.surface]);
    if (!byRaw.has(item.arabic)) byRaw.set(item.arabic, new Set());
    for (const t of targets) byRaw.get(item.arabic).add(t);
  }
  const missing = [...byRaw.entries()].filter(([, ids]) => ids.size === 0 || [...ids].some((id) => !id || !byId.has(id)));
  assert(missing.length === 0, `カードが無い語: ${missing.slice(0, 5).map(([w]) => w).join(', ')}`);
  assert(byRaw.size === 358, `カードに辿り着いた語が ${byRaw.size} 語`);
  return `${raw.size} 語すべてが ${covered.size} 枚のカードに対応（見出し ${entries.length} 件を経由）`;
});

check('153 件の重複が lemma_id で統合されている', () => {
  const { items } = extractAll(PATHS.vocabDocs);
  const seen = new Map();
  for (const i of items) seen.set(i.arabic, (seen.get(i.arabic) ?? 0) + 1);
  // PHASE4-PLAN.md §1.4 の「重複して出る語 153」は**語の数**である
  // （延べの重複回数は 534 − 358 = 176。大半は同じ課の Flashcards と WordMatch の重なり）
  const duplicated = [...seen.entries()].filter(([, n]) => n > 1);
  assert(duplicated.length === 153, `重複して出る語が ${duplicated.length} 語（153 のはず）`);

  // 統合の実体は「同じ見出しが必ず同じ card_id に落ちる」こと。
  //
  // ⚠️ 「同じ `surface_diac` のカードが2枚ある」を統合漏れと見なしてはいけない。
  //    نَقْدٌ（現金）と نَقْدًا（現金で）は `نَقْد_1` / `نَقْد_2` という**別のレンマ**で、
  //    calima では見出し形まで同じになる（VOCAB-DATA.md §4.2 の 6,123 件）。
  //    2枚あるのが正しい。
  const map = JSON.parse(fs.readFileSync(path.join(PATHS.cache, 'surface-to-card.json'), 'utf8'));
  const entries = items.flatMap(cleanItem);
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
  return `重複 ${duplicated.length} 語を統合。見出し ${surfaces} 種 → カード ${targets} 枚（${surfaces - targets} 種が合流）`;
});

check('元の MDX が変更されていない', () => {
  const diff = git(['status', '--porcelain', '--', 'docs']).trim();
  assert(diff === '', `docs/ に差分がある:\n${diff}`);
  return 'docs/ に差分なし';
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

check('arabic リポジトリに cards.json がコミットされていない', () => {
  const tracked = git(['ls-files']).split('\n').filter((f) => /cards\.json$|roots\.json$/.test(f));
  assert(tracked.length === 0, `追跡されている: ${tracked.join(', ')}`);
  return '追跡なし';
});

check('cards.json / roots.json / 中間ファイルが .gitignore されている', () => {
  const targets = ['cards.json', 'roots.json', 'scripts/build-vocab/.cache/analyze.json'];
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

check('npm run build が cards.json を読まない', () => {
  // ⚠️ 素朴に文字列 "cards.json" を探すと、**コメントで言及しているだけ**の箇所が
  //    引っかかる（Q2 以降の src/vocab は cards.json の形をコメントで説明している）。
  //    見たいのは「ビルドが実際に読むか」なので、コメントを落としてから、
  //    取得・読み込みの形をしているものだけを探す。
  const sources = git(['ls-files', '--', 'src', 'docusaurus.config.ts', 'sidebars.ts'])
    .split('\n')
    .filter((f) => /\.(ts|tsx|js|jsx|mjs|json)$/.test(f));

  const hits = [];
  for (const file of sources) {
    const text = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    // import / require / fetch / <script src> のいずれかで cards.json を指していないか
    if (/(?:import|require|fetch|from|src\s*=)[^\n;]*cards\.json/.test(code)) hits.push(file);
  }
  assert(hits.length === 0, `サイトのソースが読み込んでいる: ${hits.join(', ')}`);

  const buildDir = path.join(REPO_ROOT, 'build');
  if (fs.existsSync(buildDir)) {
    const stray = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name === 'cards.json' || e.name === 'roots.json') stray.push(full);
      }
    };
    walk(buildDir);
    assert(stray.length === 0, `ビルド出力に混ざっている: ${stray.join(', ')}`);
  }
  return 'サイトのソースにもビルド出力にも無し';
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

  const readme = fs.readFileSync(path.join(PATHS.cardsRepo, 'README.md'), 'utf8');
  for (const step of ['make fetch-db', 'make handoff', 'make vocab']) {
    assert(readme.includes(step), `README に生成手順 ${step} が無い`);
  }
  return `LICENSE ${license.split('\n').length} 行 / NOTICE / README`;
});

check('CAMeL 頻度リストを NOTICE に書いていない（派生元に含めていない）', () => {
  const notice = fs.readFileSync(path.join(PATHS.cardsRepo, 'NOTICE'), 'utf8');
  const claimsDerivation = /CC BY-SA[^\n]*\n?[^\n]*派生元に含まれ(る|ている)(?!ない)/.test(notice);
  assert(!claimsDerivation, 'NOTICE が頻度リストを派生元として挙げている');
  assert(notice.includes('派生元に含まれていない'), 'NOTICE に「含まれていない」の明記が無い');
  return '明記あり';
});

check('台帳をこのリポジトリにコピーしていない', () => {
  const tracked = git(['ls-files']).split('\n');
  const copied = tracked.filter((f) =>
    /(^|\/)(lexicon|lemma-freq|lexicon-collisions|gloss-worklist)\.tsv$/.test(f),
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
