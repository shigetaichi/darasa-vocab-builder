# darasa-vocab-builder — 語彙カードの生成器

[darasa.jp](https://darasa.jp) の語彙学習カード（`cards.json` / `roots.json`）を作る生成器。

**これは [`darasa-vocab-cards`](https://github.com/shigetaichi/darasa-vocab-cards)（GPL v2）の
「対応するソース」である。** あちらのカードデータは、このリポジトリのコードと
下に挙げた入力から再現できる。

## 生成器は MIT、生成物は GPL v2

| | ライセンス | 置き場 |
|---|---|---|
| **この生成器** | **MIT** | このリポジトリ |
| **生成物**（`cards.json` / `roots.json` / `REPORT.md`） | **GPL v2** | `darasa-vocab-cards` |

生成物が GPL v2 になるのは、形態素データベース **calima-msa-r13（GPL v2 *only*。
「or later」が無い）**から導出した見出し語・語根・型を含むためである。
MIT の生成器を通しても由来は消えない。

だから両者を**同じリポジトリに置かない。**
このリポジトリに calima 由来のデータは1バイトも入っていない
（`.gitignore` と `verify.mjs` が機械的に見張っている）。

---

## 入力

`~/projects/` のように**同じ親ディレクトリの下に兄弟として並べる**前提である。
パスは `config.mjs` の `PATHS` にある。

```
~/projects/
├── darasa-vocab-builder/   ← このリポジトリ
├── darasa-vocab-cards/     ← 出力先。vocab-source.tsv / overrides.tsv の置き場でもある
├── darasa-morph/           ← 台帳（lexicon.tsv / lemma-freq.tsv）
└── darasa-gloss-ja/        ← 訳語（ja/lemma.tsv）
```

| 入力 | どこから | 何が入っているか |
|---|---|---|
| `../darasa-vocab-cards/vocab-source.tsv` | darasa-vocab-cards | 教材語彙の見出しと訳。**生成物**（教材 MDX は非公開） |
| `../darasa-vocab-cards/overrides.tsv` | darasa-vocab-cards | 人が決めた同音語の割り当て |
| `../darasa-vocab-cards/surface-overrides.tsv` | darasa-vocab-cards | 人が直した見出し（→ [下記](#見出しの差し替え)） |
| `../darasa-morph/lexicon.tsv` | `make handoff` | レンマの正本（`diac` / `bare` / `key` / `root_id` / `pos`） |
| `../darasa-morph/lemma-freq.tsv` | `make handoff` | 頻度順。**ビルド時にしか使わない**（§4.14） |
| `../darasa-gloss-ja/ja/lemma.tsv` | darasa-gloss-ja | 日本語訳。`manual` だけがカードに載る |

揃っているかは `make inputs` で見られる。

### 入手と生成

> **サーバは要らない。** レンマ ID の付与は `darasa-morph` の `morphcli` を
> 直接呼んで行う（`go run`）。HTTP API を立てる必要はなく、レート制限も無い。
> 必要なのは **Go 1.24 以降**と、`darasa-morph` に置いた calima の DB だけである。

```sh
git clone https://github.com/shigetaichi/darasa-morph.git       ../darasa-morph
git clone https://github.com/shigetaichi/darasa-gloss-ja.git    ../darasa-gloss-ja
git clone https://github.com/shigetaichi/darasa-vocab-cards.git ../darasa-vocab-cards

# 台帳を作る（calima の取得を含む。GPL v2 の DB は配布されていない）
cd ../darasa-morph && make fetch-db && make fetch-freq && make handoff

cd ../darasa-vocab-builder
npm ci
make build      # → ../darasa-vocab-cards/cards.json
make verify     # 生成物を検査する
```

`vocab-source.tsv` は `darasa-vocab-cards` に**コミット済み**なので、
公開リポジトリだけで再現できる。教材 MDX（private）も API サーバも要らない。

---

## 触る前に知っておくこと

### `card_id` を動かさない ← 唯一の取り返しのつかない失敗

`card_id` は利用者のレビューログの永続的な結合キーである。生成し直しても
変わってはいけない。変わると**全ユーザーの学習履歴が消える。**

```
lemma_id が付いた → lex:مَكْتَبَة_1
付かなかった      → vocab:topics/07:03
```

`vocab:` の連番は **教材 MDX の出現順**で決まる。台帳を更新して `lemma_id` の
付き方が変わっても番号が動かないようにするためである。裏を返すと、

- **`vocab-source.tsv` の行を並べ替えてはいけない**（`vocab-source.mjs` は並べ替えない）
- 教材に語を挿入すると以降の番号がずれる（だから MDX は書き換えない）

検査は `verify.mjs` の次の2つ。

- 2回生成してバイト単位で一致する
- 頻度補充の範囲を広げて版を上げても、既存の `card_id` と見出しが1つも動かない

### `version` の材料を変えない

`cards.json` の `version` は入力のハッシュである。材料は `build.mjs` の
`versionInput` にある。教材 MDX 本文の sha256 も混ぜてあり、
その値は `vocab-source.tsv` の **`#mdx` 行**から受け取る。

**`#mdx` 行を落とすと `version` が変わる。** だから
`vocab-source.mjs` は `#mdx` の無いファイルを読み込みごと失敗させる。

### 出してはいけないもの

| | 理由 |
|---|---|
| `freq` / `freq_rank` / `rank` | calima は GPL v2 only、CAMeL 頻度は CC BY-SA 4.0。同一ファイルに入れると単一ライセンスで配布できない（§4.14） |
| `gloss_en` | 訳語は `darasa-gloss-ja` が正本。下訳の材料でしかない（§4.2） |
| `source: mt` の訳語 | 間隔反復は誤った訳語も定着させる。人が確認した `manual` だけ載せる（§4.2） |
| 生成時刻 | 入れると「2回生成してバイト一致」が骨抜きになる |

`serialize.mjs` の `FORBIDDEN_CARD_KEYS` と `verify.mjs` が機械的に見張っている。

### 正規化を自前で書かない

- 無母音形・衝突キーは**台帳の `bare` / `key` をそのまま使う**
- タンウィーンを剥がさない。解析器が `SearchKey` / `LookupKey` で吸収する
- 母音記号の除去（`diacritics.mjs`）だけは例外で、サイト側の表示と同じ文字クラスを使う。
  台帳の `bare` 列と突き合わせて `test/diacritics.test.mjs` が見張っている

---

## ファイル

| | |
|---|---|
| `config.mjs` | パスと頻度補充の規模。**規模は人が決める数字** |
| `vocab-source.mjs` | `vocab-source.tsv` を読む。書式の契約はここに書いてある |
| `diacritics.mjs` | 母音記号の除去。字の異形は触らない |
| `analyze.mjs` | `morphcli analyze --schema` を呼んでキャッシュする。**選択はしない** |
| `resolve.mjs` | 候補から1つ選ぶ規則。**決定的でなければならない** |
| `ledger.mjs` | `../darasa-morph` の台帳を読む。コピーしない |
| `gloss.mjs` | 訳語オーバーレイの読み書きとバリデータ |
| `cards.mjs` | カードの組み立て。副作用なし |
| `serialize.mjs` | キー順を固定した直列化 |
| `report.mjs` | 生成レポート（出力先の `REPORT.md`） |
| `build.mjs` | 全部つなぐ |
| `verify.mjs` | 生成物に対して完了条件を検査する |
| `test/` | 部品の単体テスト（`node --test`） |

依存パッケージは無い（Node.js 20 以降の標準ライブラリだけ）。
レンマ ID の付与に `darasa-morph` の `morphcli` を使うので、**Go 1.24 以降**が要る。
`.cache/` は中間ファイル。`gloss_en` を含むので `.gitignore` 済み。

### ここに無いもの

教材 MDX を読む部分（`extract.mjs` / `clean.mjs`）は `arabic`（非公開）に残っている。
教材そのものが非公開なので、抽出器を公開しても動かせない。
代わりに、抽出の**結果**が `vocab-source.tsv` として公開されている。

サイト側の検査（`npm run build` が `cards.json` を読まないこと、
`docs/` に差分が出ないこと）も `arabic` の側にある。

---

## 同音語で誤ったレンマに張られたとき

`REPORT.md` §5.2 に「生成器が頻度順で決めたもの（未確認）」が出る。
頻度は曖昧な語形を最尤レンマに全寄せしているので当てにならない。
正しい割り当ては **`../darasa-vocab-cards/overrides.tsv`** に書く。

⚠️ 公開後に書き換えると `card_id` の対応が変わり、**学習履歴が別のカードに移る。**

---

## 見出しの差し替え

calima には、**別々の語がひとつの lex キーに同居している行**がある。
`راوَنْد_1` は名詞 راوَنْد（rhubarb）と動詞 رَأَى（see;think;believe）の語形を同じキーに持つ。
台帳の見出しは lex キーそのものなので、このレンマのカードは
**裏が「見る」なのに表が「ルバーブ」**になる。訳語ではなく見出しが壊れている。

その見出しだけを **`../darasa-vocab-cards/surface-overrides.tsv`**
（`lemma_id \t 見出し \t 理由`）で差し替える。適用結果は `REPORT.md` §6 に出る。

- **`lemma_id` は動かさない。** つまり `card_id` は変わらず、学習履歴も動かない
- `surface_bare` は差し替えた見出しから作り直し、`key` は**解析器が返したもの**を使う
  （正規化を自前で書かない）
- 差し替えた見出しがそのレンマの語形として解析されない行は、生成器が止める
- **台帳の見出しと同じになった行も止める。** 上流が直った合図なので、行を消すこと

同音語の選び直し（`overrides.tsv`）とは別物である。あちらは「どのレンマを採るか」、
こちらは「採ったレンマをどう表示するか」。品詞・語根・訳語はここでは直せない。

---

## ライセンス

MIT。[LICENSE](LICENSE) を見ること。生成物は GPL v2 で、
[`darasa-vocab-cards`](https://github.com/shigetaichi/darasa-vocab-cards) にある。
