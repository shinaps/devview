/**
 * 結論(題の直後の段落と題の要約 feature.summary)の言い切りを確かめる(check の注意)。
 * 比べ(Claude と Codex に同じ題で書かせ、2人のレビュー役が揃って挙げた重い指摘を数えた 5〜8回目)で、手引きに書いてあっても
 * 両方の書き手に残り続けた3つを、言葉の形だけで拾う:
 * - 段階を踏んで切り替える計画なのに、結論にどの段階から戻せないかがない(移行の型の読む順の1)
 * - 結論の言い切りが、前提で確かめていない事柄や本文の数と合わない(「満たす」・「多くが失敗」)
 * - 目標の日付を言い切り、ずれたときの線がない
 * 誤って知らせると、書き手は材料にない境目・数・日付を作って消そうとする。そのため語は比べの 1〜8回目の文書と examples で、
 * その指摘のない文書にほぼ出ない所まで絞り(下の各語のコメント)、文は「材料で決まっていなければそう書く・未決事項で指す」を添える。
 * 拾えないもの(結論の台数と設計の台数の食い違い・段階の基準と検証の値の食い違いなど、数の意味を読む指摘)はレビューに任せる
 *
 * index.ts は validate からこれを呼ぶので、ここからは index.ts の値を読まない(型だけ。読むと輪になる)
 */
import { stripInlineCode } from "./basics.ts"
import type { DocBlock, Spec } from "./index.ts"

export type ConclusionIssue = { path: string; message: string }

/**
 * 結論の段落: 最初のページの、題(# )の後から次の見出しか部品までの地の文。「## 結論」の見出しは結論の続きとして読む。
 * 注記・表・箇条書きは結論の文ではない(決めてほしいことの案内・指標の表など)
 */
