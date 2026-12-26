#!/usr/bin/env node
// build.mjs
//
// 段階4 Q1 — cards.json / roots.json を生成し、darasa-vocab-cards に置く。
//
//   node build.mjs [--dry-run] [--out <dir>] [--refresh]
//
// ⚠️ 生成物は **GPL v2 のリポジトリ**へ書く（PHASE4-PLAN.md §4.13）。
//    生成器（このリポジトリ）は MIT、生成物は GPL v2 である。
// ⚠️ 教材 MDX は読まない。`darasa-vocab-cards/vocab-source.tsv` を読む
//    （MIGRATION-REPOS.md M1）。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { PATHS, FREQUENCY, GENERATOR_VERSION } from './config.mjs';
import { readVocabSource } from './vocab-source.mjs';
import { analyzeSurfaces, requireAnalyzer } from './analyze.mjs';
import { resolveLemma } from './resolve.mjs';
import { readLexicon, readFrequencyOrder } from './ledger.mjs';
import {
  readGlossTsv,
  writeGlossTsv,
  applyGloss,
  publishableGlosses,
  fulfillment,
} from './gloss.mjs';
import {
  buildVocabCards,
  buildFrequencyCards,
  buildRoots,
  findBareCollisions,
  findDiacCollisions,
} from './cards.mjs';
import {
  buildIncludeCards,
  buildManualCards,
  readIncludeTsv,
  readManualCardsTsv,
} from './manual.mjs';
import { applySurfaceOverrides, readSurfaceOverridesTsv } from './surface-overrides.mjs';
import { applyVerbCitationForms } from './citation.mjs';
import { readExcludeTsv, checkExclusions, partitionExclusions } from './exclude.mjs';
import { readUnitsTsv, checkUnits, arrangeByUnits, summarizeUnits } from './units.mjs';
import { attachPatterns } from './patterns.mjs';
import { serializeCards, serializeRoots, toJson, FORBIDDEN_CARD_KEYS } from './serialize.mjs';
import { renderReport } from './report.mjs';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const at = argv.indexOf(name);
  return at === -1 ? fallback : argv[at + 1];
};

const DRY_RUN = flag('--dry-run');
/** 出力先。検証では一時ディレクトリを指す */
const OUT_DIR = path.resolve(opt('--out', PATHS.cardsRepo));
const REFRESH = flag('--refresh');
/** 訳語オーバーレイへの流し込みを飛ばす（検証で2回回すときに使う） */
const NO_GLOSS = flag('--no-gloss');
/** 生成時刻を固定できるようにする。2回生成の一致検査で使う */
const GENERATED_AT = process.env.SOURCE_DATE ?? new Date().toISOString();

const log = (msg) => process.stderr.write(msg + '\n');
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function hashFile(file) {
  try {
    return sha256(fs.readFileSync(file));
  } catch (err) {
    if (err.code === 'ENOENT') return 'absent';
    throw err;
  }
}

/**
 * 人が決めた同音語の割り当て（darasa-vocab-cards/overrides.tsv）。
 *
 * `عَيْنٌ`（目）は calima では `عَيْن_2`(eye) / `_3`(water spring) / `_4`(letter name) に
 * 割れ、母音を付けても品詞でも区別できない。頻度順は当てにならない
 * （VOCAB-DATA.md §4.1 の全寄せの歪み）ので、**人が決めた分だけ表に書く。**
 *
 * ⚠️ この表は生成物と同じ GPL v2 のリポジトリに置く。
 *    calima のレンマ識別子を arabic 側に持ち込まないためである（§4.13）。
 */
function readOverrides(file) {
  const out = new Map();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { map: out, file, present: false };
    throw err;
  }
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const [surface, lemmaId] = line.split('\t');
    if (surface && lemmaId) out.set(surface, lemmaId);
  }
  return { map: out, file, present: true };
}

