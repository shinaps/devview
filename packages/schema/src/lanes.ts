/**
 * 時間とレーンの図(```gantt・```journey・```kanban・```gitgraph・```timing)の読み方と確かめ。
 * どれも1行に1つ、`|` で区切る(```timeline・```chart と同じ流儀)。まとまりの行は Mermaid と同じ `section 名前`。
 * check とビューアが同じ読み方をするよう、組み立て(日付の解決・コミットの並び)もここで行う。
 * 長さは時系列グラフと同じ読み方(dur)。ガントの日付だけは YYYY-MM-DD に限る(dayValue の説明)
 */
import { dur, timeValue } from "./index.js"

/** 「section 名前」の行。ガント・ジャーニー・かんばんで共通のまとまりの書き方 */
const SECTION = /^section\s+(.+)$/i
const cellsOf = (l: string) => l.split("|").map((x) => x.trim())
/**
 * 行のセルから「attach V-1, V-2」のセルを抜き出す(データの手順・部品の attach と同じ語)。どの位置に書いてもよく、
 * 残りのセルは書いた順のまま(ほかの欄を空にしなくても、行の終わりに足すだけで添付できるように)
 */
const ATTACH_CELL = /^attach\s+(.+)$/i
function splitAttach(cells: string[]): { cells: string[]; attach: string[] } {
  const attach = cells.flatMap((c) => ATTACH_CELL.exec(c)?.[1].split(/[\s,、]+/).filter(Boolean) ?? [])
  return { cells: cells.filter((c) => !ATTACH_CELL.test(c)), attach }
}
const DAY = 86400000

/** 文書の行の位置の付いた注意。path は check と同じ「文書 N 行目」 */
export type LaneWarning = { path: string; message: string; error?: boolean }

// ---- ガントチャート ----

/** 作業の状態。色だけでなく、棒の形と印で見分ける(済みは塗りと ✓、作業中は途中まで塗り、未着手は枠だけ、遅れは赤と !) */
export type GanttStatus = "done" | "active" | "todo" | "late"
/**
 * 状態の言葉。表のセルのピルと同じ「済み・作業中・未着手」に「遅れ」を足し、Mermaid の done・active・crit も読む
 * (書き手が表で覚えた言葉のまま書けるように)
 */
export const GANTT_STATUS: Record<string, GanttStatus> = { 済み: "done", 完了: "done", done: "done", 作業中: "active", 進行中: "active", active: "active", 未着手: "todo", todo: "todo", 遅れ: "late", crit: "late", late: "late" }
export type GanttTask = {
  name: string
  section: string
  /** 開始に書いた日付(after のときは空) */
  start: string
  /** 「after 名前, 名前」の名前。どれもが終わってから始める */
  after: string[]
  /** 期間(3d・2w・3日・2週)か終了日(その日を含む)。マイルストーンは空 */
  end: string
  assignee: string
  status: GanttStatus
  /** 状態の欄に書いたが読めなかった言葉 */
  badStatus?: string
  milestone: boolean
  /** 添付する図(view)の ID。「attach V-1」のセルに書く */
  attach: string[]
  /** 中身の何行目か(0 から) */
  k: number
}
export type Gantt = { tasks: GanttTask[]; today?: string; todayK?: number; bad: number[] }

/** 期間を日数で。d・日・w・週(間) を読む。読めなければ null */
export function ganttDays(t: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*(d|日|w|週間?)$/i.exec(t.trim())
  if (!m) return null
  return Number(m[1]) * (/^(w|週)/i.test(m[2]) ? 7 : 1)
}
/**
 * ガントの日付を読む。YYYY-MM-DD だけ(ない日の 2026-02-30 も読まない)。
 * 年のない「12/05」を時系列グラフと同じく 2000 年に読むと、ほかの行の 2026 年と並べて軸が 26 年に伸び、
 * 今日の線も軸の外に出て黙って消える。計画は年をまたぐので、年を省いた書き方は受けずに check で直させる
 */
export function dayValue(t: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.trim())
  if (!m) return NaN
  const v = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(v).getUTCDate() === Number(m[3]) ? v : NaN
}
/** 読めない日付を知らせる文に添える、正しい書き方 */
const DAY_HINT = "日付は 2026-12-01 のように 年-月-日 を4桁・2桁・2桁で書きます"

