// vocab-source.mjs
//
// 教材語彙を `darasa-vocab-cards/vocab-source.tsv` から読む。
// `arabic` の `extract.mjs`（MDX を acorn-jsx で構文解析する）の**置き換え**である。
// 教材 MDX は private リポジトリに残るので、こちらは TSV だけを見る。
//
// ┌ arabic（private）────────────┐   ┌ darasa-vocab-cards（GPL v2, public）┐
// │ 教材 MDX                     │   │ vocab-source.tsv                    │
// │   → extract → clean ────────┼──▶│   ← ここを読む                       │
// └─────────────────────────────┘   └─────────────────────────────────────┘
//
// ⚠️ **行を並べ替えない。** `vocab:` の連番は出現順で決まる（cards.mjs の
//    vocabOrdinals）。並べ替えると card_id が動き、全ユーザーの進捗が消える
//    （CLAUDE.md A-1）。ソートするのは書き出す側の責任である。

import fs from 'node:fs';

import { themeOf } from './cards.mjs';

/**
 * `vocab-source.tsv` の書式。**書き出す側（arabic）と読む側（ここ）の契約である。**
 *
 * ```
 * # 自由なコメント（無視される）
 * #items<TAB>358
 * #mdx<TAB>topics/07-colors<TAB><sha256>
 * #mdx<TAB>topics/06-body<TAB><sha256>
 * <surface><TAB><gloss_ja><TAB><vocab_path><TAB><theme><TAB><note>
 * ```
 *
 * `#mdx` と `#items` は**コメントではなくデータである。**
 *
 * - `#mdx` は `cards.json` の `version`（入力のハッシュ）の材料である。
 *   MDX 本文そのものは private 側に残るので、その sha256 だけを持ち歩く。
 *   **行を落とすと version が変わる。** 落ちていたら読み込みごと失敗させる。
 * - `#items` は括弧・スラッシュを分離する**前**の項目数（教材語彙 358 語）。
 *   REPORT.md の数字に使うだけで、`version` には入らない。
 *
 * `#mdx` の並びは MDX のパス昇順（`extract.mjs` の listVocabFiles と同じ順）。
 * この順序も version の材料なので、書き出す側で固定すること。
 */
export const DIRECTIVES = { mdx: '#mdx', items: '#items' };

/** 注記の区切り。cards.mjs が `note` を組むときの区切りと同じでなければならない */
const NOTE_SEPARATOR = ' / ';

const SHA256 = /^[0-9a-f]{64}$/;

/**
 * `vocab-source.tsv` を読む。
 *
 * 戻り値は `extract.mjs` の `extractAll()` ＋ `clean.mjs` の `cleanItem()` を
 * 通した**あと**の形である。TSV には既に分離済みの見出しが入っているので、
 * 生の項目（`items`）は復元できない。下流が使うのは `entries` だけである。
 *
 * @returns {{
 *   entries: {vocabPath: string, surface: string, notes: string[],
 *             translation: string|null, theme: string|null, multiword: boolean}[],
 *   sources: {vocabPath: string, hash: string}[],
 *   files: number,
 *   itemCount: number|null,
 * }}
 */
export function readVocabSource(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(
        `教材語彙が無い: ${file}\n` +
          `  arabic 側で書き出すこと: cd ../arabic && make vocab-source`,
      );
    }
    throw err;
  }

  const entries = [];
  const sources = [];
  const seenPath = new Set();
  let itemCount = null;

  // BOM を落とす。CRLF も受ける（人が触らない生成物だが、事故は安く防ぐ）
  const lines = text.replace(/^﻿/, '').split('\n');

  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.replace(/\r$/, '');
    const at = `${file}:${index + 1}`;
    if (line === '') continue;

    if (line.startsWith('#')) {
      const [directive, ...rest] = line.split('\t');
      if (directive === DIRECTIVES.mdx) {
        const [vocabPath, hash] = rest;
        if (!vocabPath || !hash) throw new Error(`${at}: ${DIRECTIVES.mdx} の形が違う: ${line}`);
        if (!SHA256.test(hash)) {
          throw new Error(`${at}: ${DIRECTIVES.mdx} のハッシュが sha256 ではない: ${hash}`);
        }
        if (seenPath.has(vocabPath)) throw new Error(`${at}: ${DIRECTIVES.mdx} が重複: ${vocabPath}`);
        seenPath.add(vocabPath);
        sources.push({ vocabPath, hash });
      } else if (directive === DIRECTIVES.items) {
        const n = Number(rest[0]);
        if (!Number.isInteger(n) || n < 0) {
          throw new Error(`${at}: ${DIRECTIVES.items} が整数ではない: ${line}`);
        }
        itemCount = n;
      }
      // それ以外の # 行は人が読むためのコメント
      continue;
    }

    const cols = line.split('\t');
    if (cols.length < 3 || cols.length > 5) {
      throw new Error(`${at}: 列が ${cols.length} 個ある（3〜5 のはず）: ${line}`);
    }
    const [surface, gloss = '', vocabPath, theme = '', note = ''] = cols;
    if (surface === '') throw new Error(`${at}: 見出しが空`);
    if (!vocabPath) throw new Error(`${at}: vocab_path が空: ${line}`);

    // theme は vocab_path から導ける。書いてあるなら食い違いを検査する。
    // 食い違うのは書き出す側と読む側の規則がずれた証拠なので、黙って直さない
    const derived = themeOf(vocabPath);
    if (theme !== '' && theme !== derived) {
      throw new Error(`${at}: theme が vocab_path と食い違う: ${theme} ≠ ${derived}`);
    }

    entries.push({
      vocabPath,
      surface,
      notes: note === '' ? [] : note.split(NOTE_SEPARATOR),
      translation: gloss === '' ? null : gloss,
      theme: derived,
      /** 複数語（空白を含む）は /v1/analyze の対象外。API は語を1つしか受け取らない */
      multiword: /\s/.test(surface),
    });
  }

  // ---- version を守るための検査 ---------------------------------------------
  // ここを緩めると「入力が変わっていないのに version が変わる」事故が通ってしまう。
  if (sources.length === 0) {
    throw new Error(
      `${file}: ${DIRECTIVES.mdx} 行が1つも無い。\n` +
        `  これは cards.json の version の材料である。無いまま生成すると version が変わる`,
    );
  }
  const missing = [...new Set(entries.map((e) => e.vocabPath))].filter((p) => !seenPath.has(p));
  if (missing.length > 0) {
    throw new Error(`${file}: ${DIRECTIVES.mdx} 行の無い vocab_path がある: ${missing.join(', ')}`);
  }

  return { entries, sources, files: sources.length, itemCount };
}
