# 語彙カードの生成器（段階4 Q1）

教材 MDX と `darasa-morph` の台帳から `cards.json` / `roots.json` を作る。

```sh
cd ../darasa-morph && make serve     # 解析 API（:8080）
cd ../arabic       && make vocab     # 生成 → テスト → 検証 → コミット
```

出力先は **`../darasa-vocab-cards`（GPL v2 の別リポジトリ）**。
このリポジトリには `cards.json` を置かない（`PHASE4-PLAN.md` §4.13）。

---

## 触る前に知っておくこと

### `card_id` を動かさない ← 唯一の取り返しのつかない失敗

`card_id` はレビューログの永続的な結合キーである。生成し直しても変わってはいけない。
変わると全ユーザーの進捗が消える。

```
lemma_id が付いた → lex:مَكْتَبَة_1
付かなかった      → vocab:topics/07:03
```

`vocab:` の連番は **MDX の出現順**で決まる。台帳を更新して `lemma_id` の付き方が
変わっても番号が動かないようにするためである。裏を返すと、
**MDX に語を挿入すると以降の番号がずれる。**
`CLAUDE.md` A-5 の「MDX を書き換えない」が、そのまま `card_id` の安定性を支えている。

検査は `verify.mjs` の次の2つ。

- 2回生成してバイト単位で一致する
- 頻度補充の範囲を広げて版を上げても、既存の `card_id` と見出しが1つも動かない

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
- 母音記号の除去だけは `src/components/Arabic.tsx` と**同じ文字クラス**を使う
  （教材ページとカードで同じ語が違う姿になってはいけない）。
  一致していることはテストが見ている

---

## ファイル

| | |
|---|---|
| `config.mjs` | パスと頻度補充の規模。**規模は人が決める数字**（SETUP-PHASE4.md §4） |
| `extract.mjs` | MDX の `<Flashcards>` / `<WordMatch>` を acorn-jsx で構文解析して props を取る |
| `clean.mjs` | 括弧の注記を分離し、スラッシュで割る。母音記号の除去もここ |
| `analyze.mjs` | `/v1/analyze` を叩いてキャッシュする。**選択はしない** |
| `resolve.mjs` | 候補から1つ選ぶ規則。**決定的でなければならない** |
| `ledger.mjs` | `../darasa-morph` の台帳を読む。コピーしない |
| `gloss.mjs` | 訳語オーバーレイの読み書きとバリデータ |
| `cards.mjs` | カードの組み立て。副作用なし |
| `serialize.mjs` | キー順を固定した直列化 |
| `report.mjs` | 生成レポート（出力先の `REPORT.md`） |
| `build.mjs` | 全部つなぐ |
| `verify.mjs` | 生成物に対して Q1 の完了条件を検査する |
| `test/` | 部品の単体テスト（`node --test`） |

`.cache/` は中間ファイル。`gloss_en` を含むので `.gitignore` 済み。

---

## 同音語で誤ったレンマに張られたとき

`REPORT.md` §5.2 に「生成器が頻度順で決めたもの（未確認）」が出る。
頻度は曖昧な語形を最尤レンマに全寄せしているので当てにならない
（`VOCAB-DATA.md` §4.1）。正しい割り当ては
**`../darasa-vocab-cards/overrides.tsv`** に書く。

⚠️ 公開後に書き換えると `card_id` の対応が変わり、**学習履歴が別のカードに移る。**
