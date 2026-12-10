import { TIMING_DIGITAL, timingHigh, timingRange, timingSegments, type Timing as TimingData } from "@shinaps/devview-schema"
import { useMemo, useRef } from "react"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { HScroll } from "../components/parts"
import { LANE_COLORS, useBoxWidth } from "./laneKit"

/** レーン1本の高さ。名前は2行まで折り返して入る高さにする(行の高さを決めておき、左の名前と右の波をそろえる) */
const LANE_H = rem(3)
/** 波の上下の余白 */
const WAVE_PAD = rem(0.625)
/** 状態の六角形の左右の斜めの幅 */
const SLANT = rem(0.375)
const AXIS_H = rem(1.75)
const NOTE_H = rem(1.5)
const LABEL_MAX = rem(12)

/** 目盛りを 1・2・5 の切りのよい間隔で4〜8本にする */
function ticks(lo: number, hi: number, most: number) {
  const span = hi - lo || 1
  const raw = span / Math.max(2, most)
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(6))
  return out
}

/** 時刻の目盛りの文字。時刻(09:00:05)で書いたなら時刻で、長さで書いたなら全体に合う1つの単位(ms・s・min)で */
function timeLabel(clock: boolean, span: number) {
  if (clock)
    return (t: number) => {
      const s = Math.round(t / 1000)
      const pad = (v: number) => String(v).padStart(2, "0")
      return `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}${s % 60 ? `:${pad(s % 60)}` : ""}`
    }
  const u = span >= 120000 ? { unit: "min", ms: 60000 } : span >= 2000 ? { unit: "s", ms: 1000 } : { unit: "ms", ms: 1 }
  return (t: number) => `${+(t / u.ms).toFixed(3)}${u.unit}`
}

/**
 * タイミング図(```timing)。時間を横軸に、レーンごとの信号や状態の変化を描く。0/1 だけのレーンは四角い波、
 * それ以外は値ごとの六角形の帯に値の名前を入れる(PlantUML の concise と同じ見せ方)。横軸は時刻の間隔どおり。
 * 一番短い状態にも名前が入る幅を下限にし、入らなければ縮めずに横にスクロールさせる(名前を省略しない)。出来事は縦の破線
 */
