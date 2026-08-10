// analyze.mjs
//
// 教材語彙を /v1/analyze に通してレンマIDを付ける（PHASE4-PLAN.md §4.1）。
//
// ⚠️ **大量のバッチ解析を API で回さない**（CLAUDE.md「API の要点」）。
//    ここで投げるのは教材語彙の 380 語だけである。頻度側は台帳から取る。
// ⚠️ 入力上限 256 バイト。送る前にクライアント側で弾く。
// ⚠️ レート制限 600/分/IP。直列＋間隔を空けて投げる。
//
// このモジュールは **API の応答を素直にキャッシュするだけ**で、どのレンマを採るかは
// 決めない。選択規則は resolve.mjs にある。規則を変えたときに再取得が要らなくなる。

import fs from 'node:fs';
import path from 'node:path';
import { MORPH_API_BASE, MAX_WORD_BYTES, PATHS } from './config.mjs';

/** 直列に投げる間隔（ms）。600/分 = 100ms/件 が上限なので余裕を取る */
const INTERVAL_MS = 120;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 中間ファイル。gloss_en を含むので .gitignore 対象（Q1 完了条件） */
function cacheFile() {
  return path.join(PATHS.cache, 'analyze.json');
}

function loadCache() {
  try {
    return JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
  } catch {
    return {};
  }
}

function saveCache(cache) {
  fs.mkdirSync(PATHS.cache, { recursive: true });
  // キーを必ずソートして書く。map をそのまま流し込むと差分が暴れる（CLAUDE.md A-1）
  const sorted = {};
  for (const key of Object.keys(cache).sort()) sorted[key] = cache[key];
  fs.writeFileSync(cacheFile(), JSON.stringify(sorted, null, 2) + '\n');
}

/** 応答から必要な列だけ残す。選択規則が使うもの＋下訳の材料（gloss_en） */
function trim(body) {
  return {
    key: body.key,
    analyses: (body.analyses ?? []).map((a) => ({
      diac: a.diac,
      lemma_id: a.lemma_id,
      pos: a.pos,
      logprob: typeof a.logprob === 'number' ? a.logprob : null,
      proclitics: a.proclitics?.length ?? 0,
      enclitics: a.enclitics?.length ?? 0,
      gloss_en: a.gloss_en ?? null,
    })),
  };
}

/**
 * 語のリストを解析する。結果は `surface → {key, analyses[]}`。
 *
 * @param {string[]} surfaces  重複を除いた表層形。**呼び出し側でソートしておくこと**
 */
export async function analyzeSurfaces(surfaces, options = {}) {
  const { refresh = false, log = () => {} } = options;
  const cache = refresh ? {} : loadCache();
  const results = new Map();
  const skipped = [];

  let fetched = 0;
  for (const surface of surfaces) {
    if (Buffer.byteLength(surface, 'utf8') > MAX_WORD_BYTES) {
      // 送る前に弾く。API は 400 word_too_long を返す
      skipped.push({ surface, reason: 'too_long' });
      results.set(surface, { key: null, analyses: [] });
      continue;
    }

    if (!(surface in cache)) {
      const url = `${MORPH_API_BASE}/v1/analyze?word=${encodeURIComponent(surface)}&limit=100`;
      const res = await fetch(url);
      if (res.status === 429) {
        throw new Error('レート制限に当たった（600/分/IP）。間隔を広げて再実行すること');
      }
      if (!res.ok) throw new Error(`/v1/analyze が ${res.status} を返した: ${surface}`);
      // 解析不能な語は 200 + 空候補で返る。404 ではない（darasa-morph/docs/api.md）
      cache[surface] = trim(await res.json());
      fetched += 1;
      if (fetched % 50 === 0) log(`  解析 ${fetched} 件`);
      await sleep(INTERVAL_MS);
    }
    results.set(surface, cache[surface]);
  }

  saveCache(cache);
  log(`  解析 ${surfaces.length} 件（API 呼び出し ${fetched} 件、残りはキャッシュ）`);
  return { results, skipped };
}

/** API が生きているか確かめる。落ちていたら立て方ごと出す */
export async function requireApi() {
  try {
    const res = await fetch(`${MORPH_API_BASE}/v1/meta`);
    if (!res.ok) throw new Error(`status ${res.status}`);
    return await res.json();
  } catch (err) {
    throw new Error(
      `解析 API に繋がらない（${MORPH_API_BASE}）: ${err.message}\n` +
        `  1. calima を取得: cd ../darasa-morph && make fetch-db\n` +
        `  2. API サーバを立てる: cd ../darasa-morph-api && make serve\n` +
        `\n` +
        `  ⚠️ API サーバは darasa-morph-api にある（darasa-morph からは外した）。\n` +
        `     あちらが非公開の間、このリポジトリだけでは cards.json を作れない。`,
    );
  }
}