async function main() {
  const meta = await requireAnalyzer();
  log(`解析器: ${meta.analyzer}（morphcli）/ calima ${meta.calima_version}`);

  // ---- 入力 -----------------------------------------------------------------
  // 人が書く入力のハッシュ。生成の最後に見比べる（下の「入力を書き換えていない」）。
  // ⚠️ `glossLemma` は入っていない。あれは**書き込み先**でもある（教材の訳の流し込み）
  const inputHashes = [
    PATHS.vocabSource,
    PATHS.overrides,
    PATHS.surfaceOverrides,
    PATHS.include,
    PATHS.manualCards,
    PATHS.exclude,
    PATHS.units,
  ].map((file) => ({ file, hash: hashFile(file) }));

  const lexicon = readLexicon(PATHS.lexicon);
  const freqOrder = readFrequencyOrder(PATHS.lemmaFreq);
  const rankOf = new Map(freqOrder.map((f) => [f.lemma_id, f.rank]));
  // freq はビルド時にしか使わない。cards.json にも UI にも出さない（§4.14）
  const freqOf = new Map(freqOrder.map((f) => [f.lemma_id, f.freq]));
  // overrides.tsv は**入力**なので、出力先（--out）ではなく常に本来の場所から読む
  const overrides = readOverrides(PATHS.overrides);
  // 見出しの差し替え（surface-overrides.mjs）。適用するのは**解決のあと**である
  const surfaceOverrideRows = readSurfaceOverridesTsv(PATHS.surfaceOverrides);

  // 教材語彙は TSV から読む。括弧・スラッシュの分離は arabic 側で済んでいる。
  // mdxSources は MDX 本文のハッシュだけを持つ（本文は private 側に残る）。
  // **version の材料はこれで変わらない**（下の versionInput を見ること）
  const { entries, sources: mdxSources, files, itemCount } = readVocabSource(PATHS.vocabSource);
  log(`教材: ${files} ファイル / ${itemCount ?? '?'} 項目 → ${entries.length} 見出し`);

  // ---- 解析 -----------------------------------------------------------------
  const surfaces = [...new Set(entries.map((e) => e.surface))].sort();
  // 複数語は /v1/analyze の対象外（「文や段落は受け取らない」）。投げると
  // key をそのまま lemma_id にした偽の候補が返るので、はじめから送らない
  const single = surfaces.filter((s) => !/\s/.test(s));
  const multiword = surfaces.filter((s) => /\s/.test(s));
  // 差し替える見出しも解析器に通す。**`key` を自前で作らないため**と、
  // 「その見出しが本当にそのレンマの語形か」を確かめるためである（surface-overrides.mjs）。
  // ⚠️ ここに足しても、どのレンマが選ばれるかは変わらない。解決は見出しごとに
  //    独立していて（resolve.mjs）、下のループが回すのは `single` だけである
  const toAnalyze = [
    ...new Set([...single, ...surfaceOverrideRows.map((r) => r.surface_diac).filter(Boolean)]),
  ].sort();
  const { results } = await analyzeSurfaces(toAnalyze, { refresh: REFRESH, log });

  const lemmaOf = new Map();
  const unresolved = [];
  const homographPicks = [];
  const overrideApplied = [];
  const overrideUnused = new Set(overrides.map.keys());

  for (const surface of single) {
    const override = overrides.map.get(surface);
    if (override) {
      overrideUnused.delete(surface);
      if (!lexicon.byId.has(override)) {
        throw new Error(`overrides.tsv の lemma_id が台帳に無い: ${surface} → ${override}`);
      }
      lemmaOf.set(surface, { lemma_id: override });
      overrideApplied.push({ surface, lemma_id: override });
      continue;
    }
    const resolved = resolveLemma(surface, results.get(surface), { lexicon, rankOf });
    if (!resolved) {
      unresolved.push(surface);
      continue;
    }
    lemmaOf.set(surface, resolved);
    if (resolved.homographs.length > 0) {
      homographPicks.push({
        surface,
        lemma_id: resolved.lemma_id,
        rivals: resolved.homographs,
        decidedByLemmaId: resolved.decidedByLemmaId,
      });
    }
  }

  // ---- 見出しの差し替え ------------------------------------------------------
  // ⚠️ **必ず解決（上のループ）のあと、カードを組む前に置く。**
  //    resolve.mjs は台帳の `bare` を比較に使うので、先に差し替えると
  //    **どのレンマが選ばれるかが変わりうる ＝ card_id が動きうる**（CLAUDE.md A-1）。
  //    差し替えたあとは、教材カードも頻度補充も include も同じ台帳の行を見る。
  const surfaceOverridesApplied = applySurfaceOverrides(lexicon, surfaceOverrideRows, results);
  for (const o of surfaceOverridesApplied) {
    log(`見出しの差し替え: ${o.lemma_id} ${o.from} → ${o.to}`);
  }

  // ---- 動詞の見出し ----------------------------------------------------------
  // 台帳の動詞は語末の短母音を持たない（ذَهَب）。完了形3人称男性単数（ذَهَبَ）にする。
  // ⚠️ **差し替えの後に置く。** 人が差し替えたレンマには触らない（citation.mjs）。
  //    足すのは語末の َ だけなので lemma_id / bare / key は変わらず、card_id も動かない
  const verbCitationApplied = applyVerbCitationForms(
    lexicon,
    new Set(surfaceOverridesApplied.map((o) => o.lemma_id)),
  );
  log(`動詞の見出し: ${verbCitationApplied.size} レンマに語末の َ を補った`);

  // ---- カード ---------------------------------------------------------------
  const { cards: vocabCards, seeds, surfaceToCard } = buildVocabCards(entries, lemmaOf, lexicon);

  // 手で足したもの（段階5 §3.7）。**教材カードの直後、頻度補充の前**に置く。
  // 人が名指しで選んだ語なので、頻度で埋めた語より先に出したい。
  // ⚠️ 並びが変わっても card_id は変わらない（card_id は位置に依らない）。
  const includeRows = readIncludeTsv(PATHS.include);
  const manualRows = readManualCardsTsv(PATHS.manualCards);
  const { cards: includeCards, skipped: includeSkipped } = buildIncludeCards(
    includeRows,
    lexicon,
    new Set(vocabCards.keys()),
  );
  const manualCards = buildManualCards(
    manualRows,
    new Set([...vocabCards.keys(), ...includeCards.keys()]),
  );

  // 頻度補充から外すレンマ（exclude.mjs）。教材の語・include.tsv と矛盾していれば止める
  const excludeRows = readExcludeTsv(PATHS.exclude);
  const excluded = checkExclusions(excludeRows, lexicon, {
    vocabCardIds: new Set(vocabCards.keys()),
    includeIds: new Set(includeRows.map((row) => row.lemma_id)),
  });

  // 頻度補充は、手で足した分も「既に取ってある」ものとして避ける
  const taken = new Set([...vocabCards.keys(), ...includeCards.keys(), ...manualCards.keys()]);
  // 外すレンマも「取ってある」ものとして扱う。頻度補充の規則そのものは変えない
  const freqCards = buildFrequencyCards(
    freqOrder,
    lexicon,
    new Set([...taken, ...[...excluded].map((id) => `lex:${id}`)]),
    FREQUENCY,
  );
  // どの行が実際に効いたかは、外さなかった場合と比べて出す（レポート用）
  const exclusions = partitionExclusions(
    excludeRows,
    excluded.size > 0
      ? new Set(buildFrequencyCards(freqOrder, lexicon, taken, FREQUENCY).keys())
      : new Set(),
  );

  // 頻度語の束（units.mjs）。**並べ替えるだけ**で、どの語がカードになるかは変えない。
  // 束に入れられるのは頻度補充の語だけ。教材・include.tsv・外した語と矛盾していれば止める
  const unitRows = readUnitsTsv(PATHS.units);
  const units = checkUnits(unitRows, lexicon, {
    frequencyIds: new Set([...freqCards.values()].map((card) => card.lemma_id)),
    vocabCardIds: new Set(vocabCards.keys()),
    includeIds: new Set(includeRows.map((row) => row.lemma_id)),
    excludedIds: excluded,
  });
  const arrangedFreqCards = arrangeByUnits(freqCards, units);

  log(
    `カード: 教材 ${vocabCards.size} 枚 / 頻度補充 ${freqCards.size} 枚` +
      (includeCards.size ? ` / 手で拾ったレンマ ${includeCards.size} 枚` : '') +
      (manualCards.size ? ` / 手で足したカード ${manualCards.size} 枚` : '') +
      (exclusions.applied.length ? ` / 外したレンマ ${exclusions.applied.length} 件` : '') +
      (units.order.length ? ` / 束 ${units.order.length} 個（${units.unitOf.size} 語）` : ''),
  );
  for (const row of includeSkipped) {
    log(`  include.tsv: ${row.lemma_id} は${row.reason_skipped}ので飛ばした`);
  }

  // ---- 訳語オーバーレイ ------------------------------------------------------
  // 教材の translation を darasa-gloss-ja へ流し込む（初版。§4.2）。
  // 人が書いたものなので source: manual として扱ってよい。
  const glossFile = PATHS.glossLemma;
  const { header, rows } = readGlossTsv(glossFile);
  // reviewed_at は人が読む日付なので現地時間で打つ（YYYY-MM-DD）
  const today = new Date(GENERATED_AT).toLocaleDateString('sv-SE');
  const seedRows = [...seeds.keys()].sort().map((id) => ({
    id,
    ja: seeds.get(id),
    source: 'manual',
    confidence: '1.0',
    reviewed_at: today,
  }));
  const applied = applyGloss(rows, seedRows);
  if (applied.rejected.length > 0) {
    for (const r of applied.rejected) log(`  訳語の書き込みを拒否: ${r.reason}`);
    throw new Error('訳語オーバーレイの検証に失敗した（§4.2）');
  }
  if (!DRY_RUN && !NO_GLOSS) {
    const written = writeGlossTsv(glossFile, header, applied.rows);
    log(
      `訳語: ${glossFile} に ${written} 行` +
        `（追加 ${applied.inserted.length} / 更新 ${applied.updated.length} / 温存 ${applied.kept.length}）`,
    );
  }

  const glossRows = applied.rows;
  const publishable = publishableGlosses(glossRows);

  // 頻度補充は束の順に並べ替えたもの（束に入っていない語は束のあとに頻度順で続く）
  const allCards = [
    ...vocabCards.values(),
    ...includeCards.values(),
    ...manualCards.values(),
    ...arrangedFreqCards.values(),
  ];
  for (const card of allCards) {
    if (card.lemma_id) {
      // 載せるのは manual だけ。mt は「下訳がある語」であって「訳語がある語」ではない
      card.gloss_ja = publishable.get(card.lemma_id) ?? null;
    }
  }

  // ---- 型 -------------------------------------------------------------------
  // 見出しが確定したあと（差し替え・動詞の語末の َ を済ませたあと）に付ける。
  // 型はカードに出る見出しを書き表すものだけを採る（patterns.mjs）。
  // ⚠️ 表示のためだけ。card_id にも version の材料にも触れない
  const patternStats = attachPatterns(allCards, { refresh: REFRESH, log });
  log(
    `型: ${patternStats.counts.ok} 枚に付けた（訳語つき ${patternStats.glossed.withPattern} / ${patternStats.glossed.total}）` +
      ` / 見出しと合わない ${patternStats.counts.mismatch} / 語根の位置の取り違え ${patternStats.counts.misaligned}` +
      ` / 決められない ${patternStats.counts.ambiguous} / 候補なし ${patternStats.counts['no-candidate']}` +
      ` / 名詞・動詞・形容詞でない ${patternStats.counts.pos} / レンマなし ${patternStats.counts.noLemma}`,
  );

  // ---- 版（入力のハッシュ）---------------------------------------------------
  // ⚠️ 版が上がっても card_id は変わらない（§4.13）。
  //    版はカードの追加・訳語の更新を意味するのであって、識別子の変更ではない。
  // ⚠️ 解析器の状態（かつての `kb_version`）を混ぜない。あれは訳語を1行足すだけで
  //    （cards.json と無関係に）変わる。入力のファイルのハッシュだけで版を決める。
  //    HTTP API から morphcli に切り替えても、この材料は1つも変わっていない。
  const versionInput = [
    `generator=${GENERATOR_VERSION}`,
    `calima=${meta.calima_version}`,
    `frequency=${JSON.stringify(FREQUENCY)}`,
    `lexicon=${hashFile(PATHS.lexicon)}`,
    `lemma-freq=${hashFile(PATHS.lemmaFreq)}`,
    `gloss=${sha256([...publishable.keys()].sort().map((k) => `${k}\t${publishable.get(k)}`).join('\n'))}`,
    `overrides=${hashFile(overrides.file)}`,
    // 見出しの差し替えは**カードの見た目を変える**ので、版の材料に入れる。
    // ⚠️ card_id は変わらない。版が上がるのはカードの中身が変わったからである
    ...(surfaceOverrideRows.length > 0
      ? [`surface-overrides=${hashFile(PATHS.surfaceOverrides)}`]
      : []),
    // ⚠️ **中身のある入力だけを版の材料にする。** 空のまま行を足すと、
    //    カードが1枚も変わっていないのに version が動く。
    //    行を足した時点で（そして戻したときも）版は正しく動く
    ...(includeRows.length > 0 ? [`include=${hashFile(PATHS.include)}`] : []),
    ...(manualRows.length > 0 ? [`manual-cards=${hashFile(PATHS.manualCards)}`] : []),
    // 外す指定も同じ扱い。行が無ければ版の材料に入れない（カードが変わらないので）
    ...(excludeRows.length > 0 ? [`exclude=${hashFile(PATHS.exclude)}`] : []),
    // 束も同じ扱い。並び順と `unit` が変わるので、行があれば版の材料に入れる
    ...(unitRows.length > 0 ? [`units=${hashFile(PATHS.units)}`] : []),
    // ⚠️ **この行の形を変えない。** 変えると version が動く。
    //    MDX 本文は private 側に残ったので、arabic が書き出した sha256 を使う。
    //    `sha256(s.source)` と同じ値であり、生成される文字列は1バイトも変わらない
    //    （MIGRATION-REPOS.md M2 の「version 完全一致」）
    ...mdxSources.map((s) => `mdx:${s.vocabPath}=${s.hash}`),
  ].join('\n');
  const version = sha256(versionInput).slice(0, 32);

  // ---- 検査 -----------------------------------------------------------------
  const problems = [];
  const seenIds = new Set();
  for (const card of allCards) {
    if (seenIds.has(card.card_id)) problems.push(`card_id が重複している: ${card.card_id}`);
    seenIds.add(card.card_id);
  }
  const overlap = [...vocabCards.keys()].filter((id) => freqCards.has(id));
  if (overlap.length > 0) problems.push(`教材と頻度補充で重複: ${overlap.join(', ')}`);
  if (overrideUnused.size > 0) {
    problems.push(`overrides.tsv に、教材に無い見出しがある: ${[...overrideUnused].join(', ')}`);
  }
  const leakedExcluded = allCards.filter((card) => card.lemma_id && excluded.has(card.lemma_id));
  if (leakedExcluded.length > 0) {
    problems.push(`exclude.tsv のレンマがカードになっている: ${leakedExcluded.map((c) => c.card_id).join(', ')}`);
  }
  // 束が動かすのは頻度補充だけ。教材・include・manual に unit が付いていたら規則が崩れている
  const strayUnit = allCards.filter((card) => card.unit && card.source !== 'frequency');
  if (strayUnit.length > 0) {
    problems.push(`頻度補充でないカードに束が付いている: ${strayUnit.map((c) => c.card_id).join(', ')}`);
  }
  if (problems.length > 0) {
    for (const p of problems) log(`  ✗ ${p}`);
    throw new Error('カードの検査に失敗した');
  }

  // ---- 出力 -----------------------------------------------------------------
  const payload = serializeCards({
    version,
    cards: allCards,
    // kb_version はここにも入れない（上と同じ理由。cards.json が再現しなくなる）
    sources: { calima: meta.calima_version, generator: GENERATOR_VERSION },
  });
  // 禁止キーが混ざっていないかを、直列化した実物で確かめる（Q1 完了条件）
  for (const card of payload.cards) {
    for (const key of FORBIDDEN_CARD_KEYS) {
      if (key in card) throw new Error(`cards.json に ${key} が入っている: ${card.card_id}`);
    }
  }

  const roots = buildRoots(allCards);
  const rootsPayload = serializeRoots({ version, roots });

  const stats = {
    version,
    generatedAt: GENERATED_AT,
    meta,
    files,
    items: itemCount,
    entries: entries.length,
    surfaces: surfaces.length,
    multiword,
    unresolved,
    vocabCards: vocabCards.size,
    lexVocabCards: [...vocabCards.values()].filter((c) => c.lemma_id).length,
    ownIdCards: [...vocabCards.values()].filter((c) => !c.lemma_id).length,
    freqCards: freqCards.size,
    includeCards: includeCards.size,
    manualCards: manualCards.size,
    excludeApplied: exclusions.applied,
    excludeUnused: exclusions.unused,
    units: summarizeUnits(allCards, units.order),
    // 束の中身（レポートで人が見直すための一覧）。並びは cards.json と同じ
    unitMembers: units.order.map((name) => ({
      name,
      cards: allCards
        .filter((card) => card.unit === name && card.gloss_ja)
        .map((card) => ({ diac: card.surface_diac, gloss: card.gloss_ja, theme: card.theme })),
    })),
    // 訳語があるのに束に入っていない頻度語。**すべての束のあと**に回るので、束に入れること
    unbundledGlossed:
      units.order.length > 0
        ? allCards
            .filter((card) => card.source === 'frequency' && card.gloss_ja && !card.unit)
            .map((card) => ({ lemma_id: card.lemma_id, diac: card.surface_diac, gloss: card.gloss_ja }))
        : [],
    totalCards: allCards.length,
    rootNull: allCards.filter((c) => !c.root_id).length,
    patterns: patternStats,
    bareCollisions: findBareCollisions(allCards),
    diacCollisions: findDiacCollisions(allCards),
    homographPicks,
    overrideApplied,
    surfaceOverridesApplied,
    verbCitation: {
      lemmas: verbCitationApplied.size,
      cards: allCards.filter((c) => c.lemma_id && verbCitationApplied.has(c.lemma_id)).length,
    },
    // 表に書いてあるのにカードが1枚も無いレンマ。**止めない**（頻度の範囲を
    // 狭めれば起こりうる）が、放っておくと古い行が黙って残るのでレポートに出す
    surfaceOverridesUnused: surfaceOverridesApplied.filter(
      (o) => !allCards.some((c) => c.lemma_id === o.lemma_id),
    ),
    fulfillment: fulfillment(
      glossRows,
      new Set(allCards.filter((c) => c.lemma_id).map((c) => c.lemma_id)),
      freqOf,
    ),
    ownGlossed: [...vocabCards.values()].filter((c) => !c.lemma_id && c.gloss_ja).length,
    roots: roots.length,
    frequencyConfig: FREQUENCY,
  };

  if (DRY_RUN) {
    log('--dry-run: 書き込まない');
    process.stdout.write(toJson({ version, stats: { ...stats, meta: undefined } }));
    return;
  }

  // 検証用の中間ファイル。教材の表層形が calima のレンマ識別子に張られているので
  // このリポジトリには置かず、.cache（.gitignore 済み）に置く
  fs.mkdirSync(PATHS.cache, { recursive: true });
  fs.writeFileSync(
    path.join(PATHS.cache, 'surface-to-card.json'),
    toJson(Object.fromEntries([...surfaceToCard.keys()].sort().map((s) => [s, surfaceToCard.get(s)]))),
  );

  // ⚠️ **入力を書き換えていないことを、実物のハッシュで確かめる。**
  //    生成器が書いてよいのは cards.json / roots.json / REPORT.md だけである。
  //    include.tsv / manual-cards.tsv は人がその場で行を足す入力なので、
  //    git の状態では「人が足した分」と区別が付かない。ここで直接見る。
  for (const { file, hash } of inputHashes) {
    if (hashFile(file) !== hash) throw new Error(`生成器が入力を書き換えた: ${file}`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'cards.json'), toJson(payload));
  fs.writeFileSync(path.join(OUT_DIR, 'roots.json'), toJson(rootsPayload));
  fs.writeFileSync(path.join(OUT_DIR, 'REPORT.md'), renderReport(stats, lexicon));
  log(`書き出し: ${OUT_DIR}/cards.json（${allCards.length} 枚, version ${version}）`);
  log(`          ${OUT_DIR}/roots.json（${roots.length} 語根）`);
  log(`          ${OUT_DIR}/REPORT.md`);
}

main().catch((err) => {
  process.stderr.write(`\n${err.message}\n`);
  process.exit(1);
});
