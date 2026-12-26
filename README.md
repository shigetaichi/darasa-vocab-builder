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
| `../darasa-vocab-cards/include.tsv` | darasa-vocab-cards | 人が拾ったレンマ。教材の直後・頻度順の前に並ぶ（→ [下記](#頻度順より前に出す)） |
| `../darasa-vocab-cards/manual-cards.tsv` | darasa-vocab-cards | calima に無い語のカード（`manual:`） |
| `../darasa-vocab-cards/exclude.tsv` | darasa-vocab-cards | 頻度補充から外すレンマ（→ [下記](#頻度補充から外す)） |
| `../darasa-vocab-cards/units.tsv` | darasa-vocab-cards | 頻度語の束。頻度補充を話題ごとに並べ替える（→ [下記](#頻度語を束にする)） |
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
| `exclude.mjs` | `exclude.tsv` を読み、教材の語・`include.tsv` との矛盾を止める |
| `units.mjs` | `units.tsv` を読み、頻度補充を束の順に並べて `unit` を付ける |
| `patterns.mjs` | 見出しの型（`pattern`）を決める。見出しを書き表している型だけを採る |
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

### 動詞の見出し（規則で直す）

台帳の動詞は語末の短母音を持たない（`ذَهَب-a_1` の見出しは `ذَهَب`）。
そのままでは教材の `ذَهَبَ` と姿が違い、同じ綴りの名詞（`ذَهَب`「金」）と表が完全に同じになる。

そこで生成器は、動詞（`pos: verb`）の見出しを**完了形3人称男性単数**にする（`citation.mjs`）。

| 台帳の見出し | カードの見出し | |
|---|---|---|
| `ذَهَب` `قَرَأ` `جاء` `بَقِي` | `ذَهَبَ` `قَرَأَ` `جاءَ` `بَقِيَ` | 子音字で終わる → َ を足す |
| `ظَنّ` | `ظَنَّ` | シャッダで終わる → シャッダの後に َ |
| `رَأَى` `دَعا` | そのまま | ا・ى・آ で終わる（完了形に短母音は付かない） |
| `لَيْسَ` | そのまま | 既に母音記号で終わる |

- 足すのは語末の َ だけなので、**`lemma_id`・`surface_bare`・`key` は変わらない。** `card_id` も動かない
- 適用は差し替えの後で、**`surface-overrides.tsv` で差し替えたレンマには当てない**
- 規則と同じ見出しを `surface-overrides.tsv` に書いた行は、もう要らない行なので生成器が止める
  （以前の `طَلَب-u_1 → طَلَبَ` / `حَدَث-u_1 → حَدَثَ` は規則に置き換えた）

---

## 頻度補充から外す

頻度台帳は、曖昧な語形の頻度を最尤のレンマへ**全部寄せる**。そのため、
ありふれた語の頻度が綴りの同じ珍しい語に吸われて、珍しい語のほうが上位に入る。

| コーパスの語形 | 本来の語 | 上位に入ったレンマ |
|---|---|---|
| ليس | لَيْسَ「〜ではない」 | `لَيِس-a_1`「勇敢である」 |
| أيضاً | أَيْضاً「〜もまた」 | `أَيْض_1`「代謝」 |

訳はそのレンマとしては正しいので、訳語の確認を通ってしまう。
学習者は ليس を読むたびに「勇敢」を思い出すことになる。

そういうレンマを **`../darasa-vocab-cards/exclude.tsv`**（`lemma_id \t 理由`）で外す。
母音を付けても見出しが同じになる組の片方（答えが一意に決まらない）もここで外す。
外した行は `REPORT.md` §1.1 に出る。

- **外せるのは頻度補充だけ。** 教材の語を書くと生成器が止める。教材の見出しが
  別のレンマに解決されているなら `overrides.tsv` で直す
- `include.tsv` と同じレンマ、重複した行、理由の無い行、台帳に無い lemma_id も止める
- **外したカードの学習記録は消えない。** サイトは `cards.json` に無い `card_id` の
  ログを捨てずに保持し、集計から外して注記を出す（PHASE4-PLAN.md §4.13）。
  それでも card_id を減らす操作なので、公開後に外すときは影響を確かめること
- 行が1つも無ければ `version` の材料に入れない。ファイルを置いただけでは版は動かない

`verify.mjs` は、外したレンマがカードに無いこと、**訳語つきのカードに見出しが同じ組が
無いこと**を確かめる。訳語を `manual` に上げて後者が止まったら、ここで片方を外すか、
`surface-overrides.tsv` で見出しを区別する。

## 頻度順より前に出す

`include.tsv` に書いたレンマは、教材カードの直後・頻度補充の前に、表の行の順で並ぶ。
サイトは新しいカードを `cards.json` の順に導入するので、**頻度の範囲内にあるレンマを
書くと導入が早まる。** `card_id` は `lex:<lemma_id>` のままなので学習記録は動かない。

全寄せで本来の語が後ろへ押し出されたとき（`كُلّ`「すべての」が頻度補充の
333 枚目にいた）に使う。外す語と前に出す語は、たいてい組になる。

## 頻度語を束にする

教材の語が尽きると、頻度順の語が品詞も話題もばらばらに出てくる。
**`../darasa-vocab-cards/units.tsv`**（`束の名前 \t lemma_id \t theme`）で、
頻度補充の語を 15〜30 語ほどの束にまとめる。

- **束の順は、表に束が最初に現れた順。** 束の中は頻度順（表の行の順は効かない）
- 束に入っていない頻度語は、**すべての束のあと**に頻度順で続く
- 束の名前は `cards.json` の `unit` に入る。サイトはそれを答えの面に出すだけで、
  導入の上限にも復習にも使わない
- **並べ替えるだけ**なので、どの語がカードになるかも `card_id` も変わらない
- 束に入れられるのは頻度補充の語だけ。教材の語・`include.tsv` の語・外した語・
  頻度補充になっていない語・重複した行は生成器が止める
- 行が1つも無ければ `version` の材料に入れない

束は**話題**でまとめる。同じ場面に一緒に出る語で、品詞が混ざる（病院・医師・治療・患う）。
色・国名・数のような**同じ種類の語**を1つの束に集めると、まとめて出すことで取り違えが
増える条件そのものになる。話題の中に同じ種類の語が混ざるときは、その行の3列目に
`theme` を書く。サイトは教材の同じ種類のページと同じく「同じ theme は1日 N 枚まで」にし、
同じ日の中でも続けて出さない。教材のテーマ名（`countries-nationalities` など）と同じ名前を
書けば、その日の上限を教材のページと分け合う。

`REPORT.md` §1.2 に束ごとの語数と中身（訳語つきの語）が出る。**訳語を `manual` に上げた
頻度語は、どこかの束に入れること。** 入れ忘れるとすべての束のあとに回るので、
`verify.mjs` が止める。

### 場面のページは上限をかけない

教材の語の `theme` は、そのページ名である（`topics/07-colors` → `colors`）。
ただし**場面のページ**（`scenes/`：空港・レストラン・病院…）の語は `theme` を null にする
（`cards.mjs` の `THEMATIC_VOCAB_DIRS`）。場面の語は主題でまとまった組で、
まとめて学ぶと覚えやすいという報告がある。上限をかけると1ページが何日にも散らばる。
`vocab-source.tsv` の theme 列（ページ名）はそのまま突き合わせに使う。

## 見出しの型

`cards.json` の `pattern` は見出しの型である（生成器の版 4 から）。
`morphcli analyze --schema` の `pattern` を書き換えずに使う。数字が語根の何番目の子音かを表し、
`مَكْتَب` なら `مَ1ْ2َ3` になる（表記は `darasa-morph` の `docs/schema.md`）。

calima の型はそのままでは載せられないものが混ざるので、`patterns.mjs` が次のものだけを採る。

- 同じレンマで、前接語の付いていない候補の型
- **見出しをそのまま書き表している型。** 語根があれば数字に語根を嵌めて見出しと1文字も違わないこと、
  語根が無ければ数字の位置に1文字ずつ入って他が一致すること。
  `مُعْظَم` に付いた `مَ1ْ2َ3`（嵌めると مَعْظَم）のような型を落とす
- **語根の位置を取り違えていない型。** 接頭辞の م に数字を置いた型（`مُمَرِّض` の `1ُمَ2ِّ3`）を落とす。
  calima は弱い子音（و ي ا ى とハムザ）を数字にせず文字で書くので、それと接辞の文字以外が
  数字の後ろに文字で出ていたら取り違えとみなす
- 名詞・動詞・形容詞だけ（前置詞・疑問詞・副詞・固有名詞の「型」は語そのものに近い）

合う型が1つに決まらなければ null。**推測で直さない・選ばない。**
`vocab:` のカード（レンマが無い）も null。見出しを差し替えたカードは、差し替えた語の綴りが
台帳のレンマの候補に無いので、たいてい null になる。

- 型は**表示のためだけ**にある。`card_id` にも `version` の材料にも入れていない
  （型は calima の版と見出しで決まり、どちらも材料に入っている）
- 解析の結果は `.cache/patterns.json` に置く（`.gitignore` 済み）。`--refresh` で取り直す
- `REPORT.md` §3.1 に付いた枚数と、付かなかった理由の内訳が出る

---

## ライセンス

MIT。[LICENSE](LICENSE) を見ること。生成物は GPL v2 で、
[`darasa-vocab-cards`](https://github.com/shigetaichi/darasa-vocab-cards) にある。
