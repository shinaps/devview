import { WidthProbe } from "../components/WidthProbe"
import type { Journey as JourneyData } from "@shinaps/devview-schema"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { UserRound } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"
import { Markdown } from "../components/Markdown"
import { FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { useSpecData } from "../lib/store"
import { cn } from "../lib/utils"
import { HScroll, inlineChipWidth, panelClass } from "../components/parts"
import { orphanFreeWidth } from "../lib/boxGraph"
import { LaneAttach } from "./LaneAttach"

/**
 * 満足度の名前(読み上げとツールチップ)。満足度は点の高さと数で読めるので、顔のアイコンや段階ごとの色は付けない
 * (顔は絵文字に近い飾りになり、緑・琥珀はほかの表現の「新規・変更」と同じ色で意味が紛れる)。
 * どこで落ちるかを最初に見せるため、不満(3 より下)の谷の点だけを障害の赤にする
 */
const SCORE_LABEL = { 5: "とても満足", 4: "満足", 3: "ふつう", 2: "不満", 1: "とても不満" } as const
/** 満足度の線を描く帯の高さと、上下の余白(点と数が帯の縁で切れないように) */
const TRACK = rem(9)
const PAD = rem(1.25)
const yOf = (score: number) => PAD + ((5 - score) / 4) * (TRACK - 2 * PAD)
/** 1つの行動の列の幅の下限。点と数(約 3rem)が入る幅。列の合計が枠より広くなる数の行動は、縮めずに横にスクロールさせる */
const COL_MIN = rem(3.5)

/** 関わる人。枠の札にすると全部の行動に同じ札が並んで重く見えるので、人のアイコンと薄い字だけにする */
function Actor({ name }: { name: string }) {
  return (
    <span data-journey-actor className="inline-flex items-center gap-0.5 text-fine font-medium text-muted-foreground">
      <UserRound aria-hidden="true" className="size-3 flex-none" />
      {name}
    </span>
  )
}

/** 行動の文の書き方(列の幅を確かめるときも同じ書き方で折り返す) */
const STEP_TEXT = "text-sm leading-snug"

/** 列の間(gap-x-2) */
const GAP = rem(0.5)

/**
 * 行動の列の幅(px)。どの列も L 行以内に収まる幅で、合計が枠に入るいちばん小さい L を選び、各列を「その行数で字が均等に並ぶ幅」にする
 * (同じ幅や単純な比例では、長い文は何行にも折れ、折り返しの最後の1字だけが次の行に残る)。余った幅は、行数を減らせる列に回す。
 * 列の下限の合計が枠より広いときは下限のまま(枠の中で横にスクロールする)
 */
function stepWidths(texts: string[], mins: number[], avail: number, chip: (id: string) => number): number[] {
  // 要素へのチップ([[id]])は折れない1つの塊で、名前ではなく表示名とアイコン・枠で描かれる。描くチップと同じ幅で見込む
  //(固定の幅で見込むと実際のチップより狭く、文の最後の1字だけが次の行に残る)
  const ids = texts.map((t) => [...t.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1]))
  const plain = texts.map((t) => t.replace(/\[\[[^\]]+\]\]/g, ""))
  // 字数は「全角の字いくつ分か」で数え、チップはその幅の字数として数える
  const chipW = ids.map((xs) => xs.reduce((a, id) => a + chip(id), 0))
  const chars = plain.map((t, i) => Math.max(1, [...t].length + Math.round(chipW[i] / FONT.sm)))
  const tw = plain.map((t, i) => textWidth(t, FONT.sm, 400) + chipW[i])
  const cw = tw.map((w, i) => w / chars[i])
  const sum = (ws: number[]) => ws.reduce((a, b) => a + b, 0)
  if (sum(mins) >= avail) return mins
  /** lines 行に収める幅。1行の字数を均等にし、最後の行が1字だけになる字数は1つ増やす */
  const width = (i: number, lines: number, strict = true) => {
    // 下限の幅が広ければ、その幅に入る字数で並ぶ
    let c = Math.max(Math.ceil(chars[i] / Math.max(1, lines)), Math.floor(mins[i] / cw[i]))
    const n = Math.ceil(chars[i] / c)
    if (strict && n > 1 && chars[i] - (n - 1) * c === 1) c++
    return Math.max(mins[i], Math.ceil(c * cw[i] + cw[i] * 0.5))
  }
  // 1字だけ残さない幅で入らなければ(下限の広い列が多いとき)、残してでも枠に収める(最後の段階を見せるほうを先にする)
  const most = Math.max(...chars)
  const fits = (L: number, strict: boolean) => sum(chars.map((_, i) => width(i, L, strict))) <= avail
  const strict = fits(most, true)
  let L = 1
  while (L < most && !fits(L, strict)) L++
  const lines = chars.map(() => L)
  const ws = lines.map((l, i) => width(i, l, strict))
  // 収めるために1字残した列は、余った幅で残さない幅にする
  if (!strict)
    ws.forEach((w, i) => {
      const next = width(i, lines[i], true)
      if (next - w <= avail - sum(ws)) ws[i] = next
    })
  // 余った幅で、行の多い列から1行ずつ減らす
  for (let moved = true; moved;) {
    moved = false
    const left = avail - sum(ws)
    const order = ws.map((_, i) => i).sort((a, b) => lines[b] - lines[a])
    for (const i of order) {
      if (lines[i] <= 1) continue
      const next = width(i, lines[i] - 1, strict)
      if (next - ws[i] > left) continue
      lines[i]--
      ws[i] = next
      moved = true
      break
    }
  }
  return ws
}