/**
 * ガントの中身。`名前 | 開始 | 期間か終了 | 担当 | 状態`、`◆ 名前 | 日付`(か `milestone 名前 | 日付`)、`section 名前`、`today 日付`。
 * 開始は日付か `after 名前`(前の作業が終わった次の日から)
 */
export function parseGantt(body: string[]): Gantt {
  const g: Gantt = { tasks: [], bad: [] }
  let section = ""
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    const sec = SECTION.exec(l)
    if (sec) return void (section = sec[1].trim())
    const today = /^(?:today|今日)\s*\|?\s*(.+)$/i.exec(l)
    if (today) {
      g.today = today[1].trim()
      g.todayK = k
      return
    }
    const ms = /^(?:◆|milestone\s+)\s*(.*)$/i.exec(l)
    const { cells, attach } = splitAttach(cellsOf(ms ? ms[1] : l))
    const [name = "", start = "", end = "", assignee = "", status = ""] = cells
    if (!name || !start) return void g.bad.push(k)
    const after = /^after\s+(.+)$/i.exec(start)
    const st = GANTT_STATUS[status.toLowerCase()] ?? GANTT_STATUS[status]
    g.tasks.push({
      name,
      section,
      start: after ? "" : start,
      after: after ? after[1].split(/[,、]/).map((x) => x.trim()).filter(Boolean) : [],
      end: ms ? "" : end,
      assignee,
      status: st ?? "todo",
      ...(status && !st ? { badStatus: status } : {}),
      milestone: !!ms,
      attach,
      k,
    })
  })
  return g
}

/** 作業の日付を解決したもの。from は始まりの日の0時、to は終わりの次の日の0時(ミリ秒)。マイルストーンは from = to */
export type GanttSpan = { from: number; to: number }
/**
 * 作業の始まりと終わりを決める。after の前の作業から順に解決し、解決できない作業(読めない日付・ない名前・循環)は null。
 * problems は check が知らせる文(作業の中身の行番号つき)
 */
export function ganttSchedule(g: Gantt): { spans: (GanttSpan | null)[]; today: number | null; problems: { k: number; message: string; error?: boolean }[] } {
  const problems: { k: number; message: string; error?: boolean }[] = []
  const byName = new Map<string, number>()
  g.tasks.forEach((t, i) => (byName.has(t.name) ? problems.push({ k: t.k, message: `作業の名前「${t.name}」が2つあります。after で指せるよう、名前を分けてください` }) : byName.set(t.name, i)))
  const spans: (GanttSpan | null | undefined)[] = g.tasks.map(() => undefined)
  const visiting = new Set<number>()
  const solve = (i: number): GanttSpan | null => {
    if (spans[i] !== undefined) return spans[i]!
    const t = g.tasks[i]
    if (visiting.has(i)) {
      problems.push({ k: t.k, message: `「${t.name}」の after が、回りまわって自分を指しています` })
      return (spans[i] = null)
    }
    visiting.add(i)
    let from: number
    if (t.after.length) {
      const ends = t.after.map((n) => {
        const j = byName.get(n)
        if (j === undefined) problems.push({ k: t.k, message: `after の「${n}」という作業がありません(書けるのは、この囲みの作業の名前)` })
        return j === undefined ? null : solve(j)
      })
      from = ends.some((e) => !e) ? NaN : Math.max(...ends.map((e) => e!.to))
    } else {
      from = dayValue(t.start)
      if (Number.isNaN(from)) problems.push({ k: t.k, error: true, message: `「${t.name}」の開始「${t.start}」が読めません。${DAY_HINT}(前の作業の後なら after 作業の名前)` })
    }
    visiting.delete(i)
    if (Number.isNaN(from)) return (spans[i] = null)
    if (t.milestone) return (spans[i] = { from, to: from })
    const days = ganttDays(t.end)
    const endDay = days === null ? dayValue(t.end) : NaN
    if (days === null && Number.isNaN(endDay)) {
      problems.push({ k: t.k, error: true, message: `「${t.name}」の期間か終了「${t.end}」が読めません。期間は 3d・2w・3日・2週、終わりの${DAY_HINT}` })
      return (spans[i] = null)
    }
    const to = days !== null ? from + days * DAY : endDay + DAY
    if (to <= from) {
      problems.push({ k: t.k, message: `「${t.name}」の終わり(${t.end})が始まりより前です` })
      return (spans[i] = null)
    }
    return (spans[i] = { from, to })
  }
  g.tasks.forEach((_, i) => solve(i))
  const today = g.today ? dayValue(g.today) : null
  if (g.today && Number.isNaN(today)) problems.push({ k: g.todayK ?? 0, error: true, message: `今日の日付「${g.today}」が読めません。${DAY_HINT}` })
  return { spans: spans.map((s) => s ?? null), today: today === null || Number.isNaN(today) ? null : today, problems }
}

