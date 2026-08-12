// manual.mjs
//
// 手で足す2つの入力を読む（段階5 §3.7）。どちらも `darasa-vocab-cards` にある。
//
//   include.tsv       頻度の範囲外から手で拾うレンマ（lemma_id \t 理由）
//   manual-cards.tsv  calima に無い語（card_id \t surface_diac \t gloss_ja \t pos \t note）
//
// ⚠️ **どちらも card_id を増やす操作である。既存の card_id は動かさない。**
//    card_id は学習履歴の永続的な結合キーであり、変わると全ユーザーの進捗が消える。
//
// ⚠️ **`vocab:` と `manual:` を混ぜない。** `vocab:` は教材の MDX が正なので
//    教材から語が消えれば消えるが、`manual:` は手で消したときだけ消える。
//    混ぜると、教材を編集したときに手で足したカードが黙って消える。

import fs from 'node:fs';

import { stripDiacritics } from './diacritics.mjs';

/** 手で足したカードの接頭辞。**`vocab:` と分ける**（§3.7） */
export const MANUAL_PREFIX = 'manual:';

function readRows(file, columns) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const rows = [];
  text.split('\n').forEach((line, at) => {
    if (line === '' || line.startsWith('#')) return;
    const cells = line.split('\t');
    const row = { _line: at + 1 };
    columns.forEach((name, i) => {
      row[name] = (cells[i] ?? '').trim();
    });
    rows.push(row);
  });
  return rows;
}

/**
 * `include.tsv` — 頻度の範囲外から手で拾うレンマ。
 *
 * ⚠️ 綴りは**台帳の原形**で書いてあること。NFC で正規化された id は
 *    台帳と突き合わず、ここで止まる（shadda と母音記号の並びが入れ替わる）。
 */
export function readIncludeTsv(file) {
  return readRows(file, ['lemma_id', 'reason']).filter((row) => row.lemma_id);
}

/** `manual-cards.tsv` — calima に無い語 */
export function readManualCardsTsv(file) {
  return readRows(file, ['card_id', 'surface_diac', 'gloss_ja', 'pos', 'note']).filter(
    (row) => row.card_id,
  );
}

/**
 * `include.tsv` のレンマをカードにする。
 *
 * 出来上がりは頻度補充のカードと同じ形である（台帳から引くので当然そうなる）。
 * 違うのは**選んだのが人である**ことだけで、`source` でそれが分かるようにしておく。
 *
 * @param {object[]} rows      readIncludeTsv の戻り値
 * @param {{byId: Map}} lexicon
 * @param {Set<string>} taken  既にカードになっている card_id
 * @returns {{cards: Map, skipped: object[]}}  skipped: 既にカードがあったもの
 */
export function buildIncludeCards(rows, lexicon, taken) {
  const cards = new Map();
  const skipped = [];

  for (const row of rows) {
    const cardId = `lex:${row.lemma_id}`;
    if (taken.has(cardId) || cards.has(cardId)) {
      // 既に教材か頻度補充で入っている。**重ねない**（重複カードは Q1 完了条件違反）
      skipped.push({ ...row, reason_skipped: '既にカードがある' });
      continue;
    }
    const lex = lexicon.byId.get(row.lemma_id);
    if (!lex) {
      throw new Error(
        `include.tsv の lemma_id が台帳に無い（${row._line} 行目）: ${row.lemma_id}\n` +
          '  綴りは台帳の原形で書くこと。NFC で正規化すると突き合わない',
      );
    }
    cards.set(cardId, {
      card_id: cardId,
      lemma_id: row.lemma_id,
      surface_diac: lex.diac,
      surface_bare: lex.bare,
      key: lex.key,
      gloss_ja: null,
      note: null,
      pos: lex.pos,
      root_id: lex.root_id,
      // ⚠️ 頻度補充と区別する。頻度の範囲を変えても消えない語だからである
      source: 'include',
      vocab_path: null,
      theme: null,
    });
  }
  return { cards, skipped };
}

/**
 * `manual-cards.tsv` の語をカードにする。レンマが無いので語根から引けない。
 *
 * @param {object[]} rows
 * @param {Set<string>} taken  既にカードになっている card_id
 */
export function buildManualCards(rows, taken) {
  const cards = new Map();

  for (const row of rows) {
    if (!row.card_id.startsWith(MANUAL_PREFIX)) {
      throw new Error(
        `manual-cards.tsv の card_id が ${MANUAL_PREFIX} で始まっていない（${row._line} 行目）: ${row.card_id}\n` +
          '  vocab: と混ぜると、教材を編集したときに手で足したカードが黙って消える',
      );
    }
    if (row.card_id === MANUAL_PREFIX) {
      throw new Error(`manual-cards.tsv の card_id が接頭辞だけである（${row._line} 行目）`);
    }
    if (taken.has(row.card_id) || cards.has(row.card_id)) {
      throw new Error(`manual-cards.tsv の card_id が重複している（${row._line} 行目）: ${row.card_id}`);
    }
    if (!row.surface_diac) {
      throw new Error(`manual-cards.tsv に見出しが無い（${row._line} 行目）: ${row.card_id}`);
    }
    if (!row.gloss_ja) {
      // 訳語の無いカードは出題できない。**下訳を置く場所でもない**（§3.7）
      throw new Error(`manual-cards.tsv に訳語が無い（${row._line} 行目）: ${row.card_id}`);
    }

    cards.set(row.card_id, {
      card_id: row.card_id,
      // レンマが無い。訳語オーバーレイ（lemma.tsv）には置けないので、訳をカードが直接持つ
      lemma_id: null,
      surface_diac: row.surface_diac,
      // 母音を落とすだけ。字の異形は触らない（diacritics.mjs）
      surface_bare: stripDiacritics(row.surface_diac),
      // 解析器を通っていないので正規化キーは無い。衝突検出の対象外になる
      key: null,
      gloss_ja: row.gloss_ja,
      note: row.note || null,
      pos: row.pos || null,
      root_id: null,
      source: 'manual',
      vocab_path: null,
      theme: null,
    });
  }
  return cards;
}