/**
 * ユーザージャーニー(```journey)。行動を左から右へ時間の順に並べ、段階(section)ごとに上に帯を付ける。
 * 満足度は顔の印と、それをつなぐ線で見せる(どこで気持ちが落ちるかを線の谷で読む)。行動の下に、関わる人を出す(どの行動も同じ人なら、枠の上に1度だけ)
 */
export function Journey({ journey }: { journey: JourneyData }) {
  useFontsVersion()
  const { model } = useSpecData()
  const steps = journey.steps
  // 谷(いちばん低い満足度)。不満の谷の点だけを赤にする
  const low = Math.min(...steps.map((s) => s.score))
  const n = steps.length
  const grid = useRef<HTMLDivElement>(null)
  const [W, setWidth] = useState(760)
  // 行動の列の中心(px、格子の左端から)。列の幅は文の長さで違うので、描いたあとに測って顔と線を列の真ん中に置く
  const [xs, setXs] = useState<number[]>([])
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const measure = () => {
      const left = el.getBoundingClientRect().left
      const next = [...el.querySelectorAll<HTMLElement>("[data-journey-step]")].map((c) => {
        const b = c.getBoundingClientRect()
        return Math.round((b.left + b.right) / 2 - left)
      })
      setXs((p) => (p.length === next.length && p.every((v, i) => v === next[i]) ? p : next))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [journey, W])
  // 段階ごとに、続いている行動の列の範囲
  const sections: { name: string; from: number; to: number }[] = []
  steps.forEach((s, i) => {
    const last = sections.at(-1)
    if (last && last.name === s.section) last.to = i + 1
    else sections.push({ name: s.section, from: i, to: i + 1 })
  })
  // 列の下限は顔の印と、いちばん長い人の名前が入る幅。余った幅は列の間に均等に置く(列を広げると折り返しの位置が変わり、1字だけ残る行が戻る)
  const mins = steps.map((s) => Math.ceil(Math.max(COL_MIN, ...s.actors.map((a) => textWidth(a, FONT.fine, 500) + rem(1) + rem(0.125)))))
  const chip = (id: string) => inlineChipWidth(model, id)
  const avail = W - GAP * (n - 1)
  const ws = stepWidths(
    steps.map((s) => s.text),
    mins,
    avail,
    chip,
  )
  // 字数の平均から決めた幅では、折れない塊のチップの位置しだいで最後の1字が次の行に残ることがある。実際に折り返して確かめ、
  // 残るなら余った幅の中で1行少なく収まる所まで広げる(チップは同じ幅の折れない箱に置き換えて測る)
  let spare = avail - ws.reduce((a, b) => a + b, 0)
  steps.forEach((s, i) => {
    const fill = (el: HTMLElement) => {
      for (const part of s.text.split(/(\[\[[^\]]+\]\])/)) {
        const id = part.match(/^\[\[([^\]]+)\]\]$/)?.[1]
        if (!id) el.append(part)
        else el.append(Object.assign(document.createElement("span"), { style: `display:inline-block;width:${chip(id)}px;height:1em` }))
      }
    }
    const w = orphanFreeWidth(fill, ws[i], STEP_TEXT, ws[i] + Math.max(0, spare))
    spare -= w - ws[i]
    ws[i] = w
  })
  const cols = { gridTemplateColumns: ws.map((w) => `${w}px`).join(" ") }
  // どの行動も同じ人だけが関わるなら、人は枠の上に1度だけ書く(全部の列に同じ名前を並べても、何も足さない)
  const key = (a: string[]) => [...a].sort().join("\n")
  const shared = n > 1 && steps[0].actors.length > 0 && steps.every((s) => key(s.actors) === key(steps[0].actors))
  return (
    <figure data-journey className={cn(panelClass, "px-4 py-3")}>
      <WidthProbe onWidth={setWidth} />
      <FigureBar className={FIGURE_BAR} />
      {shared && (
        <div data-journey-actors className="mb-2 flex flex-wrap gap-x-2">
          {steps[0].actors.map((a) => (
            <Actor key={a} name={a} />
          ))}
        </div>
      )}
      {/* 行動が多くて列の下限の合計が枠より広いときは、縮めずに横に送る(送れることは HScroll のボタンで示す) */}
      <HScroll>
        <div ref={grid} className="grid justify-between gap-x-2 text-sm" style={cols}>
          {sections.map((s, k) => (
            // 段階は、またぐ列いっぱいの帯で見せる(片側の色の縦線で目印にすると、生成 AI の UI に典型的な形になる)。
            // 帯はどれも同じ薄い灰の地にし、段階の境目は帯の間の空きで示す(段階の順で色を変えても意味がなく、緑・琥珀は新規・変更と紛れる)
            <div key={k} data-journey-section className="rounded-md bg-soft px-2.5 py-1 font-semibold text-ink" style={{ gridColumn: `${s.from + 1} / ${s.to + 1}` }}>
              {s.name || " "}
            </div>
          ))}
          <div className="relative" style={{ gridColumn: `1 / ${n + 1}`, height: TRACK }}>
            {/* 1〜5 の目盛りの線(3 は真ん中なので少し濃く) */}
            {[5, 4, 3, 2, 1].map((v) => (
              <span key={v} aria-hidden="true" className={cn("absolute inset-x-0 h-px", v === 3 ? "bg-line-2" : "bg-grid")} style={{ top: yOf(v) }} />
            ))}
            {xs.length === n && (
              <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
                <polyline
                  data-journey-line
                  points={steps.map((s, i) => `${xs[i]},${yOf(s.score)}`).join(" ")}
                  fill="none"
                  stroke="var(--color-ink)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                />
              </svg>
            )}
            {steps.map((s, i) => {
              // 小数(調査の平均)の名前は、いちばん近い段の名前にする
              const label = SCORE_LABEL[Math.round(s.score) as keyof typeof SCORE_LABEL]
              const valley = s.score < 3 && s.score === low
              // 点を線の上の値の位置に置き、数はその右に添える(数を含めて真ん中に寄せると、点が線の頂点からずれる)
              return (
                <span
                  key={i}
                  data-journey-face={s.score}
                  role="img"
                  aria-label={`${s.score} ${label}`}
                  title={label}
                  className={cn("absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel", valley ? "bg-err" : "bg-ink")}
                  style={{ left: xs[i] ?? `${((i + 0.5) / n) * 100}%`, top: yOf(s.score) }}
                >
                  <span
                    aria-hidden="true"
                    className={cn("absolute top-1/2 left-full ml-1 -translate-y-1/2 rounded-sm bg-panel px-0.5 font-semibold tabular-nums", valley ? "text-err" : "text-ink")}
                  >
                    {s.score}
                  </span>
                </span>
              )
            })}
          </div>
          {steps.map((s, i) => (
            <div key={i} data-journey-step className="border-t border-line pt-2 leading-snug" style={{ gridColumn: i + 1 }}>
              <div data-journey-text className={STEP_TEXT}>
                <Markdown text={s.text} inline />
              </div>
              <LaneAttach ids={s.attach} />
              {!shared && s.actors.length > 0 && (
                <div data-journey-actors className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5">
                  {s.actors.map((a) => (
                    <Actor key={a} name={a} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </HScroll>
    </figure>
  )
}