/**
 * 画面に出す状態。今日の線を書いたときは、済みでないのに終わりの日が今日より前の作業も遅れにする
 * (書き手が状態を直し忘れても、計画からずれた所が見えるように)
 */
export const ganttShown = (t: GanttTask, s: GanttSpan | null, today: number | null): GanttStatus =>
  t.status !== "done" && !t.milestone && s && today !== null && s.to <= today ? "late" : t.status

// ---- ユーザージャーニー ----

export type JourneyStep = { text: string; section: string; score: number; actors: string[]; attach: string[]; k: number }
export type Journey = { steps: JourneyStep[]; bad: number[] }

/** `section 段階` と `行動 | 満足度(1〜5) | 人, 人` の行 */
export function parseJourney(body: string[]): Journey {
  const j: Journey = { steps: [], bad: [] }
  let section = ""
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    const sec = SECTION.exec(l)
    if (sec) return void (section = sec[1].trim())
    const { cells, attach } = splitAttach(cellsOf(l))
    const [text = "", score = "", actors = ""] = cells
    const v = Number(score)
    if (!text || !Number.isInteger(v) || v < 1 || v > 5) return void j.bad.push(k)
    j.steps.push({ text, section, score: v, actors: actors.split(/[,、]/).map((x) => x.trim()).filter(Boolean), attach, k })
  })
  return j
}

// ---- かんばん ----

/** 優先度の段(大きいほど高い)。Mermaid の Very High・High・Low・Very Low と、日本語の言葉を読む */
export const KANBAN_PRIORITY: Record<string, number> = { 最高: 4, "very high": 4, highest: 4, 高: 3, high: 3, 中: 2, medium: 2, 低: 1, low: 1, 最低: 0, "very low": 0, lowest: 0 }
export type KanbanCard = { title: string; assignee: string; priority?: number; priorityText: string; id: string; attach: string[]; k: number }
export type Kanban = { columns: { name: string; cards: KanbanCard[] }[]; bad: number[]; badPriority: number[] }

/** `section 列(状態)` と `題 | 担当 | 優先度 | ID` の行 */
export function parseKanban(body: string[]): Kanban {
  const b: Kanban = { columns: [], bad: [], badPriority: [] }
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    const sec = SECTION.exec(l)
    if (sec) return void b.columns.push({ name: sec[1].trim(), cards: [] })
    const { cells, attach } = splitAttach(cellsOf(l))
    const [title = "", assignee = "", pr = "", id = ""] = cells
    const col = b.columns.at(-1)
    if (!title || !col) return void b.bad.push(k)
    const priority = pr ? KANBAN_PRIORITY[pr.toLowerCase()] : undefined
    if (pr && priority === undefined) b.badPriority.push(k)
    col.cards.push({ title, assignee, ...(priority !== undefined ? { priority } : {}), priorityText: pr, id, attach, k })
  })
  return b
}

// ---- Git のブランチ図 ----

export type GitOp = { op: "commit" | "branch" | "checkout" | "merge" | "cherry-pick" | "tag"; arg: string; tag: string; k: number }
export type GitCommit = {
  /** 1行目の説明(なければ空) */
  text: string
  branch: string
  /** 親のコミットの番号(マージは [取り込んだ先, 取り込んだ元]) */
  parents: number[]
  kind: "commit" | "merge" | "cherry-pick"
  tags: string[]
  /** マージの元のブランチ・cherry-pick の元のコミットの番号 */
  from?: string
  source?: number
}
export type GitGraph = { ops: GitOp[]; bad: number[] }
/** 最初のブランチの名前(Mermaid と同じ) */
export const GIT_MAIN = "main"

