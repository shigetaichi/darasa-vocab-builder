// scripts/build-vocab/config.mjs
//
// 段階4 Q1 — カードデータ生成器の設定。
//
// ⚠️ 台帳（lexicon.tsv / lemma-freq.tsv）は `darasa-morph` に置いたまま隣から読む。
//    このリポジトリにコピーもコミットもしない（VOCAB-DATA.md §0 / §1.1）。

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** arabic リポジトリのルート */
export const REPO_ROOT = path.resolve(here, '../..');

/** 隣のリポジトリ群（~/projects/ 直下に並んでいる前提。VOCAB-DATA.md §0） */
const SIBLINGS = path.resolve(REPO_ROOT, '..');

export const PATHS = {
  /** 教材語彙の入力。ここ以外の MDX は見ない（PHASE4-PLAN.md §1.4） */
  vocabDocs: path.join(REPO_ROOT, 'docs/vocabulary'),

  /** 語彙の正本。lemma_id → diac / bare / key / root_id / pos */
  lexicon: path.join(SIBLINGS, 'darasa-morph/lexicon.tsv'),
  /** 頻度台帳。lemma_id と rank だけを使う（VOCAB-DATA.md §2） */
  lemmaFreq: path.join(SIBLINGS, 'darasa-morph/lemma-freq.tsv'),
  /** key が衝突するレンマ。無母音の衝突検出に使う */
  collisions: path.join(SIBLINGS, 'darasa-morph/lexicon-collisions.tsv'),

  /** 訳語（GPL v2）。lemma_id で左外部結合する（PHASE4-PLAN.md §4.2） */
  glossLemma: path.join(SIBLINGS, 'darasa-gloss-ja/ja/lemma.tsv'),

  /** 生成物の置き場（GPL v2 の別リポジトリ。PHASE4-PLAN.md §4.13） */
  cardsRepo: path.join(SIBLINGS, 'darasa-vocab-cards'),

  /** 中間ファイル。gloss_en を含むので .gitignore 対象（Q1 完了条件） */
  cache: path.join(here, '.cache'),
};

/** 解析 API。ローカルで `make serve` して使う。本番 URL を直書きしない（CLAUDE.md B-5） */
export const MORPH_API_BASE = process.env.MORPH_API_BASE ?? 'http://localhost:8080';

/** /v1/analyze の入力上限は 256 バイト。送る前に弾く（CLAUDE.md「API の要点」） */
export const MAX_WORD_BYTES = 256;

/**
 * 頻度補充の規模。
 *
 * ⚠️ **これは人間が決める数字である**（SETUP-PHASE4.md §4）。
 *    訳語作成の総量を決めるので、生成器が勝手に変えてはいけない。
 *    Q0 の決定を写したものであり、変えるときは決定のほうを先に変えること。
 */
export const FREQUENCY = {
  /**
   * 頻度上位から何レンマ見るか（品詞で絞る前の走査範囲）。
   * 環境変数で上書きできるのは**検証のためだけ**である
   * （「版を上げても card_id が変わらない」の確認。verify.mjs）。
   */
  scanTop: Number(process.env.VOCAB_SCAN_TOP ?? 5000),
  /** カードにする品詞。noun_prop（固有名詞 4,312 件）は学習価値が低いので外す */
  pos: ['noun', 'verb', 'adj'],
  /** 品詞で絞ったあとに残す上限。null なら scanTop の範囲すべて */
  limit: null,
};

/**
 * 生成器の版。
 * 出力の作り方を変えたら上げる。`version`（入力ハッシュ）に混ぜてある。
 *
 * ⚠️ ここを上げても `card_id` は変わってはいけない（PHASE4-PLAN.md §4.13）。
 */
export const GENERATOR_VERSION = '1';
