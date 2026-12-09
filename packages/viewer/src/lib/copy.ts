import type { CodeRef, Impact } from "@specview/schema"
import { CHANGE_LABEL, CODE_PREFIX, REVIEW_LABEL, type Model, type RefKind } from "./model"

/*
 * 右クリックのメニューでコピーする文。名前だけと、エディタのチャット(Claude Code など)にそのまま貼って話を始められる書き出しの2種類。
 * 書き出しには、貼った先のエージェントがスペックとコードを開き直さずに話を始められるだけの文脈(スペックのファイル、要素、状態、差分)を入れる。
 */

/** chat: 会話の書き出し(名前だけのコピーと見分けてアイコンを変える) */
export type CopyItem = { label: string; text: string; chat?: boolean }
export type CopyTarget = { title: string; items: CopyItem[] }

/** 影響の性質を「(元に戻せない / 費用・負荷: … / 範囲: …)」の形で添える */
const facts = (x: Impact) => {
  const xs = [x.reversible === false ? "元に戻せない" : x.reversible ? "元に戻せる" : "", x.cost && `費用・負荷: ${x.cost}`, x.scope && `範囲: ${x.scope}`].filter(Boolean)
  return xs.length ? `(${xs.join(" / ")})` : ""
}

const KIND_LABEL: Record<RefKind, string> = { component: "部品", story: "ストーリー", flow: "フロー", endpoint: "API", table: "データ", decision: "決定", impact: "影響", question: "未決事項", zone: "ゾーン" }

const codeText = (c: CodeRef) => (c.line ? `${c.path}:${c.line}` : c.path)

/** 差分はコードブロックに入れる。差分の中に ``` があっても閉じないよう、それより長い囲みにする */
function fenced(c: CodeRef): string {
  if (!c.diff) return `- ${codeText(c)}`
  const fence = "`".repeat(Math.max(3, ...[...c.diff.matchAll(/`+/g)].map((m) => m[0].length + 1)))
  return `${codeText(c)}\n${fence}diff\n${c.diff.replace(/\n$/, "")}\n${fence}`
}

function specName(model: Model): string {
  const f = model.spec.feature
  return model.file ? `設計スペック ${model.file}(${f.title})` : `設計スペック「${f.title}」(${f.id})`
}

/** 書き出しの最後は空行にして、貼ったあとにそのまま質問や依頼を続けて書けるようにする */
const opening = (head: string, lines: (string | false | undefined)[], blocks: string[] = []) =>
  [head, ...lines.filter(Boolean), ...(blocks.length ? ["", blocks.join("\n\n")] : []), "", ""].join("\n")

/** 要素ID・実装レビューの見るべき所の ID・コードの場所のキーから、コピーできる文を作る。どれでもなければ undefined */
export function copyTarget(model: Model, key: string): CopyTarget | undefined {
  if (key.startsWith(CODE_PREFIX)) {
    const c = model.code.get(key)
    if (!c) return
    return {
      title: codeText(c),
      items: [
        { label: "パスと行をコピー", text: codeText(c) },
        { label: "会話の書き出しをコピー", chat: true, text: opening(`${codeText(c)} ${c.diff ? "の変更" : ""}について(${specName(model)}の実装レビュー)。`, [], c.diff ? [fenced(c)] : []) },
      ],
    }
  }

  const focus = model.spec.review?.focus.find((f) => f.id === key)
  if (focus) {
    const name = `${focus.id} ${focus.title}`
    return {
      title: name,
      items: [
        { label: "名前をコピー", text: name },
        {
          label: "会話の書き出しをコピー",
          chat: true,
          text: opening(
            `${specName(model)}の実装レビューで見るべき所「${name}」について。`,
            [focus.why && `- なぜ見るか: ${focus.why}`, focus.ask && `- 決めてほしいこと: ${focus.ask}`, focus.targets.length > 0 && `- 関係する設計の要素: ${focus.targets.map((t) => model.refs.get(t)?.label ?? t).join(", ")}`],
            focus.code.map(fenced),
          ),
        },
      ],
    }
  }

  const ref = model.refs.get(key)
  if (!ref) return
  const name = ref.kind === "story" || ref.kind === "flow" || ref.kind === "decision" || ref.kind === "impact" || ref.kind === "question" ? `${ref.label} ${ref.title ?? ""}`.trim() : ref.label
  const change = model.components.get(key)?.change ?? model.endpoints.get(key)?.change ?? model.tables.get(key)?.change
  const desc = model.components.get(key)?.desc || model.endpoints.get(key)?.summary || model.stories.get(key)?.why || model.decisions.get(key)?.why || model.impacts.get(key)?.why
  const review = model.review.get(key)
  const ep = model.endpoints.get(key)
  const compName = (id: string) => model.components.get(id)?.name ?? id
  const items: CopyItem[] = [{ label: "名前をコピー", text: name }]
  // 部品の id(api など)は名前と違い、スペックの JSON を直すときに使う
  if (ref.kind === "component" && ref.id !== ref.label) items.push({ label: "ID をコピー", text: ref.id })
  items.push({
    label: "会話の書き出しをコピー",
    chat: true,
    text: opening(
      `${specName(model)}の${KIND_LABEL[ref.kind]}「${name}」${ref.kind === "component" ? `(id: ${ref.id})` : ""}について。`,
      [
        desc && `- 説明: ${desc}`,
        change && `- 設計での変更: ${CHANGE_LABEL[change]}`,
        ep?.auth && `- 認証: ${ep.auth}`,
        ep?.cache && `- キャッシュ: ${ep.cache}`,
        ...(ep?.calls ?? []).map((k) => `- 構成: ${compName(k.from ?? ep!.component)} → ${compName(k.to)}${k.label ? `(${k.label})` : ""}`),
        review && `- 実装レビュー: ${REVIEW_LABEL[review.status]}${review.note ? `。${review.note}` : ""}`,
        ...(model.impacts.has(key) ? [`- 起きること: ${model.impacts.get(key)!.then}${facts(model.impacts.get(key)!)}`, `- 対象: ${model.impacts.get(key)!.targets.join(", ")}`] : []),
        ...model.impactsFor(key).map((x) => `- 影響 ${x.id}: ${x.when} → ${x.then}${facts(x)}`),
        ...model.questionsFor(key).map((q) => `- 未決事項 ${q.id}: ${q.text}`),
      ],
      review?.code.map(fenced),
    ),
  })
  return { title: name, items }
}
