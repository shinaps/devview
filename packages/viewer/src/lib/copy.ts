import { endpointLinks, type CodeRef } from "@shinaps/devview-schema"
import { CHANGE_LABEL, CODE_PREFIX, codeText, KIND, type Model } from "./model"

/*
 * 右クリックのメニューでコピーする文。名前だけと、エディタのチャット(Claude Code など)にそのまま貼って話を始められる書き出しの2種類。
 * 書き出しには、貼った先のエージェントが文書とコードを開き直さずに話を始められるだけの文脈(文書のファイル、要素、状態、差分)を入れる。
 */

/** chat: 会話の書き出し、link: その要素へのリンク(名前だけのコピーと見分けてアイコンを変える) */
export type CopyItem = { label: string; text: string; chat?: boolean; link?: boolean }
export type CopyTarget = { title: string; items: CopyItem[] }

/** 差分はコードブロックに入れる。差分の中に ``` があっても閉じないよう、それより長い囲みにする */
function fenced(c: CodeRef): string {
  if (!c.diff) return `- ${codeText(c)}`
  const fence = "`".repeat(Math.max(3, ...[...c.diff.matchAll(/`+/g)].map((m) => m[0].length + 1)))
  return `${codeText(c)}\n${fence}diff\n${c.diff.replace(/\n$/, "")}\n${fence}`
}

function specName(model: Model): string {
  const f = model.spec.feature
  return model.file ? `文書 ${model.file}(${f.title})` : `文書「${f.title}」(${f.id})`
}

/** 書き出しの最後は空行にして、貼ったあとにそのまま質問や依頼を続けて書けるようにする */
const opening = (head: string, lines: (string | false | undefined)[], blocks: string[] = []) =>
  [head, ...lines.filter(Boolean), ...(blocks.length ? ["", blocks.join("\n\n")] : []), "", ""].join("\n")

/** 要素ID・コードの場所のキーから、コピーできる文を作る。どれでもなければ undefined */
export function copyTarget(model: Model, key: string): CopyTarget | undefined {
  if (key.startsWith(CODE_PREFIX)) {
    const c = model.code.get(key)
    if (!c) return
    return {
      title: codeText(c),
      items: [
        { label: "パスと行をコピー", text: codeText(c) },
        {
          label: "会話の書き出しをコピー",
          chat: true,
          text: opening(`${codeText(c)} ${c.diff ? "の変更" : ""}について(${specName(model)}の実装レビュー)。`, [], c.diff ? [fenced(c)] : []),
        },
      ],
    }
  }

  const ref = model.refs.get(key)
  if (!ref) return
  const name = KIND[ref.kind].titled ? `${ref.label} ${ref.title ?? ""}`.trim() : ref.label
  const change = model.components.get(key)?.change ?? model.endpoints.get(key)?.change ?? model.tables.get(key)?.change
  const desc = model.components.get(key)?.desc || model.endpoints.get(key)?.summary || model.stories.get(key)?.why
  const ep = model.endpoints.get(key)
  const compName = (id: string) => model.components.get(id)?.name ?? id
  const items: CopyItem[] = [{ label: "名前をコピー", text: name }]
  // コンポーネントの id(api など)は名前と違い、データの JSON を直すときに使う
  if (ref.kind === "component" && ref.id !== ref.label) items.push({ label: "ID をコピー", text: ref.id })
  items.push({
    label: "会話の書き出しをコピー",
    chat: true,
    text: opening(`${specName(model)}の${KIND[ref.kind].label}「${name}」${ref.kind === "component" ? `(id: ${ref.id})` : ""}について。`, [
      desc && `- 説明: ${desc}`,
      change && `- 設計での変更: ${CHANGE_LABEL[change]}`,
      ep?.auth && `- 認証: ${ep.auth}`,
      ep?.cache && `- キャッシュ: ${ep.cache}`,
      ...(ep ? endpointLinks(ep).links : []).map((k) => `- 構成: ${compName(k.from)} → ${compName(k.to)}${k.label ? `(${k.label})` : ""}`),
    ]),
  })
  return { title: name, items }
}