export function Timing({ timing }: { timing: TimingData }) {
  useFontsVersion()
  const box = useRef<HTMLDivElement>(null)
  const W = useBoxWidth(box)
  const range = useMemo(() => timingRange(timing), [timing])
  const segs = useMemo(() => timingSegments(timing, range.to), [timing, range])
  const digital = timing.lanes.map((_, i) => segs[i].length > 0 && segs[i].every((s) => TIMING_DIGITAL.has(s.value.toLowerCase())))
  const span = range.to - range.from
  const labelW = Math.min(LABEL_MAX, Math.max(rem(5), ...timing.lanes.map((l) => textWidth(l, FONT.sm, 500) + rem(1.25))))
  // 一番狭い状態の帯に、その名前が入る1msあたりの幅
  const need = Math.max(0, ...segs.flatMap((ss, i) => (digital[i] ? [] : ss.map((s) => (textWidth(s.value, FONT.sm, 500) + 2 * SLANT + rem(0.75)) / Math.max(1e-9, s.to - s.from)))))
  const per = Math.max((W - labelW - rem(1)) / span, need)
  const tlW = Math.max(rem(10), Math.round(per * span))
  const x = (t: number) => (t - range.from) * per
  const clock = timing.rows.some((r) => /^\d{1,2}:\d{2}/.test(r.at.trim()))
  const label = timeLabel(clock, span)
  const ts = ticks(range.from, range.to, Math.max(2, Math.floor(tlW / rem(5))))
  // 出来事の名前は、重なる名前を下の段にずらす(左から順に、入る一番上の段へ)
  const notes = useMemo(() => {
    const ends: number[] = []
    return timing.events
      .filter((e) => !Number.isNaN(e.t))
      .map((e) => {
        const w = textWidth(e.label, FONT.sm, 400) + rem(0.5)
        const left = Math.min(Math.max(0, x(e.t) - w / 2), tlW - w)
        let row = ends.findIndex((end) => end <= left)
        if (row < 0) row = ends.push(0) - 1
        ends[row] = left + w
        return { ...e, left, w, row }
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timing, per, tlW])
  const noteRows = notes.length ? Math.max(...notes.map((n) => n.row)) + 1 : 0
  const top = noteRows * NOTE_H
  const H = top + timing.lanes.length * LANE_H + AXIS_H
  return (
    <figure ref={box} data-timing className="rounded-xl border border-line bg-panel px-4 py-3">
      <HScroll left={labelW}>
      <div className="grid text-sm" style={{ gridTemplateColumns: `${labelW}px ${tlW}px` }}>
        <div className="sticky left-0 z-10 bg-panel" style={{ paddingTop: top }}>
          {timing.lanes.map((l) => (
            <div key={l} data-timing-lane={l} className="flex items-center pr-3 leading-tight font-medium text-ink" style={{ height: LANE_H }}>
              {l}
            </div>
          ))}
        </div>
        <svg width={tlW} height={H} className="overflow-visible">
          {ts.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={top} y2={H - AXIS_H} className="stroke-grid" strokeWidth={1} />
              <text data-timing-tick x={x(t)} y={H - AXIS_H + rem(1.125)} textAnchor={t === ts[0] && x(t) < rem(1) ? "start" : "middle"} className="fill-faint text-fine tabular-nums">
                {label(t)}
              </text>
            </g>
          ))}
          {timing.lanes.map((_, i) => {
            const y0 = top + i * LANE_H
            const hi = y0 + WAVE_PAD
            const lo = y0 + LANE_H - WAVE_PAD
            const mid = (hi + lo) / 2
            const ss = segs[i]
            const color = LANE_COLORS[i % LANE_COLORS.length]
            return (
              <g key={i} data-timing-row={i}>
                <line x1={0} x2={tlW} y1={y0 + LANE_H} y2={y0 + LANE_H} className="stroke-line" strokeWidth={1} />
                {digital[i] ? (
                  <>
                    {ss.filter((s) => timingHigh(s.value)).map((s, k) => (
                      <rect key={k} x={x(s.from)} y={hi} width={x(s.to) - x(s.from)} height={lo - hi} fill={color} opacity={0.14} />
                    ))}
                    <path
                      data-timing-wave
                      d={ss.map((s, k) => `${k ? "L" : "M"}${x(s.from)},${timingHigh(s.value) ? hi : lo} H${x(s.to)}`).join(" ")}
                      fill="none"
                      stroke={color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                    />
                  </>
                ) : (
                  ss.map((s, k) => {
                    const a = x(s.from)
                    const b = x(s.to)
                    const e = Math.min(SLANT, (b - a) / 2)
                    // 同じ値には同じ色(レーンの中で、どの状態に戻ったかを色でも追えるように。名前は必ず中に書く)
                    const vi = [...new Set(ss.map((q) => q.value))].indexOf(s.value)
                    return (
                      <g key={k} data-timing-state={s.value} data-from={s.from} data-to={s.to}>
                        <polygon points={`${a},${mid} ${a + e},${hi} ${b - e},${hi} ${b},${mid} ${b - e},${lo} ${a + e},${lo}`} fill={LANE_COLORS[(i + vi) % LANE_COLORS.length]} fillOpacity={0.16} stroke="var(--color-ink)" strokeOpacity={0.55} strokeWidth={1.25} />
                        <text x={(a + b) / 2} y={mid} dominantBaseline="central" textAnchor="middle" className="fill-ink text-sm font-medium">
                          {s.value}
                        </text>
                      </g>
                    )
                  })
                )}
              </g>
            )
          })}
          {notes.map((n, k) => (
            <g key={k} data-timing-event={n.label}>
              <line x1={x(n.t)} x2={x(n.t)} y1={(n.row + 1) * NOTE_H - rem(0.25)} y2={H - AXIS_H} className="stroke-err" strokeWidth={1.5} strokeDasharray="4 3" />
              <text data-timing-note x={n.left + n.w / 2} y={n.row * NOTE_H + rem(1)} textAnchor="middle" className="fill-err text-sm font-medium">
                {n.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
      </HScroll>
    </figure>
  )
}