/** Mermaid の gitGraph と同じ語を1行に1つ: `commit 説明 | タグ`・`branch 名前`・`checkout 名前`・`merge 名前 | タグ`・`cherry-pick 説明 | タグ`・`tag 名前` */
export function parseGitGraph(body: string[]): GitGraph {
  const g: GitGraph = { ops: [], bad: [] }
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    const m = /^(commit|branch|checkout|switch|merge|cherry-pick|tag)\b\s*(.*)$/i.exec(l)
    if (!m) return void g.bad.push(k)
    const [arg = "", tag = ""] = cellsOf(m[2])
    const op = m[1].toLowerCase() === "switch" ? "checkout" : (m[1].toLowerCase() as GitOp["op"])
    if (op !== "commit" && !arg) return void g.bad.push(k)
    g.ops.push({ op, arg, tag, k })
  })
  return g
}

/** 操作を順にたどってコミットの並びにする。branches はできた順(左のレーンから)。たどれない操作は problems に入れて飛ばす */
export function gitCommits(g: GitGraph): { commits: GitCommit[]; branches: string[]; problems: { k: number; message: string }[] } {
  const commits: GitCommit[] = []
  const heads = new Map<string, number | null>([[GIT_MAIN, null]])
  const problems: { k: number; message: string }[] = []
  let cur = GIT_MAIN
  const add = (c: GitCommit, tag: string) => {
    commits.push({ ...c, tags: tag ? [tag] : [] })
    heads.set(cur, commits.length - 1)
  }
  /** あるコミットから親をたどって届くコミット */
  const reach = (i: number | null | undefined) => {
    const out = new Set<number>()
    const stack = i === null || i === undefined ? [] : [i]
    while (stack.length) {
      const x = stack.pop()!
      if (out.has(x)) continue
      out.add(x)
      stack.push(...commits[x].parents)
    }
    return out
  }
  for (const o of g.ops) {
    const head = heads.get(cur) ?? null
    if (o.op === "commit") add({ text: o.arg, branch: cur, parents: head === null ? [] : [head], kind: "commit", tags: [] }, o.tag)
    else if (o.op === "branch") {
      if (heads.has(o.arg)) problems.push({ k: o.k, message: `ブランチ「${o.arg}」はもうあります(移るなら checkout ${o.arg})` })
      else heads.set(o.arg, head)
      cur = o.arg
    } else if (o.op === "checkout") {
      if (heads.has(o.arg)) cur = o.arg
      else problems.push({ k: o.k, message: `ブランチ「${o.arg}」がありません(先に branch ${o.arg} で作ってください)` })
    } else if (o.op === "merge") {
      const src = heads.get(o.arg)
      if (o.arg === cur) problems.push({ k: o.k, message: `「${cur}」に自分自身をマージしています(取り込み先に checkout してから merge ${o.arg})` })
      else if (!heads.has(o.arg)) problems.push({ k: o.k, message: `マージするブランチ「${o.arg}」がありません` })
      else if (src === null || src === undefined || reach(head).has(src)) problems.push({ k: o.k, message: `「${o.arg}」には「${cur}」にまだない コミットがありません` })
      else add({ text: "", branch: cur, parents: head === null ? [src] : [head, src], kind: "merge", tags: [], from: o.arg }, o.tag)
    } else if (o.op === "cherry-pick") {
      const src = commits.reduce((at, c, i) => (c.text === o.arg && c.kind !== "cherry-pick" ? i : at), -1)
      if (src < 0) problems.push({ k: o.k, message: `cherry-pick する「${o.arg}」というコミットがありません(commit の説明をそのまま書きます)` })
      else if (reach(head).has(src)) problems.push({ k: o.k, message: `「${o.arg}」はもう「${cur}」にあります。cherry-pick はほかのブランチのコミットに使います` })
      else add({ text: o.arg, branch: cur, parents: head === null ? [] : [head], kind: "cherry-pick", tags: [], source: src }, o.tag)
    } else if (head === null) problems.push({ k: o.k, message: `「${cur}」にまだコミットがないので、タグ「${o.arg}」を付けられません` })
    else commits[head].tags.push(o.arg)
  }
  // 使われないブランチ(コミットのないもの)はレーンにしない
  const branches = [...heads.keys()].filter((b) => commits.some((c) => c.branch === b))
  return { commits, branches, problems }
}

