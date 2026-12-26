// report.mjs
//
// 生成レポート。**GPL v2 の側（darasa-vocab-cards）に置く。**
// レンマ識別子を列挙するので、生成物と同じ GPL v2 のリポジトリにだけ置く。
//
// ⚠️ **これは公開されるファイルである。** 非公開の資料名や、サイト内部の
//    実装名（コンポーネント名・ファイル名）を書かない。数字と、その数字を
//    読むのに必要な説明だけを書く。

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
  out.push('意味のないコミットが積み上がる。いつ生成したかは git の履歴が持っている。');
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
    // 手で足した分は、0 枚のときは行ごと出さない（REPORT.md の差分を増やさない）
    ...(s.includeCards ? [['手で拾ったレンマ（`include.tsv`）', s.includeCards]] : []),
    ...(s.manualCards ? [['手で足したカード（`manual:`）', s.manualCards]] : []),
    ['頻度補充（`lex:`）', s.freqCards],
    ['**合計**', `**${s.totalCards}**`],
  ]));
  out.push('');
  out.push(`頻度補充の設定: 上位 ${s.frequencyConfig.scanTop} レンマを走査、品詞 ` +
    `${s.frequencyConfig.pos.join(' / ')}、上限 ${s.frequencyConfig.limit ?? 'なし'}。`);
  out.push('');
  out.push('⚠️ **`freq` / `freq_rank` は cards.json に入っていない。**');
  out.push('頻度は「どの語をどの順で入れるか」を決めるためだけにビルド時に使った。');
  out.push('カードの並び順（教材 → 頻度語。頻度語は束ごと、束の中は頻度順）がその情報を担う。');
  out.push('');

  // 外す指定が1行も無いときは節ごと出さない（REPORT.md の差分を増やさない）
  const excludeApplied = s.excludeApplied ?? [];
  const excludeUnused = s.excludeUnused ?? [];
  if (excludeApplied.length || excludeUnused.length) {
    out.push('### 1.1 頻度補充から外したレンマ（`exclude.tsv`）');
    out.push('');
    out.push('頻度台帳は曖昧な語形の頻度を最尤のレンマに全部寄せるので、');
    out.push('ありふれた語の頻度が綴りの同じ珍しい語に吸われることがある。');
    out.push('そうして入った語と、見出しが同じになる組の片方を、人が選んで外した。');
    out.push('外したカードの学習記録は消えない（サイトが保持し、集計から外す）。');
    out.push('');
    if (excludeApplied.length) {
      out.push(table([
        ['レンマ', '理由'],
        ['---', '---'],
        ...excludeApplied.map((e) => [`\`${e.lemma_id}\``, e.reason || '—']),
      ]));
      out.push('');
    }
    if (excludeUnused.length) {
      out.push('⚠️ 次の行は**外さなくてもカードにならなかった**（頻度の範囲外か、品詞が対象外）。');
      out.push('頻度補充の設定を変えたときに効くので残してよいが、不要なら消すこと。');
      out.push('');
      out.push(excludeUnused.map((e) => `- \`${e.lemma_id}\``).join('\n'));
      out.push('');
    }
  }

  // 束が1つも無いときは節ごと出さない（REPORT.md の差分を増やさない）
  const units = s.units ?? [];
  if (units.length) {
    out.push('### 1.2 頻度語の束（`units.tsv`）');
    out.push('');
    out.push('頻度補充の語を、話題ごとの束に並べ替えた。束は上から順に入り、束の中は頻度順である。');
    out.push('束に入っていない語は、すべての束のあとに頻度順で続く。');
    out.push('**並べ替えただけで、どの語がカードになるかも card_id も変わらない。**');
    out.push('');
    out.push('「同じ種類の語」は、束の中に混ざった同位語（国籍の形容詞・数など）に付けた印である。');
    out.push('印の付いた語は、教材の同じ種類のページと同じく1日に入る枚数が制限される。');
    out.push('');
    out.push(table([
      ['#', '束', '語数', '訳語つき', '同じ種類の語'],
      ['---:', '---', '---:', '---:', '---'],
      ...units.map((u, i) => [
        i + 1,
        u.name,
        u.cards,
        u.glossed,
        Object.keys(u.themes).length
          ? Object.entries(u.themes)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([theme, n]) => `\`${theme}\` ${n}`)
              .join('、')
          : '—',
      ]),
    ]));
    out.push('');
    out.push(`束に入っている語: ${units.reduce((n, u) => n + u.cards, 0)} 語` +
      `（訳語つき ${units.reduce((n, u) => n + u.glossed, 0)} 語）`);
    out.push('');

    const unbundled = s.unbundledGlossed ?? [];
    if (unbundled.length) {
      out.push(`⚠️ **訳語があるのに束に入っていない頻度語が ${unbundled.length} 語ある。**`);
      out.push('このままだと、すべての束のあとに回る。`units.tsv` のどこかの束に入れること。');
      out.push('');
      out.push(unbundled.map((u) => `- ${u.diac}（${u.gloss}） \`${u.lemma_id}\``).join('\n'));
      out.push('');
    }

    // 束の中身。units.tsv を見直すときは、lemma_id の列よりこちらのほうが読みやすい
    out.push('#### 束の中身（訳語つきの語だけ。入る順）');
    out.push('');
    for (const [i, u] of (s.unitMembers ?? []).entries()) {
      const words = u.cards.map((c) => `${c.diac} ${c.gloss}${c.theme ? ` 〔${c.theme}〕` : ''}`);
      out.push(`${i + 1}. **${u.name}**（${u.cards.length}）: ${words.join(' ／ ')}`);
    }
    out.push('');
  }

  out.push('## 2. 抽出');
  out.push('');
  out.push(table([
    ['項目', '値'],
    ['---', '---:'],
    ['教材ファイル（`vocab-source.tsv` の `#mdx` 行）', s.files],
    ['教材の語彙項目', s.items ?? '?'],
    ['括弧・スラッシュを処理した見出し', s.entries],
    ['ユニークな見出し', s.surfaces],
    ['うち複数語（解析対象外）', s.multiword.length],
    ['解析してもレンマIDが付かなかった語', s.unresolved.length],
  ]));
  out.push('');
  out.push('生成器が読むのは `vocab-source.tsv`（教材語彙の見出し一覧）だけである。');
  out.push('教材そのものは読まない。');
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
  out.push('台帳全体では 39.5%（語根が引けるのは 60.5%）。**null は正常系である。**');
  out.push(`語根ごとの索引（roots.json）: ${s.roots} 語根。`);
  out.push('');

  if (s.patterns) {
    const p = s.patterns;
    out.push('### 3.1 型（`pattern`）');
    out.push('');
    out.push(`型が付いたカード: **${p.counts.ok} / ${p.total}**（訳語つき **${p.glossed.withPattern} / ${p.glossed.total}**）`);
    out.push('');
    out.push('見出しを書き表している型だけを載せる（patterns.mjs）。付かなかった内訳:');
    out.push('');
    out.push(table([
      ['理由', '枚数'],
      ['---', '---:'],
      ['型が見出しと合わない（calima の型が別の綴りを指している）', p.counts.mismatch],
      ['語根の位置を取り違えている（`مُمَرِّض` の `1ُمَ2ِّ3` のように強い子音が文字で出ている）', p.counts.misaligned],
      ['合う型が2つ以上あり、決められない', p.counts.ambiguous],
      ['同じレンマの候補に型が無い（外来語など）', p.counts['no-candidate']],
      ['名詞・動詞・形容詞でない（前置詞・疑問詞・副詞・固有名詞）', p.counts.pos],
      ['レンマが無い（`vocab:` / `manual:`）', p.counts.noLemma],
    ]));
    out.push('');
    out.push('サイトは型を答えの面に出すだけで、出題の順にも間隔にも使わない。');
    out.push('');
  }

  out.push('## 4. 表記の衝突');
  out.push('');
  out.push(`無母音（解析器の \`key\`）が衝突する組: **${s.bareCollisions.length} 組**`);
  out.push(`母音を付けても同じ（\`surface_diac\` が同一）組: **${s.diacCollisions.length} 組**`);
  out.push('');
  out.push('前者は §4.6 の例外処理（衝突したカードだけ母音を付けて出す）で解ける。');
  out.push('後者は**訳語を答え面に出すしか手がない。**');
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
    out.push('⚠️ 頻度は曖昧な語形を最尤レンマに全寄せしている。**ここは当てにならない。**');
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

  out.push('## 6. 見出しの差し替え');
  out.push('');
  out.push('calima には、**別々の語がひとつの lex キーに同居している行**がある。');
  out.push('台帳の見出しは lex キーそのものなので、そういうレンマでは');
  out.push('カードの表に別語が出る（裏の訳語は正しいまま）。');
  out.push('`surface-overrides.tsv` は、その**見出しだけ**を人が直した表である。');
  out.push('');
  out.push('⚠️ 直すのは表示だけで、`lemma_id` は動かさない。');
  out.push('つまり **`card_id` は変わらない**（学習履歴は動かない）。');
  out.push('');
  if (s.verbCitation) {
    out.push('**動詞の見出しは、この表とは別に規則で直している**（`citation.mjs`）。');
    out.push('台帳の動詞は語末の短母音を持たない（`ذَهَب`）ので、完了形3人称男性単数');
    out.push('（`ذَهَبَ`）にする。そうしないと、同じ綴りの名詞（`ذَهَب`「金」）と表が同じになる。');
    out.push(
      `台帳 ${s.verbCitation.lemmas.toLocaleString('en-US')} レンマに語末の َ を補い、` +
        `そのうち **${s.verbCitation.cards} 枚**がカードになっている。`,
    );
    out.push('この表で差し替えたレンマには、規則を当てない。');
    out.push('');
  }
  if (!s.surfaceOverridesApplied || s.surfaceOverridesApplied.length === 0) {
    out.push('なし。');
  } else {
    out.push(table([
      ['レンマ', '台帳の見出し', '差し替え後', '`key`', '理由'],
      ['---', '---', '---', '---', '---'],
      ...s.surfaceOverridesApplied.map((o) => [
        `\`${o.lemma_id}\``,
        o.from,
        `**${o.to}**`,
        o.key_from === o.key_to ? `\`${o.key_to}\`` : `\`${o.key_from}\` → \`${o.key_to}\``,
        o.reason || '—',
      ]),
    ]));
    if (s.surfaceOverridesUnused?.length) {
      out.push('');
      out.push('⚠️ 次のレンマは**カードになっていない。** 上流が直ったか、');
      out.push('頻度の範囲から外れたかのどちらかである。行を消してよいか確認すること。');
      out.push('');
      out.push(s.surfaceOverridesUnused.map((o) => `- \`${o.lemma_id}\``).join('\n'));
    }
  }
  out.push('');

  out.push('## 7. 訳語の充足率');
  out.push('');
  out.push('**`manual`（人が確認した訳）と `mt`（機械翻訳の下訳）を別々に出す。**');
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

  out.push('## 8. 入っていないもの');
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
