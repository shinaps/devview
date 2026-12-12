import { cli } from "../runtime.js"
import { add, block, git, label, ranked, table } from "./report.js"

function trend(days: Map<string, number>, unit: string) {
  const dates = [...days.keys()].sort()
  const first = dates[0],
    last = dates.at(-1)!
  const span = Math.round((Date.parse(last) - Date.parse(first)) / 86400000)
  const length = span <= 30 ? 10 : span <= 900 ? 7 : 4
  const buckets = new Map<string, number>()
  for (const date of dates) add(buckets, date.slice(0, length), days.get(date))
  // 欠けている日を「記録ゼロ」として明示する。活動していなかったとは断定しない。
  const points = []
  for (const d = new Date(first); d.getTime() <= Date.parse(last);) {
    const key = d.toISOString().slice(0, length)
    points.push(key + " | " + (buckets.get(key) ?? 0))
    if (length === 10) d.setUTCDate(d.getUTCDate() + 1)
    else if (length === 7) d.setUTCMonth(d.getUTCMonth() + 1, 1)
    else d.setUTCFullYear(d.getUTCFullYear() + 1, 0, 1)
  }
  return [length === 10 && points.length > 1 ? "" : `記録の範囲は ${first} から ${last} までです。`, points.length > 1 ? block("chart", ["日付 | " + unit, ...points]) : ""]
    .filter(Boolean)
    .join("\n\n")
}

export function activity(ref: string) {
  const days = new Map<string, number>()
  const dates = git(["log", "--format=%cs", "--no-merges", ref, "--"]).toString().split("\n").filter(Boolean)
  for (const date of dates) add(days, date)
  if (!days.size) throw new Error("マージ以外のコミットがありません")
  return [
    "# 開発時間と活動日",
    "作業記録を指定していないため実働時間は不明です。Git の履歴で、変更を記録した日と件数を確認できます。",
    block("stats", [days.size + "日 | コミットがあった日", dates.length + "件 | コミット | マージを除く"]),
    trend(days, "コミット数(件)"),
    "コミットした人の現地日付で集計しています。実働時間と作業別の内訳を出すには、作業記録を指定します。",
    block("sh", [`${cli} recipe time --log work.json`]),
    "work.json の記入例（架空のデータ）",
    block("json", ['[{"date":"2026-12-01","minutes":90,"category":"設計"}]']),
  ]
}

export function workTime(entries: unknown) {
  if (!Array.isArray(entries) || !entries.length) throw new Error("作業記録を空でない JSON 配列にしてください")
  const days = new Map<string, number>(),
    kinds = new Map<string, number>()
  let total = 0
  for (const [i, x] of entries.entries()) {
    const { date, minutes, category } = x ?? {}
    if (
      typeof date !== "string" ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      !Number.isSafeInteger(minutes) ||
      minutes <= 0 ||
      !Number.isSafeInteger(total + minutes) ||
      typeof category !== "string" ||
      !category.trim()
    )
      throw new Error(`${i + 1}件目の date (YYYY-MM-DD)、minutes (正の整数)、category (作業名) を確認してください`)
    total += minutes
    add(days, date, minutes)
    add(kinds, category.trim(), minutes)
  }
  const sorted = ranked(kinds).map(([name, n]) => [label(name), n] as const)
  return [
    "# 開発時間の内訳",
    "作業記録の分数を合計しました。複数人の並行作業や重複した記録も別々に数えます。",
    block("stats", [`${Math.floor(total / 60)}時間${total % 60}分 | 記録した工数`, days.size + "日 | 記録のある日", entries.length + "件 | 作業記録"]),
    trend(days, "記録時間(分)"),
    "## 作業別の内訳",
    ...(sorted.length > 1 ? [block("pie", ["作業 | 記録時間(分)", ...sorted.map(([name, n]) => name + " | " + n)])] : []),
    table(
      ["作業", "記録時間（分）"],
      sorted.map(([name, n]) => [name, n]),
    ),
  ]
}

export function hotspots(ref: string, shallow: boolean) {
  // 浅いクローンの境界を Git は親のない初回コミットと扱う。その全ファイルを変更として数えない。
  const range = ["--max-count=100", "--no-merges", ...(shallow ? ["--min-parents=1"] : []), ref, "--"]
  const commits = git(["rev-list", "--count", ...range])
    .toString()
    .trim()
  if (shallow && commits === "0") throw new Error("浅いクローンで比較できる親コミットがありません。履歴を取得してから実行してください。")
  const files = git(["log", "--format=", "--name-only", "-z", "--no-renames", ...range])
    .toString()
    .split("\0")
    .filter(Boolean)
  const counts = new Map<string, number>()
  for (const path of files) add(counts, path)
  if (!counts.size) throw new Error("ファイルの変更履歴がありません")
  const top = ranked(counts).slice(0, 12)
  return [
    "# 変更が集中したファイル",
    "直近のコミットで繰り返し変わったファイルから、変更の理由を調べる候補を探せます。頻度だけでは不具合の多さや修正の必要性は分かりません。",
    block("stats", [counts.size + "件 | 変更したパス", commits + "件 | 対象コミット"]),
    "## 変更回数の上位",
    table(
      ["パス", "変更したコミット数"],
      top.map(([name, n]) => [label(name), n]),
    ),
    "マージを除く直近最大100コミットを対象に、1コミットにつき同じパスを1回数えます。削除を含み、改名の前後は別のパスとして扱います。",
  ]
}