function lead(blocks: DocBlock[]): { text: string; line: number } | undefined {
  const lines: string[] = []
  let line = 0
  // CLI は文書の最初の「# 題」を feature.title に移すので、文書は題の後から始まる。題の行が残っていれば(文書を直接読んだとき)その後から
  let titled = !blocks.some((b) => b.type === "md" && /^#\s/m.test(b.text))
  for (const b of blocks) {
    if (b.type !== "md") {
      if (lines.length) break
      continue
    }
    const rows = b.text.split("\n")
    for (let k = 0; k < rows.length; k++) {
      const l = rows[k]
      if (/^#\s/.test(l)) {
        if (lines.length) return { text: lines.join(""), line }
        titled = true
        continue
      }
      if (!titled) continue
      if (/^#{2,6}\s+結論\s*$/.test(l)) continue
      if (/^#{2,6}\s/.test(l)) return lines.length ? { text: lines.join(""), line } : undefined
      if (!l.trim() || /^\s*(>|\||[-*+]\s|\d+[.)]\s)/.test(l)) continue
      if (!lines.length) line = b.line + k
      lines.push(l.trim())
    }
  }
  return lines.length ? { text: lines.join(""), line } : undefined
}

/**
 * 段階を踏んで切り替える計画か: 見出しか、表の見出しの行に段階・戻し方がある。状態遷移図だけでは決めない
 * (画面や注文の状態の図は切り替えの計画ではない。比べの購入手続きの文書で誤って鳴った)
 */
const STAGED_HEADING = /^#{1,6}\s.*(切り替え|切替|移行(?!時間|費用|コスト|件数)|段取り|ロールアウト|段階公開|段階的)/
const STAGED_TABLE_HEAD = /^\s*\|.*(段階|戻し方).*\|\s*$/
function staged(spec: Spec, byPage: DocBlock[][]): boolean {
  // 文書と続きのページの題(# の行)は、CLI が読むときに feature.title・ページの title に移すので、題も見出しとして見る
  if ([spec.feature.title, ...(spec.pages ?? []).map((p) => p.title)].some((t) => STAGED_HEADING.test(`# ${t}`))) return true
  for (const b of byPage.flat()) {
    if (b.type !== "md") continue
    const rows = b.text.split("\n")
    for (let k = 0; k < rows.length; k++) {
      if (STAGED_HEADING.test(rows[k])) return true
      if (STAGED_TABLE_HEAD.test(rows[k]) && /^\s*\|\s*:?-/.test(rows[k + 1] ?? "")) return true
    }
  }
  return false
}

/**
 * 戻せるかに触れたか。「戻」の字か取り消し、影響のカードへのチップがあれば触れたとする。
 * 「戻せない」などの境目の句だけに絞ると、「どの段階も OFF で戻せる」と言い切った文書(ストアへの公開は戻らない)も拾えるが、
 * 同じ文を書いて指摘されなかった文書でも鳴るので絞らない
 */
const REVERSIBILITY = /戻|取り消|復旧(手順|方法|でき|不可|は)|ロールバック|\[\[I-\d+\]\]/

/** 言い切りの語。「満たせば」「収まれば」のような条件の形は言い切りではないので数えない */
const ASSERTION = /満たす|満たせる|足りる|収まる|間に合う|達成する|達成できる/
/** 条件を付けた言い方(「4時間以内なら満たす」「満たす見込み」)。言い切りではない */
const CONDITIONAL = /なら|れば|たら|場合|見込み|条件/
/** 前提で、まだ確かめていないと書いた事柄 */
const UNVERIFIED = /未測定|未検証|未確認|未実測|測っていない|確かめていない|検証していない|まだ測/

/**
 * 量をぼかして大きく言う語。「一部」「相次いだ」は量を小さく・曖昧に言うだけで、比べでは指摘されなかったので数えない。
 * 「多く」は「の多く」「多くが」「多くの」の形だけ(「多くなる」は量の言い切りではない)。
 * 「失敗し続けた」(全部が止まったと読める)も比べで指摘されたが、同じ文で指摘されなかった文書もあったので数えない
 */
const VAGUE_LARGE = /の多く|多くが|多くの|大半|ほとんど|多数/
/** 量を数で言った形(日付・時刻・版は単位がないので数えない) */
const COUNTED = /\d[\d,.]*\s*(%|％|件|人|割|本|台|円|倍|回)|\d+\s*件に\s*\d+\s*件/

/** 目標の日付(「1/21 の全体公開を目指す」)。日付の形と目標の語の両方があるとき */
const DATE = /\d{1,2}\/\d{1,2}|\d{1,2}月\d{1,2}日/
const TARGET = /目指|目標/
/** ずれたときの線に触れた語 */
const SLIP = /遅れ|ずれ|順延|延ば|間に合わな|届かな|見直|超え|越え/

const sentencesOf = (t: string) => t.split(/(?<=[。!?])/).filter((s) => s.trim())
const quote = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s)

export function conclusionIssues(spec: Spec, byPage: DocBlock[][]): ConclusionIssue[] {
  const out: ConclusionIssue[] = []
  const l = lead(byPage[0] ?? [])
  const text = l ? stripInlineCode(l.text, "x") : ""
  const at = l ? `文書 ${l.line} 行目` : "doc"

  if (l && staged(spec, byPage) && !REVERSIBILITY.test(text))
    out.push({
      path: at,
      message:
        "段階を踏んで切り替える計画ですが、結論にどの段階から戻せないかがありません。結論に「〜の後は〜へ戻せない」と書いてください(ストアへの公開・データの移動や削除・外への送信は、フラグを戻しても戻りません)。戻し方が材料で決まっていなければ、その旨を本文に書いてください",
    })

  const unverified = byPage
    .map((blocks) => {
      let inAssumptions = false
      for (const b of blocks) {
        if (b.type !== "md") continue
        for (const line of b.text.split("\n")) {
          if (/^#{1,6}\s/.test(line)) inAssumptions = /^#{1,6}\s+前提(?:条件)?\s*$/.test(line)
          else if (inAssumptions && /^\s*[-*+]\s+(?!\[[ xX]\])/.test(line) && UNVERIFIED.test(line)) return line
        }
      }
    })
    .find(Boolean)
  if (unverified) {
    const asserted = (t: string) => sentencesOf(t).find((s) => ASSERTION.test(s) && !CONDITIONAL.test(s))
    const inLead = asserted(text)
    const inSummary = asserted(spec.feature.summary)
    const where = inLead ? { path: at, s: inLead } : inSummary ? { path: "feature.summary", s: inSummary } : undefined
    if (where) {
      const word = where.s.match(ASSERTION)![0]
      out.push({
        path: where.path,
        message: `結論の「${word}」は言い切りですが、前提に確かめていない事柄があります(「${quote(unverified)}」)。確かめるまでは「〜が測れて〜以内なら${word}」のように条件を付けた言い方にしてください(何を確かめるかは前提にあるので繰り返さない)`,
      })
    }
  }

  if (l)
    for (const s of sentencesOf(text)) {
      const m = s.match(VAGUE_LARGE)
      if (!m || COUNTED.test(s)) continue
      out.push({
        path: at,
        message: `結論の「${m[0]}」は量を数で言わずに大きく言っていて、全部か大半と読めます。量を言わずに起きたこと(「決済が失敗した」)だけを書き、数は指標のカードに任せてください(結論でカードの数を言い直すと、数の重なりの注意が出ます)`,
      })
      break
    }

  // 実績の目標値と別の文にある過去の日付を結び付けると、存在しない期限の説明を促してしまう。
  if (l && DATE.test(text) && !SLIP.test(text) && sentencesOf(text).some((s) => TARGET.test(s) && DATE.test(s)))
    out.push({
      path: at,
      message:
        "結論が目標の日付を言い切っていますが、ずれたときの線(延ばすか止めるかと、その条件)がありません。未決事項の理由や段階の表にもう書いてあれば、その1句を結論に上げてください。決まっていなければその旨を本文に書きます(材料にない日付・条件を作らない)",
    })
  return out
}
