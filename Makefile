# darasa-vocab-builder — 語彙カードの生成器（段階4 Q1）
#
# 生成物は **GPL v2 のリポジトリ** darasa-vocab-cards に置く（PHASE4-PLAN.md §4.13）。
# このリポジトリ（生成器）は MIT である。cards.json をここにコミットしない。
#
# 入力は4つ、すべて隣のリポジトリから読む。README.md を見ること。

CARDS_REPO ?= ../darasa-vocab-cards
GLOSS_REPO ?= ../darasa-gloss-ja
MORPH_REPO ?= ../darasa-morph
NODE       ?= node

.PHONY: help
## help: 一覧を出す
help:
	@grep -E '^## ' $(MAKEFILE_LIST) | sed 's/^## /  /'

## all: 生成 → テスト → 検証 → コミット（1手順）
.PHONY: all
all: build test verify commit
	@echo "完了: $(CARDS_REPO)"

## build: cards.json / roots.json / REPORT.md を作る
##        解析は $(MORPH_REPO) の morphcli を直接呼ぶ（サーバは要らない）。
##        Go 1.24 以降と calima の DB が要る: cd $(MORPH_REPO) && make fetch-db
.PHONY: build
build:
	$(NODE) build.mjs

## test: 生成器の単体テスト
.PHONY: test
test:
	$(NODE) --test test/*.test.mjs

## verify: 生成物に対して Q1 の完了条件を検査する
.PHONY: verify
verify:
	$(NODE) verify.mjs

## commit: darasa-vocab-cards に生成物をコミットする（差分が無ければ何もしない）
##
## ⚠️ 訳語リポジトリ（darasa-gloss-ja）は**ここでコミットしない。**
##    あちらは人が書く作り直せない資産で、生成物と混ぜてはいけない（§4.13）。
##    流し込んだ初版は自分で確認してからコミットすること。
## ⚠️ vocab-source.tsv / overrides.tsv は**入力**なのでコミット対象に入れない。
.PHONY: commit
commit:
	@if [ ! -d "$(CARDS_REPO)/.git" ]; then \
	  echo "$(CARDS_REPO) が git リポジトリではない"; exit 1; \
	fi
	@cd $(CARDS_REPO) && \
	  git add -A cards.json roots.json REPORT.md && \
	  if git diff --cached --quiet; then \
	    echo "差分なし。コミットしない"; \
	  else \
	    version=$$($(NODE) -e "process.stdout.write(require('./cards.json').version)") && \
	    count=$$($(NODE) -e "process.stdout.write(String(require('./cards.json').cards.length))") && \
	    git commit -q -m "カード $$count 枚 / version $$version" && \
	    echo "コミットした: $$(git log -1 --oneline)"; \
	  fi

## dry: 書き込まずに数字だけ見る
.PHONY: dry
dry:
	$(NODE) build.mjs --dry-run

## refresh: 解析キャッシュを捨てて /v1/analyze を叩き直す
.PHONY: refresh
refresh:
	$(NODE) build.mjs --refresh

## inputs: 入力4つが揃っているか見る
.PHONY: inputs
inputs:
	@$(NODE) -e "                                                            \
	  const { PATHS } = await import('./config.mjs');                        \
	  const fs = await import('node:fs');                                    \
	  const want = ['vocabSource','overrides','lexicon','lemmaFreq','glossLemma']; \
	  let missing = 0;                                                       \
	  for (const k of want) {                                                \
	    const ok = fs.existsSync(PATHS[k]);                                   \
	    if (!ok) missing++;                                                  \
	    console.log((ok ? '  ok   ' : '  ない ') + k + '  ' + PATHS[k]);      \
	  }                                                                      \
	  if (missing) { console.log('\n' + missing + ' 件足りない。README.md の「入力」を見ること'); process.exit(1); } \
	" --input-type=module
