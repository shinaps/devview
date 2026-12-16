import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { marker } from "./pr-html.js"

export function checkPrUrl(url: string) {
  // リポジトリ外からも実行できるようにし、gh のブランチ名による暗黙の PR 選択を避ける。
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/.test(url)) throw new Error("GitHub の PR URL を指定してください。")
}

// GitHub の同名更新で異なる題を上書きしないよう、記号を置換したときだけ元の題を識別する。
export function artifactName(input: string) {
  const raw = input.trim().normalize("NFC")
  const clean = raw
    .replace(/[^\p{L}\p{N}\p{M} ._-]+/gu, " ")
    .replace(/(^|[ ._-])\p{M}+/gu, "$1")
    .replace(/^[ ._-]+|[ ._-]+$/g, "")
  if (!raw) throw new Error("--name で資料名を指定してください。")
  if (clean === raw) return raw
  return (clean.replace(/ +/g, " ") || "PR") + " " + createHash("sha256").update(raw).digest("hex").slice(0, 8)
}

export function attachReport(url: string, path: string, base: string, head: string, name?: string) {
  checkPrUrl(url)
  const html = readFileSync(path, "utf8")
  if (!html.startsWith(marker)) throw new Error("devview publish --pr で作成した HTML を指定してください。")
  // publish --pr が title に書いた文字参照だけを一度戻す。投稿者と名前が更新のキーになる。
  const title = html
    .match(/<title>([^<]*)<\/title>/)?.[1]
    ?.replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
  const artifact = artifactName(name ?? title ?? "")
  const revision = () => JSON.parse(execFileSync("gh", ["pr", "view", url, "--json", "baseRefOid,headRefOid"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }))
  const matches = () => {
    const pr = revision()
    return pr.headRefOid === head && pr.baseRefOid === base
  }
  if (!matches()) throw new Error("PR の base または head が分析時と異なります。再分析してください。")
  // 確認済みの HTML だけを送る。送信中の push でも新しい head に古い資料を関連付けない。
  try {
    execFileSync("gh", ["pr-artifact", "publish", url, "--name", artifact, "--commit", head, "--type", "embedded_html", "--body-file", "-"], {
      input: html,
      stdio: ["pipe", "inherit", "inherit"],
    })
    if (matches()) return
  } catch {
    throw new Error("投稿結果を確認できません。再送前に gh pr-artifact list で履歴を確認してください。")
  }
  throw new Error("投稿中に PR が更新されました。添付先は " + head + " です。再分析してください。")
}
