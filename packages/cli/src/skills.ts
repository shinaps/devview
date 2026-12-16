import { installSkills, latestCommand } from "@shinaps/devview-schema/commands"
import { lstatSync, mkdirSync, readFileSync, writeFileSync, rmdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { REPO } from "./viewer.js"

const names = ["devview", "devview-review", "devview-pr"]
const source = (name: string) => join(REPO, ".claude/skills", name, "SKILL.md")

// bunx のキャッシュは消えるのでリンクや絶対パスを登録しない。起動時に同じ版の手順と CLI を見つける。
const marker = "<!-- devview GitHub Releases -->"
function launcher(name: string) {
  const header = readFileSync(source(name), "utf8").match(/^---\n[\s\S]*?\n---\n/)?.[0]
  if (!header) throw new Error(name + " のスキル情報がありません")
  return (
    header +
    `
${marker}
\`${latestCommand} skill ${name}\` を実行し、出力されたパスの SKILL.md を読んで従う。
参照先はそのファイルを基準に解決する。手順中の CLI は PATH の有無にかかわらず、毎回 \`devview\` を \`${latestCommand}\` に置き換える。
`
  )
}

export function skillCommand(command: string, args: string[]) {
  if (command === "skill") {
    if (args.length !== 1 || !names.includes(args[0])) throw new Error(`使い方: ${latestCommand} skill devview|devview-review|devview-pr`)
    console.log(source(args[0]))
    return
  }
  if (args.length) throw new Error(`使い方: ${latestCommand} setup`)
  console.log(`今後は Skills CLI で登録・更新できます。\n${installSkills}`)
  const pending = []
  for (const client of [".claude", ".agents"]) {
    for (const name of names) {
      const dir = join(homedir(), client, "skills", name)
      const path = join(dir, "SKILL.md")
      const text = launcher(name)
      const existing = lstatSync(dir, { throwIfNoEntry: false })
      if (!existing) pending.push({ dir, path, text })
      else if (!existing.isDirectory() || !lstatSync(path, { throwIfNoEntry: false })?.isFile() || !readFileSync(path, "utf8").includes("\n" + marker + "\n"))
        throw new Error("既存の " + dir + " は変更しません。")
    }
  }
  for (const { dir, path, text } of pending) {
    mkdirSync(join(dir, ".."), { recursive: true })
    mkdirSync(dir)
    try {
      writeFileSync(path, text, { flag: "wx" })
    } catch (error) {
      // 同時に別のファイルが置かれていたらディレクトリごと残す。
      try {
        rmdirSync(dir)
      } catch {}
      throw error
    }
  }
  console.log("Claude Code と Codex の新しいセッションで「このプロジェクトを図解して」と依頼できます。")
}
