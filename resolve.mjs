// scripts/build-vocab/resolve.mjs
//
// 解析候補から「この教材語が指しているレンマ」を1つ選ぶ。
//
// ⚠️ **この規則は card_id を決める。決定的でなければならない**（CLAUDE.md A-1）。
//    同点を最後まで残さないこと。残すと候補の並び順（＝解析器の内部順）に依存し、
//    再生成でカードの結合先が変わって全ユーザーの進捗が消える。

import { stripDiacritics } from './clean.mjs';

/**
 * 選択の階層。上から順に見て、最初に差が付いたところで決まる。
 *
 *  1. 母音付きの表層が入力と一致する（Unicode 正規化して比較）
 *     教材は母音を全部書いているので、これが最も強い手がかりである。
 *  2. レンマの無母音形が入力の無母音形と一致する
 *     `غَسَّالَةٌ` は calima の `غَسّالَة`（洗濯機）と母音の打ち方が違うが、
 *     子音の骨組みは一致する。`غَسّال`（洗濯屋）はここで落ちる。
 *  3. 接語が少ない（語末のタンウィーンは接語1つとして数えられる）
 *  4. logprob が大きい
 *  5. 頻度順位が高い ← 同音語の解消。頻度は**ビルド時にだけ**使う（PHASE4-PLAN.md §4.14）
 *  6. lemma_id の昇順 ← 最後の同点処理。ここで必ず一意に決まる
 *
 * ⚠️ 5 の頻度には「全寄せの歪み」がある（VOCAB-DATA.md §4.1）。
 *    ここで解消した同音語は、必ずレポートに列挙して人が見られるようにする。
 */
export function resolveLemma(query, entry, ctx) {
  const { lexicon, rankOf } = ctx;
  const analyses = entry?.analyses ?? [];
  if (analyses.length === 0) return null;

  const nfcQuery = query.normalize('NFC');
  const bareQuery = stripDiacritics(nfcQuery);

  const candidates = analyses
    // 台帳に無い lemma_id は解析結果ではない。
    // 複数語を投げると key をそのまま lemma_id にして返してくるので、必ず弾く。
    .filter((a) => lexicon.byId.has(a.lemma_id) && a.lemma_id !== 'NOAN_0')
    .map((a) => {
      const row = lexicon.byId.get(a.lemma_id);
      return {
        lemma_id: a.lemma_id,
        exact: a.diac.normalize('NFC') === nfcQuery ? 0 : 1,
        bareMatch: row.bare === bareQuery ? 0 : 1,
        clitics: a.proclitics + a.enclitics,
        logprob: a.logprob ?? -Infinity,
        rank: rankOf.get(a.lemma_id) ?? Number.MAX_SAFE_INTEGER,
      };
    });

  if (candidates.length === 0) return null;

  const cmp = (x, y) =>
    x.exact - y.exact ||
    x.bareMatch - y.bareMatch ||
    x.clitics - y.clitics ||
    y.logprob - x.logprob ||
    x.rank - y.rank ||
    (x.lemma_id < y.lemma_id ? -1 : x.lemma_id > y.lemma_id ? 1 : 0);

  candidates.sort(cmp);
  const best = candidates[0];

  // 頻度（5）と lemma_id（6）でしか分けられなかった候補 = 人が見るべき同音語
  const homographs = candidates.filter(
    (c) =>
      c.lemma_id !== best.lemma_id &&
      c.exact === best.exact &&
      c.bareMatch === best.bareMatch &&
      c.clitics === best.clitics &&
      c.logprob === best.logprob,
  );

  return {
    lemma_id: best.lemma_id,
    /** 頻度で解消した同音語があるか。レポートに出す */
    homographs: [...new Set(homographs.map((c) => c.lemma_id))].sort(),
    /** 頻度でも分けられず lemma_id の昇順で決めたか ← 最も弱い根拠 */
    decidedByLemmaId: homographs.some((c) => c.rank === best.rank),
  };
}