// ---- タイミング図 ----

export type Timing = {
  /** 見出しの1列目(時刻の列の名前)と、レーンの名前 */
  x: string
  lanes: string[]
  /** 行ごとの時刻(ミリ秒。読めなければ NaN)と、レーンごとの値(空は変わらない) */
  rows: { at: string; t: number; values: string[]; k: number }[]
  events: { at: string; t: number; label: string; k: number }[]
  bad: number[]
}
/** 0/1 の信号として描く値(この値だけのレーンは、四角い波で描く) */
export const TIMING_DIGITAL = new Set(["0", "1", "high", "low", "h", "l"])
export const timingHigh = (v: string) => ["1", "high", "h"].includes(v.toLowerCase())

/** 時刻を読む。長さ(120ms・1.5s・2min・単位なしは ms)か、時刻(09:00:05)か日付 */
function timingTime(t: string): number {
  const d = dur(t)
  if (d !== null) return d
  const v = timeValue(t)
  // 時:分(:秒)は秒で返るので、ミリ秒にそろえる
  return /^\d{1,2}:\d{2}(:\d{2})?$/.test(t.trim()) ? v * 1000 : v
}

/**
 * タイミング図の中身。時系列グラフと同じ表の形: 見出し `時刻 | レーン | レーン`、続けて `時刻 | 値 | 値`
 * (空のセルは変わらない)。`@ 時刻 | 出来事` で縦線
 */
export function parseTiming(body: string[]): Timing {
  const tm: Timing = { x: "", lanes: [], rows: [], events: [], bad: [] }
  let head = false
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    const cells = cellsOf(l.replace(/^@\s*/, ""))
    if (l.startsWith("@")) tm.events.push({ at: cells[0], t: timingTime(cells[0]), label: cells[1] ?? "", k })
    else if (!head) {
      head = true
      tm.x = cells[0]
      tm.lanes = cells.slice(1)
    } else {
      const t = timingTime(cells[0])
      if (Number.isNaN(t) || cells.length > tm.lanes.length + 1) tm.bad.push(k)
      tm.rows.push({ at: cells[0], t, values: tm.lanes.map((_, i) => cells[i + 1] ?? ""), k })
    }
  })
  return tm
}

/** レーンごとの、値の続く区間(始まり・終わりはミリ秒)。終わりは次に値が変わる時刻か、図の終わり */
export function timingSegments(tm: Timing, end: number): { value: string; from: number; to: number }[][] {
  return tm.lanes.map((_, i) => {
    const out: { value: string; from: number; to: number }[] = []
    for (const r of tm.rows) {
      const v = r.values[i]
      if (!v || Number.isNaN(r.t)) continue
      const last = out.at(-1)
      if (last && last.value === v) continue
      if (last) last.to = r.t
      out.push({ value: v, from: r.t, to: end })
    }
    return out
  })
}

/**
 * 図の時間の範囲。終わりは、最後の行の状態が見えるよう、全体の長さの15%だけ先まで(出来事がもっと後ならそこまで)
 * (最後の行の時刻で切ると、最後に変わった状態の幅が 0 になる)
 */
export function timingRange(tm: Timing): { from: number; to: number } {
  const ts = tm.rows.map((r) => r.t).filter((t) => !Number.isNaN(t))
  if (!ts.length) return { from: 0, to: 1 }
  const from = Math.min(...ts)
  const last = Math.max(...ts)
  const tail = Math.max((last - from) * 0.15, 1)
  return { from, to: Math.max(last + tail, ...tm.events.map((e) => e.t).filter((t) => !Number.isNaN(t))) }
}

// ---- check ----

