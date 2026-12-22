// surface-overrides.mjs
//
// 台帳の**見出し（辞書形）だけ**を人の指定で差し替える（`surface-overrides.tsv`）。
//
// なぜ要るか:
//   calima には、別々の語がひとつの lex キーに同居している行がある。
//   `راوَنْد_1` は名詞 راوَنْد（rhubarb / N 形）と動詞 رَأَى（see;think;believe / PV・IV 形）を
//   同じキーの下に持つ。台帳の見出しは lex キーそのものなので、このレンマの
//   見出しは راوَنْد になる。教材の「見る」（رَأَى）はこのレンマに落ちるので、
//   **裏は「見る」なのに表が「ルバーブ」というカード**ができあがる。
//   訳語が間違っているのではなく、見出しが間違っている。
//
// ⚠️ **lemma_id を動かさない。** 動かすと card_id が変わり、学習履歴が別のカードへ移る
//    （CLAUDE.md A-1）。ここが直すのは見出しと、そこから導く `bare` / `key` だけである。
//
// ⚠️ **動詞の語末の母音はここに書かない。** 生成器が規則で補う（citation.mjs）。
//    ذَهَب → ذَهَبَ のような行は「規則と同じ」として止まる。
//
// ⚠️ **同音語の選び直しはここではない。** それは `overrides.tsv`（見出し → lemma_id）で、
//    「どのレンマを採るか」を決める。こちらは「採ったレンマをどう表示するか」である。
//
// ⚠️ **適用は解決（resolve.mjs）より後で行う。** 見出しから引く比較に `bare` を使うので、
//    先に差し替えると**どのレンマが選ばれるかが変わりうる** ＝ card_id が動きうる。
//    build.mjs の呼び出し位置を動かさないこと。

import fs from 'node:fs';

import { stripDiacritics } from './diacritics.mjs';
import { verbCitationForm } from './citation.mjs';

/**
 * `surface-overrides.tsv` を読む。
 * `lemma_id \t surface_diac \t 理由`
 *
 * 無ければ空。**入力が無いこと自体は正常**である（表が空なら何も起きない）。
 */
export function readSurfaceOverridesTsv(file) {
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
    const [lemma_id, surface_diac, reason] = line.split('\t');
    rows.push({
      lemma_id: (lemma_id ?? '').trim(),
      surface_diac: (surface_diac ?? '').trim(),
      reason: (reason ?? '').trim(),
      _line: at + 1,
    });
  });
  return rows.filter((row) => row.lemma_id);
}

/**
 * 見出しを差し替える。**台帳の行をその場で書き換える**（byId と rows は同じ実体）。
 *
 * @param {{rows: object[], byId: Map}} lexicon  readLexicon の戻り値
 * @param {object[]} rows                        readSurfaceOverridesTsv の戻り値
 * @param {Map<string, {key: string, analyses: object[]}>} analyzed
 *        差し替える見出しの解析結果。**`key` を自前で作らないために要る**（CLAUDE.md A-6 / B-3）
 * @returns {object[]} 適用した内容（レポート用）
 */
export function applySurfaceOverrides(lexicon, rows, analyzed) {
  const applied = [];
  const seen = new Set();

  for (const row of rows) {
    const where = `surface-overrides.tsv の ${row._line} 行目`;

    if (!row.surface_diac) {
      throw new Error(`${where}: 差し替える見出しが空である（${row.lemma_id}）`);
    }
    if (seen.has(row.lemma_id)) {
      throw new Error(`${where}: lemma_id が重複している: ${row.lemma_id}`);
    }
    seen.add(row.lemma_id);

    const lex = lexicon.byId.get(row.lemma_id);
    if (!lex) {
      throw new Error(
        `${where}: lemma_id が台帳に無い: ${row.lemma_id}\n` +
          '  綴りは台帳の原形で書くこと。NFC で正規化すると突き合わない',
      );
    }

    // 上流（calima か台帳）が直ったら、この行は要らなくなる。**黙って通さない。**
    // 残したままにすると、次に見た人が「なぜこの行があるのか」を辿れなくなる
    if (lex.diac.normalize('NFC') === row.surface_diac.normalize('NFC')) {
      throw new Error(
        `${where}: 台帳の見出しと同じである: ${row.lemma_id} → ${row.surface_diac}\n` +
          '  上流が直ったのなら、この行を消すこと',
      );
    }

    // 動詞は生成器が完了形3人称男性単数で出す（citation.mjs）。
    // 規則と同じ見出しを書いた行は、もう要らない。上と同じ理由で黙って通さない
    if (
      lex.pos === 'verb' &&
      verbCitationForm(lex.diac).normalize('NFC') === row.surface_diac.normalize('NFC')
    ) {
      throw new Error(
        `${where}: 動詞の見出しの規則（語末に َ を補う）と同じである: ` +
          `${row.lemma_id} → ${row.surface_diac}\n` +
          '  生成器が同じ見出しを作るので、この行を消すこと（citation.mjs）',
      );
    }

    // 差し替えた見出しが**本当にそのレンマの語形か**を解析器に確かめさせる。
    // 綴り違いや、まったく別の語を書いてしまった行をここで止める
    const entry = analyzed.get(row.surface_diac);
    if (!entry) {
      throw new Error(`${where}: 見出しを解析していない: ${row.surface_diac}（生成器の不具合）`);
    }
    const belongs = (entry.analyses ?? []).some((a) => a.lemma_id === row.lemma_id);
    if (!belongs) {
      throw new Error(
        `${where}: ${row.surface_diac} は ${row.lemma_id} の語形として解析されない\n` +
          `  解析されたレンマ: ${[...new Set((entry.analyses ?? []).map((a) => a.lemma_id))]
            .slice(0, 5)
            .join(', ') || 'なし'}`,
      );
    }
    if (!entry.key) {
      throw new Error(`${where}: 解析器が key を返さなかった: ${row.surface_diac}`);
    }

    applied.push({
      lemma_id: row.lemma_id,
      from: lex.diac,
      to: row.surface_diac,
      key_from: lex.key,
      key_to: entry.key,
      reason: row.reason,
    });

    lex.diac = row.surface_diac;
    // 母音を落とすだけ。字の異形は触らない（diacritics.mjs）
    lex.bare = stripDiacritics(row.surface_diac);
    // ⚠️ `key` は**解析器が返したものを使う。正規化を自前で書かない**（CLAUDE.md A-6）。
    //    無母音の衝突判定に使う値なので、差し替えた見出しのものに揃わないと
    //    「母音を付けて出す」判定が別の語の組で行われる。
    //    解析器の key は SearchKey（LookupKey ＋ 提示形・ペルシア字形の畳み込み）だが、
    //    普通のアラビア文字で書かれた見出しでは両者は一致する。
    lex.key = entry.key;
  }

  applied.sort((a, b) => (a.lemma_id < b.lemma_id ? -1 : a.lemma_id > b.lemma_id ? 1 : 0));
  return applied;
}
