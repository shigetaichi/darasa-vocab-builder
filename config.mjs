// config.mjs
//
// カードデータ生成器の設定。
//
// ⚠️ 入力は**どれもこのリポジトリの外**にある。台帳も訳語も教材語彙も、
//    コピーもコミットもしない（VOCAB-DATA.md §0 / §1.1）。
//    `~/projects/` の下に兄弟として並べる前提である（README.md）。

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** darasa-vocab-builder のルート（このファイルの置き場と同じ） */
export const REPO_ROOT = here;

/** 隣のリポジトリ群 */
const SIBLINGS = path.resolve(REPO_ROOT, '..');

export const PATHS = {
  /**
   * 教材語彙。`arabic` が書き出して `darasa-vocab-cards` にコミットする。
   * MDX（private）は読まない。書式は vocab-source.mjs の DIRECTIVES を見ること
   */
  vocabSource: path.join(SIBLINGS, 'darasa-vocab-cards/vocab-source.tsv'),
  /** 人が決めた同音語の割り当て。**入力**なので出力先ではなくここから読む */
  overrides: path.join(SIBLINGS, 'darasa-vocab-cards/overrides.tsv'),
  /**
   * 見出しの差し替え。**入力**（surface-overrides.mjs）。
   * calima が別語を同じ lex キーに入れている行を、**表示の側だけ**人が直す
   */
  surfaceOverrides: path.join(SIBLINGS, 'darasa-vocab-cards/surface-overrides.tsv'),
  /** 頻度の範囲外から手で拾うレンマ。**入力**（段階5 §3.7） */
  include: path.join(SIBLINGS, 'darasa-vocab-cards/include.tsv'),
  /** calima に無い語。card_id は manual: で始まる。**入力**（段階5 §3.7） */
  manualCards: path.join(SIBLINGS, 'darasa-vocab-cards/manual-cards.tsv'),
  /**
   * 頻度補充から外すレンマ。**入力**（exclude.mjs）。
   * 頻度を別の語に吸われて入った珍しい語や、見出しが同じになる組の片方を外す
   */
  exclude: path.join(SIBLINGS, 'darasa-vocab-cards/exclude.tsv'),
  /**
   * 頻度語の束。**入力**（units.mjs）。
   * 頻度補充の語を話題ごとの束に並べ替える。束の名前は cards.json の `unit` に入る
   */
  units: path.join(SIBLINGS, 'darasa-vocab-cards/units.tsv'),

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

  /** 解析器。morphcli を直接呼ぶ（HTTP API は使わない。analyze.mjs 参照） */
  morphRepo: path.join(SIBLINGS, 'darasa-morph'),
  /** calima の DB。GPL v2 なのでどのリポジトリにも入っていない（各自 make fetch-db） */
  calimaDb: path.join(SIBLINGS, 'darasa-morph/data/calima-msa-r13/morphology.db'),

  /** 中間ファイル。gloss_en を含むので .gitignore 対象 */
  cache: path.join(here, '.cache'),
};

/** Go の実行コマンド。morphcli を `go run` で呼ぶ */
export const GO = process.env.GO ?? 'go';

/**
 * 1語あたりの候補数の上限。
 *
 * ⚠️ **100 から変えない。** 以前 HTTP API を叩いていたときの上限（MaxLimit）と
 *    同じ値である。変えると候補集合が変わり、`card_id` の付き方が動きうる。
 *    教材語彙での実測は最大 48 候補なので、現状この上限には当たらない。
 */
export const ANALYZE_LIMIT = 100;

/**
 * 入力の長さの上限（バイト）。
 *
 * ⚠️ これは HTTP API の制限だった。CLI には無いが、**外さない。**
 *    外すと「以前は解析されなかった語が解析される」ことになり、
 *    `card_id` の付き方が変わりうる（CLAUDE.md A-1）。
 */
export const MAX_WORD_BYTES = 256;

/**
 * calima のバージョン。`cards.json` の `sources.calima` と `version` の材料になる。
 *
 * ⚠️ **この文字列を変えない。** HTTP API の `/v1/meta` が返していた値と同一である
 *    （あちらもハードコードされた定数だった）。変えると version が動く。
 */
export const CALIMA_VERSION = 'calima-msa-r13';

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
 * ⚠️ **リポジトリを分けたことでは上げない。** 生成の入力も規則も変わっておらず、
 *    上げると `cards.json` の version が動いて移行の検査（MIGRATION-REPOS.md M2）が
 *    骨抜きになる。
 *
 * 版の履歴:
 *   1 — 初版
 *   2 — 動詞の見出しを完了形3人称男性単数にする（語末に َ を補う。citation.mjs）
 *   3 — 頻度語の束（`unit` を足し、頻度補充を束の順に並べる。units.mjs）と、
 *       場面のページの語の `theme` を null にする（capThemeOf）。
 *       どちらも card_id には触れない（並びと theme は card_id の材料ではない）
 *   4 — 見出しの型（`pattern`）を足す（patterns.mjs）。見出しを書き表している型だけを採り、
 *       決められなければ null。card_id には触れない
 */
export const GENERATOR_VERSION = '4';
