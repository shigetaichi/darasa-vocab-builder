// analyze.mjs
//
// 教材語彙にレンマIDを付ける。`darasa-morph` の **morphcli を直接呼ぶ。**
//
// ⚠️ 以前は HTTP API（`/v1/analyze`）を叩いていた。API サーバが非公開の
//    リポジトリに移ったので、公開されているものだけで cards.json を
//    作り直せなくなった。GPL v2 で配っているデータの「対応するソース」が
//    動かせないのは筋が通らないので、公開されている CLI に切り替えた。
//
//    副産物として、**レート制限もサーバの起動も要らなくなった。**
//    380 語を1プロセスで一度に解析する。
//    （CLAUDE.md の「大量のバッチ解析を API で回さない」にも合う。）
//
// このモジュールは **CLI の応答を素直にキャッシュするだけ**で、どのレンマを採るかは
// 決めない。選択規則は resolve.mjs にある。規則を変えたときに再取得が要らなくなる。

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { PATHS, GO, MAX_WORD_BYTES, ANALYZE_LIMIT, CALIMA_VERSION } from './config.mjs';

/** 中間ファイル。gloss_en を含むので .gitignore 対象 */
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

/**
 * 応答から必要な列だけ残す。選択規則が使うもの＋下訳の材料（gloss_en）。
 *
 * ⚠️ **この形を変えない。** `.cache/analyze.json` の形であり、
 *    HTTP API から乗り換えたときに1バイトも変わっていないことを
 *    突き合わせるための土台でもある。
 */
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
 * morphcli を1回だけ起動して、渡した語をまとめて解析する。
 *
 * `shape` は応答から何を残すか。既定は上の trim（`.cache/analyze.json` の形）。
 * 型（patterns.mjs）は別の列が要るので、自分の shape を渡して別のキャッシュに置く。
 * **analyze.json の形はここでは変えない。**
 */
export function runMorphcli(words, { log = () => {}, shape = trim } = {}) {
  if (words.length === 0) return new Map();

  // 1行1語で標準入力に流す。CLI 側は空行を飛ばす。
  const input = words.join('\n') + '\n';
  const args = [
    'run',
    './cmd/morphcli',
    'analyze',
    '--schema',
    '--db',
    path.relative(PATHS.morphRepo, PATHS.calimaDb),
    '--limit',
    String(ANALYZE_LIMIT),
  ];

  log(`  解析: morphcli に ${words.length} 語（${GO} run。初回は数十秒かかる）`);
  let stdout;
  try {
    stdout = execFileSync(GO, args, {
      cwd: PATHS.morphRepo,
      input,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
  } catch (err) {
    throw new Error(
      `morphcli の実行に失敗した（${PATHS.morphRepo}）: ${err.message}\n` +
        `  Go 1.24 以降と calima の DB が要る:\n` +
        `    cd ${PATHS.morphRepo} && make fetch-db`,
    );
  }

  const out = new Map();
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue;
    let body;
    try {
      body = JSON.parse(line);
    } catch (err) {
      throw new Error(`morphcli の出力が JSON ではない: ${err.message}\n  ${line.slice(0, 200)}`);
    }
    // 並び順ではなく query で引き当てる（取りこぼしを黙って通さない）
    out.set(body.query, shape(body));
  }
  return out;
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

  const missing = [];
  for (const surface of surfaces) {
    if (Buffer.byteLength(surface, 'utf8') > MAX_WORD_BYTES) {
      // ⚠️ これは HTTP API の入力上限（256 バイト）だった。CLI には上限が無いが、
      //    外すと「以前は解析されなかった語が解析される」ことになり、
      //    card_id の付き方が変わりうる。**上限はそのまま残す**（CLAUDE.md A-1）。
      skipped.push({ surface, reason: 'too_long' });
      results.set(surface, { key: null, analyses: [] });
      continue;
    }
    if (!(surface in cache)) missing.push(surface);
  }

  const fetched = runMorphcli(missing, { log });
  for (const surface of missing) {
    const got = fetched.get(surface);
    if (!got) {
      // 投げたのに返ってこない語があれば、黙って0候補にせず止める。
      // 空候補（解析不能）は analyses: [] として**返ってくる**のが正しい。
      throw new Error(`morphcli が応答を返さなかった語がある: ${surface}`);
    }
    cache[surface] = got;
  }

  for (const surface of surfaces) {
    if (!results.has(surface)) results.set(surface, cache[surface]);
  }

  saveCache(cache);
  log(`  解析 ${surfaces.length} 件（morphcli 呼び出し ${missing.length} 件、残りはキャッシュ）`);
  return { results, skipped };
}

/**
 * 解析器が使えるか確かめる。使えなければ用意の仕方ごと出す。
 *
 * 戻り値は以前 `/v1/meta` から取っていたものの代わりである。
 * `calima_version` は cards.json の `sources` と `version` の材料になるので、
 * **文字列を変えないこと**（API が返していた値と同一にしてある）。
 */
export async function requireAnalyzer() {
  if (!fs.existsSync(PATHS.morphRepo)) {
    throw new Error(
      `解析器が無い: ${PATHS.morphRepo}\n` +
        `  git clone https://github.com/shigetaichi/darasa-morph.git ${PATHS.morphRepo}`,
    );
  }
  if (!fs.existsSync(PATHS.calimaDb)) {
    throw new Error(
      `calima の DB が無い: ${PATHS.calimaDb}\n` +
        `  cd ${PATHS.morphRepo} && make fetch-db`,
    );
  }
  return { calima_version: CALIMA_VERSION, analyzer: PATHS.morphRepo };
}
