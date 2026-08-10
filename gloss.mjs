// scripts/build-vocab/gloss.mjs
//
// 訳語オーバーレイ `darasa-gloss-ja/ja/lemma.tsv` の読み書き（PHASE4-PLAN.md §4.2）。
//
//   id \t ja \t source \t confidence \t reviewed_at
//
// ⚠️ **cards.json に載せるのは `source: manual` だけである。**
//    `mt` は「下訳が用意できている語」であって「訳語がある語」ではない。
//    間隔反復は誤った訳語を定着させる装置でもあり、学習者は初見なので誤りに気づけない。
//
// ⚠️ **`mt` の再生成が `manual` の行を上書きしてはいけない。**
//    人が確認した訳が機械の訳に戻る事故を、書き込み側で止める。

import fs from 'node:fs';
import path from 'node:path';

export const SOURCES = ['manual', 'dict', 'mt'];

/** 訳語として cards.json に載せてよい source（§4.2） */
export const PUBLISHABLE_SOURCES = ['manual'];

/**
 * lemma.tsv を読む。コメント行（# 始まり）はそのまま保つ。
 * @returns {{header: string[], rows: Map<string, object>}}
 */
export function readGlossTsv(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { header: [], rows: new Map() };
    throw err;
  }

  const header = [];
  const rows = new Map();
  for (const line of text.split('\n')) {
    if (line === '') continue;
    if (line.startsWith('#')) {
      header.push(line);
      continue;
    }
    const [id, ja, source, confidence, reviewedAt] = line.split('\t');
    if (!id) continue;
    rows.set(id, {
      id,
      ja: ja ?? '',
      source: source ?? '',
      confidence: confidence ?? '',
      reviewed_at: reviewedAt ?? '',
    });
  }
  return { header, rows };
}

/**
 * 1行を既存の表へ書き込んでよいか判定する。
 *
 * §4.2「再生成で人の修正を消さない」のバリデータ。
 *
 * @returns {{ok: true, action: 'insert'|'update'|'keep'} | {ok: false, reason: string}}
 */
export function checkWrite(existing, incoming) {
  if (!SOURCES.includes(incoming.source)) {
    return { ok: false, reason: `source が不正: ${JSON.stringify(incoming.source)}` };
  }
  if (!incoming.ja) {
    return { ok: false, reason: '訳語が空である' };
  }
  if (!existing) return { ok: true, action: 'insert' };

  // 確認済みの訳を、未確認の下訳で潰さない
  if (existing.source === 'manual' && incoming.source === 'mt') {
    return {
      ok: false,
      reason: `manual の行に mt を書こうとした（${existing.id}）。` +
        `下訳の再生成が人の確認を消す事故である`,
    };
  }
  // reviewed_at が落ちる置き換えを止める
  if (existing.reviewed_at && !incoming.reviewed_at) {
    return {
      ok: false,
      reason: `reviewed_at のある行を reviewed_at なしで置き換えようとした（${existing.id}）`,
    };
  }
  // 中身が同じなら触らない（再実行しても差分を出さない）
  if (
    existing.ja === incoming.ja &&
    existing.source === incoming.source &&
    existing.confidence === incoming.confidence &&
    existing.reviewed_at === incoming.reviewed_at
  ) {
    return { ok: true, action: 'keep' };
  }
  return { ok: true, action: 'update' };
}

/**
 * 表へ複数行を反映する。既存の manual 行は**既定で温存する**（人が直した可能性がある）。
 *
 * @param {Map<string, object>} rows       既存の表（破壊しない）
 * @param {object[]} incoming              書き込みたい行
 * @param {{overwriteManual?: boolean}} [options]
 * @returns {{rows: Map, inserted: string[], updated: string[], kept: string[], rejected: object[]}}
 */
export function applyGloss(rows, incoming, options = {}) {
  const { overwriteManual = false } = options;
  const next = new Map(rows);
  const inserted = [];
  const updated = [];
  const kept = [];
  const rejected = [];

  for (const row of incoming) {
    const existing = next.get(row.id);
    const verdict = checkWrite(existing, row);
    if (!verdict.ok) {
      rejected.push({ id: row.id, reason: verdict.reason });
      continue;
    }
    if (verdict.action === 'keep') {
      kept.push(row.id);
      continue;
    }
    if (verdict.action === 'update' && existing?.source === 'manual' && !overwriteManual) {
      // 人が書いた行は、教材からの流し込みでも黙って変えない
      kept.push(row.id);
      continue;
    }
    next.set(row.id, row);
    (verdict.action === 'insert' ? inserted : updated).push(row.id);
  }

  return { rows: next, inserted, updated, kept, rejected };
}

/**
 * UTF-8 のバイト順で比較する（`LC_ALL=C sort` と同じ）。
 * darasa-morph の検証器が id 昇順を強制する。
 */
export function byteCompare(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

/** lemma.tsv を書き出す。**必ず id 昇順**。map の反復順に依存しない（CLAUDE.md A-1） */
export function writeGlossTsv(file, header, rows) {
  const ids = [...rows.keys()].sort(byteCompare);
  const lines = [...header];
  for (const id of ids) {
    const r = rows.get(id);
    lines.push([r.id, r.ja, r.source, r.confidence, r.reviewed_at].join('\t'));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return ids.length;
}

/** cards.json に載せる訳語だけを取り出す（manual のみ。§4.2） */
export function publishableGlosses(rows) {
  const out = new Map();
  for (const [id, row] of rows) {
    if (PUBLISHABLE_SOURCES.includes(row.source) && row.ja) out.set(id, row.ja);
  }
  return out;
}

/**
 * 充足率を素と頻度加重の両方で出す。source 別に分ける（§4.2）。
 *
 * 「素の充足率が 10% でも、頻出語から埋めれば体感カバレッジは先に上がる」ので、
 * 片方だけでは優先順位を判断できない。
 *
 * ⚠️ 重みは `lemma-freq.tsv` の生の頻度である。**ビルド時にしか使わない。**
 *    この数値は cards.json にも UI にも出さない（PHASE4-PLAN.md §4.14）。
 *
 * @param {Map<string, number>} freqOf  lemma_id → freq（ビルド時限定）
 */
export function fulfillment(rows, lemmaIds, freqOf) {
  const counts = { manual: 0, dict: 0, mt: 0 };
  const weighted = { manual: 0, dict: 0, mt: 0 };

  const weightOf = (id) => freqOf.get(id) ?? 0;

  let totalWeight = 0;
  for (const id of lemmaIds) totalWeight += weightOf(id);

  for (const id of lemmaIds) {
    const row = rows.get(id);
    if (!row || !row.ja || !(row.source in counts)) continue;
    counts[row.source] += 1;
    weighted[row.source] += weightOf(id);
  }

  const total = lemmaIds.size ?? lemmaIds.length;
  const out = {};
  for (const source of SOURCES) {
    out[source] = {
      count: counts[source],
      plain: total ? counts[source] / total : 0,
      weighted: totalWeight ? weighted[source] / totalWeight : 0,
    };
  }
  out.total = total;
  return out;
}