/** 時間とレーンの図の注意。囲みの種類ごとに、行の番号つきで返す(書き手が直す行を探さなくてよいように) */
export function laneWarnings(b: LaneBlock): LaneWarning[] {
  const out: LaneWarning[] = []
  const at = `文書 ${b.line} 行目`
  const row = (k: number, message: string) => out.push({ path: `文書 ${b.line + k + 1} 行目`, message })
  if (b.type === "gantt") {
    if (!b.gantt.tasks.length) out.push({ path: at, message: "```gantt の中に「名前 | 開始 | 期間か終了 | 担当 | 状態」の行を書いてください" })
    b.gantt.bad.forEach((k) => row(k, "ガントの行は「名前 | 開始 | 期間か終了 | 担当 | 状態」、マイルストーンは「◆ 名前 | 日付」、まとまりは「section 名前」、今日の線は「today 日付」の形で書いてください"))
    b.gantt.tasks.forEach((t) => {
      if (t.badStatus) row(t.k, `状態「${t.badStatus}」は読めません(書けるのは 済み / 作業中 / 未着手 / 遅れ。done / active / crit も読みます)`)
      if (t.milestone && t.end) row(t.k, `マイルストーン「${t.name}」は1日の印なので、期間「${t.end}」は描きません。期間のある作業なら ◆ を外してください`)
    })
    const sched = ganttSchedule(b.gantt)
    sched.problems.forEach((p) => out.push({ path: `文書 ${b.line + p.k + 1} 行目`, message: p.message, ...(p.error ? { error: true } : {}) }))
    // 今日の線を書くと、済みでないのに終わりの日が過ぎた作業は遅れとして描く。書き手は「作業中」と書いたので、描かれ方が違うことを知らせる
    b.gantt.tasks.forEach((t, i) => {
      const s = sched.spans[i]
      if (!s || t.status === "late" || ganttShown(t, s, sched.today) !== "late") return
      const d = new Date(s.to - DAY)
      const end = `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`
      const word = t.status === "active" ? "作業中" : "未着手"
      row(t.k, `「${t.name}」は${word}ですが、終わりの日(${end})が今日(${b.gantt.today})より前なので、遅れとして描きます。済んだなら「済み」に、延びたなら終わりの日を直してください`)
    })
  }
  if (b.type === "journey") {
    if (!b.journey.steps.length) out.push({ path: at, message: "```journey の中に「section 段階」と「行動 | 満足度(1〜5) | 人」の行を書いてください" })
    b.journey.bad.forEach((k) => row(k, "ジャーニーの行は「行動 | 満足度 | 人, 人」の形で、満足度は 1〜5 の整数で書いてください(段階は「section 名前」)"))
    // 段階のない行動は、名前のない段階の帯の下に描かれる。段階を1つも書かない囲みも同じ(どこまでが1つの段階か読めない)
    const loose = b.journey.steps.filter((s) => !s.section)
    if (loose.length) row(loose[0].k, `「${loose[0].text}」${loose.length > 1 ? `など ${loose.length} つの行動` : ""}が、どの段階(section)にも入っていません。名前のない段階として描くので、前に「section 段階の名前」の行を書いてください`)
  }
  if (b.type === "kanban") {
    if (!b.kanban.columns.length) out.push({ path: at, message: "```kanban の中に「section 列の名前」と、その下に「題 | 担当 | 優先度 | ID」の行を書いてください" })
    b.kanban.bad.forEach((k) => row(k, "かんばんのカードは「section 列の名前」の行より後に、「題 | 担当 | 優先度 | ID」の形で書いてください"))
    b.kanban.badPriority.forEach((k) => row(k, "優先度は 最高 / 高 / 中 / 低 / 最低 のどれかで書いてください(Very High・High・Medium・Low・Very Low も読みます)"))
  }
  if (b.type === "gitgraph") {
    b.git.bad.forEach((k) => row(k, "ブランチ図の行は commit 説明 | タグ・branch 名前・checkout 名前・merge 名前 | タグ・cherry-pick 説明・tag 名前 のどれかで書いてください"))
    const r = gitCommits(b.git)
    if (!r.commits.length) out.push({ path: at, message: "```gitgraph の中に commit の行を書いてください" })
    // 説明のないコミットは、点だけで文のない空の行になる(マージ・cherry-pick は何をしたかを描くので、commit だけ)
    const blank = b.git.ops.filter((o) => o.op === "commit" && !o.arg)
    if (blank.length) row(blank[0].k, `説明のない commit が ${blank.length} つあり、図では文のない空の行になります。「commit 何をしたか」と説明を書いてください`)
    r.problems.forEach((p) => row(p.k, p.message))
  }
  if (b.type === "timing") {
    const tm = b.timing
    if (!tm.lanes.length || tm.rows.length < 1) out.push({ path: at, message: "```timing の1行目に「時刻 | レーン | レーン」の見出し、続けて「時刻 | 値 | 値」の行を書いてください" })
    tm.bad.forEach((k) => row(k, "タイミング図の行は「時刻 | 値 | 値」の形で、時刻は 120ms・1.5s・09:00:05 のように、値は見出しのレーンの数までで書いてください"))
    tm.rows.forEach((r, i) => i > 0 && r.t <= tm.rows[i - 1].t && row(r.k, `時刻「${r.at}」が前の行(${tm.rows[i - 1].at})より後になっていません。行は時間の順に書いてください`))
    tm.events.forEach((e) => Number.isNaN(e.t) && row(e.k, `出来事の時刻「${e.at}」が読めません`))
    tm.lanes.forEach((name, i) => tm.rows[0] && !tm.rows[0].values[i] && out.push({ path: `文書 ${b.line + tm.rows[0].k + 1} 行目`, message: `最初の行に「${name}」の値がありません。最初の状態を書いてください(空のセルは前の値のまま)` }))
  }
  if (b.unknown.length) out.push({ path: at, message: `\`\`\`${b.type} の後ろの ${b.unknown.map((w) => `"${w}"`).join("・")} は読めません(後ろには何も書きません)` })
  return out
}

