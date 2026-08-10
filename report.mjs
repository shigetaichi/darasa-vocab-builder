// report.mjs
//
// 生成レポート。**GPL v2 の側（darasa-vocab-cards）に置く。**
// レンマ識別子を列挙するので、arabic リポジトリには出さない（PHASE4-PLAN.md §4.13）。

const pct = (x) => `${(x * 100).toFixed(1)}%`;

function table(rows) {
  return rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
}

export function renderReport(s, lexicon) {
  const glossOf = (id) => lexicon.byId.get(id)?.gloss_en ?? '?';
  const diacOf = (id) => lexicon.byId.get(id)?.diac ?? id;

  const out = [];
  out.push('# 生成レポート');
  out.push('');
  out.push(`version: \`${s.version}\`（入力のハッシュ。**版が上がっても card_id は変わらない**）`);
  out.push(`calima: ${s.meta.calima_version}`);
  out.push('');
  out.push('⚠️ 生成時刻を書いていない。書くと入力が何も変わっていなくても毎回差分が出て、');
  out.push('`make vocab` が意味のないコミットを積む。いつ生成したかは git の履歴が持っている。');
  out.push('');
  out.push('このファイルは `darasa-vocab-builder`（生成器。MIT）が自動生成する。手で書き換えない。');
  out.push('生成器は MIT、生成物（このリポジトリ）は GPL v2 である。');
  out.push('');

  out.push('## 1. カード');
  out.push('');
  out.push(table([
    ['区分', '枚数'],
    ['---', '---:'],
    ['教材語彙（`lex:`）', s.lexVocabCards],
    ['教材語彙（`vocab:` 独自ID）', s.ownIdCards],
    ['教材語彙 合計', s.vocabCards],
    ['頻度補充（`lex:`）', s.freqCards],
    ['**合計**', `**${s.totalCards}**`],
  ]));
  out.push('');
  out.push(`頻度補充の設定: 上位 ${s.frequencyConfig.scanTop} レンマを走査、品詞 ` +
    `${s.frequencyConfig.pos.join(' / ')}、上限 ${s.frequencyConfig.limit ?? 'なし'}。`);
  out.push('');
  out.push('⚠️ **`freq` / `freq_rank` は cards.json に入っていない**（PHASE4-PLAN.md §4.14）。');
  out.push('頻度は「どの語をどの順で入れるか」を決めるためだけにビルド時に使った。');
  out.push('カードの並び順（教材 → 頻度順）がその情報を担う。');
  out.push('');

  out.push('## 2. 抽出');
  out.push('');
  out.push(table([
    ['項目', '値'],
    ['---', '---:'],
    ['教材ファイル（`vocab-source.tsv` の `#mdx` 行）', s.files],
    ['`<Flashcards>` / `<WordMatch>` の項目', s.items ?? '?'],
    ['括弧・スラッシュを処理した見出し', s.entries],
    ['ユニークな見出し', s.surfaces],
    ['うち複数語（解析対象外）', s.multiword.length],
    ['解析してもレンマIDが付かなかった語', s.unresolved.length],
  ]));
  out.push('');
  out.push('生成器は教材 MDX を読まない。`vocab-source.tsv`（教材側が書き出した生成物）だけを読む。');
  out.push('**元の MDX は読むだけで、一切書き換えていない**（CLAUDE.md A-5）。');
  out.push('`QuestionId.ts` が問題文の内容ハッシュで ID を作っているため、');
  out.push('編集すると過去の回答が失効し `WordMatch` の出題が壊れる。');
  out.push('');
  if (s.unresolved.length) {
    out.push('### レンマIDが付かなかった語');
    out.push('');
    out.push('```');
    out.push(s.unresolved.join('\n'));
    out.push('```');
    out.push('');
  }
  if (s.multiword.length) {
    out.push('### 複数語（`/v1/analyze` に投げていない）');
    out.push('');
    out.push('API は語を1つしか受け取らない。投げると `key` をそのまま `lemma_id` にした');
    out.push('偽の候補が返るので、はじめから送らずに `vocab:` の独自IDにしてある。');
    out.push('');
    out.push('```');
    out.push(s.multiword.join('\n'));
    out.push('```');
    out.push('');
  }

  out.push('## 3. 語根');
  out.push('');
  out.push(`\`root_id\` が null のカード: **${s.rootNull} / ${s.totalCards}（${pct(s.rootNull / s.totalCards)}）**`);
  out.push('');
  out.push('台帳全体では 39.5%（語根が引けるのは 60.5%）。**null は正常系である**（CLAUDE.md B-2）。');
  out.push(`語根ごとの索引（roots.json）: ${s.roots} 語根。`);
  out.push('');

  out.push('## 4. 表記の衝突');
  out.push('');
  out.push(`無母音（解析器の \`key\`）が衝突する組: **${s.bareCollisions.length} 組**`);
  out.push(`母音を付けても同じ（\`surface_diac\` が同一）組: **${s.diacCollisions.length} 組**`);
  out.push('');
  out.push('前者は §4.6 の例外処理（衝突したカードだけ母音を付けて出す）で解ける。');
  out.push('後者は**訳語を答え面に出すしか手がない**（VOCAB-DATA.md §4.2）。');
  out.push('');
  out.push('### 4.1 母音を付けても区別できない組');
  out.push('');
  if (s.diacCollisions.length === 0) {
    out.push('なし。');
  } else {
    out.push(table([
      ['見出し', 'カード'],
      ['---', '---'],
      ...s.diacCollisions.map((g) => [
        `\`${g.diac}\``,
        g.card_ids.map((id) => `\`${id}\``).join(' / '),
      ]),
    ]));
  }
  out.push('');
  out.push('### 4.2 無母音で衝突する組');
  out.push('');
  if (s.bareCollisions.length === 0) {
    out.push('なし。');
  } else {
    out.push(table([
      ['`key`', 'カード'],
      ['---', '---'],
      ...s.bareCollisions.map((g) => [
        `\`${g.key}\``,
        g.card_ids.map((id) => `\`${id}\``).join(' / '),
      ]),
    ]));
  }
  out.push('');

  out.push('## 5. 同音語の割り当て');
  out.push('');
  out.push('教材の見出しから calima のレンマを引くとき、母音・品詞・接語では');
  out.push('割れなかった候補の一覧である。**人が見て overrides.tsv に書く対象。**');
  out.push('');
  if (s.overrideApplied.length) {
    out.push('### 5.1 `overrides.tsv` で人が決めたもの');
    out.push('');
    out.push(table([
      ['教材の見出し', '採用したレンマ', 'gloss_en'],
      ['---', '---', '---'],
      ...s.overrideApplied.map((o) => [`\`${o.surface}\``, `\`${o.lemma_id}\``, glossOf(o.lemma_id)]),
    ]));
    out.push('');
  }
  out.push('### 5.2 生成器が頻度順で決めたもの（未確認）');
  out.push('');
  if (s.homographPicks.length === 0) {
    out.push('なし。');
  } else {
    out.push('⚠️ **頻度には全寄せの歪みがある**（VOCAB-DATA.md §4.1）。ここは当てにならない。');
    out.push('');
    out.push(table([
      ['見出し', '採用', '対抗馬', '決め手'],
      ['---', '---', '---', '---'],
      ...s.homographPicks.map((h) => [
        `\`${h.surface}\``,
        `\`${h.lemma_id}\` ${glossOf(h.lemma_id)}`,
        h.rivals.map((r) => `\`${r}\` ${glossOf(r)}`).join(' / '),
        h.decidedByLemmaId ? '**lemma_id の昇順**' : '頻度順',
      ]),
    ]));
  }
  out.push('');

  out.push('## 6. 訳語の充足率');
  out.push('');
  out.push('**`manual` と `mt` を別々に出す**（PHASE4-PLAN.md §4.2）。');
  out.push('`cards.json` に載るのは `manual` だけである。');
  out.push('`mt` は「下訳が用意できている語」であって「訳語がある語」ではない。');
  out.push('');
  out.push(table([
    ['source', '件数', '素', '頻度加重'],
    ['---', '---:', '---:', '---:'],
    ...['manual', 'dict', 'mt'].map((src) => [
      src === 'manual' ? '**manual**（公開）' : src,
      s.fulfillment[src].count,
      pct(s.fulfillment[src].plain),
      pct(s.fulfillment[src].weighted),
    ]),
  ]));
  out.push('');
  out.push(`分母は \`lex:\` のカード ${s.fulfillment.total} 枚。`);
  out.push(`\`vocab:\` の独自IDカードは訳語オーバーレイに載らないので別枠で、`);
  out.push(`${s.ownGlossed} / ${s.ownIdCards} 枚が教材の訳語を直接持っている。`);
  out.push('');
  out.push('⚠️ **素の充足率だけを見て「終わらない」と判断しないこと。**');
  out.push('頻出語から埋めれば頻度加重は先に上がる。');
  out.push('');

  out.push('## 7. 入っていないもの');
  out.push('');
  out.push('| フィールド | 理由 |');
  out.push('| --- | --- |');
  out.push('| `freq` / `freq_rank` | calima は GPL v2 only、CAMeL 頻度は CC BY-SA 4.0。同一ファイルに入れると単一ライセンスで配布できない（§4.14） |');
  out.push('| `gloss_en` | 訳語は `darasa-gloss-ja` が正本。下訳の材料でしかない（§4.2） |');
  out.push('| `lemma_id` | `card_id` が `lex:<lemma_id>` の形で持っている |');
  out.push('| 生成時刻 | 入れると「2回生成してバイト単位で一致する」検査が骨抜きになる |');
  out.push('');

  return out.join('\n') + '\n';
}
