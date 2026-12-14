import { PLAIN_NUMBER, takeBarColor, type SeriesColor } from "./basics.ts"
import { dayValue } from "./lanes.ts"

export type CalendarEvent = { href?: string; line: number; start: number; end: number; title: string; time?: string; color?: SeriesColor; value?: number }
export type CalendarMode = "month" | "week" | "heatmap"

export function parseCalendar(body: string[], words: string[], line: number) {
  const issues: { path: string; message: string }[] = []
  function error(message: string, offset = 0) {
    issues.push({ path: `文書 ${line + offset} 行目`, message })
  }
  const args = [...words]
  const mode: CalendarMode = args[0] === "week" || args[0] === "heatmap" ? args[0] : "month"
  if (args[0] === mode) args.shift()
  const focus = args.length ? dayValue(args[0]) : undefined
  if (args.length > 1 || (focus !== undefined && !Number.isFinite(focus))) error("calendar の後には month / week / heatmap と、最初に表示する日付（2026-12-01）を指定できます")
  const events: CalendarEvent[] = []
  const dates = new Set<number>()
  let unit = ""
  body.forEach((raw, i) => {
    const row = raw.trim()
    if (!row) return
    const metric = /^unit\s+(.+)$/.exec(row)
    if (metric) {
      if (unit || events.length) error("unit は先頭に一度だけ指定してください", i + 1)
      else unit = metric[1].trim()
      return
    }
    const cells = row.split("|").map((x) => x.trim())
    const { color, colorWarning } = takeBarColor(cells, 2)
    if (colorWarning) error(colorWarning, i + 1)
    const [when, title] = cells
    const match = /^(\d{4}-\d\d-\d\d)(?:\.\.(\d{4}-\d\d-\d\d)|\s+((?:[01]\d|2[0-3]):[0-5]\d)(?:-((?:[01]\d|2[0-3]):[0-5]\d))?)?$/.exec(when)
    const start = dayValue(match?.[1] ?? "")
    const end = match?.[2] ? dayValue(match[2]) : start
    if (!match || !Number.isFinite(start) || !Number.isFinite(end) || end < start || (match[4] && match[4] <= match[3]) || cells.length !== 2 || !title) {
      error("実在する日付と内容を「2026-12-01 | 公開」の形で書いてください。期間や時刻は開始から終了の順にします", i + 1)
      return
    }
    if (unit) {
      const value = Number(title)
      if (match[2] || match[3] || color || dates.has(start) || !PLAIN_NUMBER.test(title) || !Number.isFinite(value) || value < 0) {
        error("日別の値は「2026-12-01 | 3」の形で、日ごとに一つの0以上の数を書いてください", i + 1)
        return
      }
      dates.add(start)
      events.push({ line: line + i + 1, start, end, title: title + unit, value })
    } else {
      const time = match[4] ? `${match[3]}–${match[4]}` : match[3]
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(title)
      if (link && !/^(?:https:\/\/|#|[\w.-]+\.md(?:#|$))/.test(link[2])) error("予定のリンクは文書内のページか HTTPS を指定してください", i + 1)
      events.push({ line: line + i + 1, start, end, title: link?.[1] ?? title, href: link?.[2], time, color })
    }
  })
  if (!events.length && !issues.length) error("カレンダーに日付と内容を1行以上書いてください")
  events.sort((a, b) => a.start - b.start || (a.time ?? "").localeCompare(b.time ?? "") || b.end - a.end)
  return { type: "calendar" as const, line, mode, unit, events, issues, focus: focus !== undefined && Number.isFinite(focus) ? focus : (events[0]?.start ?? 0) }
}