/** 文書のブロックのうち、時間とレーンの図 */
export type LaneBlock =
  | { type: "gantt"; gantt: Gantt; unknown: string[]; line: number }
  | { type: "journey"; journey: Journey; unknown: string[]; line: number }
  | { type: "kanban"; kanban: Kanban; unknown: string[]; line: number }
  | { type: "gitgraph"; git: GitGraph; unknown: string[]; line: number }
  | { type: "timing"; timing: Timing; unknown: string[]; line: number }

/** 囲みの言語が時間とレーンの図なら、そのブロック。違えば undefined */
export function parseLane(lang: string, body: string[], words: string[], line: number): LaneBlock | undefined {
  const unknown = words
  if (lang === "gantt") return { type: "gantt", gantt: parseGantt(body), unknown, line }
  if (lang === "journey") return { type: "journey", journey: parseJourney(body), unknown, line }
  if (lang === "kanban") return { type: "kanban", kanban: parseKanban(body), unknown, line }
  if (lang === "gitgraph") return { type: "gitgraph", git: parseGitGraph(body), unknown, line }
  if (lang === "timing") return { type: "timing", timing: parseTiming(body), unknown, line }
}

/**
 * 図(view)の添付(ガントの作業・ジャーニーの行動・かんばんのカード)。前後の移りのまとまりは囲みごとで、並びは書いた順
 * (段階の計画の作業の順に、段階ごとの図を前 / 次で追えるように)。path は添付を書いた行
 */
export function laneAttachments(b: LaneBlock): { group: string; path: string; attach: string[] }[] {
  const items: { attach: string[]; k: number }[] = b.type === "gantt" ? b.gantt.tasks : b.type === "journey" ? b.journey.steps : b.type === "kanban" ? b.kanban.columns.flatMap((c) => c.cards) : []
  return items.map((x) => ({ group: `文書 ${b.line} 行目`, path: `文書 ${b.line + x.k + 1} 行目`, attach: x.attach }))
}

/** 時間とレーンの図の囲みの言語 */
export const LANE_TYPES = ["gantt", "journey", "kanban", "gitgraph", "timing"] as const
export const isLane = (b: { type: string }): b is LaneBlock => (LANE_TYPES as readonly string[]).includes(b.type)
