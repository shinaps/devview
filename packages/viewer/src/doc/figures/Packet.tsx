import type { Figure } from "@shinaps/devview-schema"
import { cn } from "@/lib/utils"
import { rem } from "../../lib/measure"
import { color, FRAME, Tip, TipRow, useTip, useWidth } from "./common"

type Pk = Extract<Figure, { kind: "packet" }>

/** 行の頭のビットの番号の列の幅 */
const GUTTER = rem(2.5)

/**
 * パケット図(```packet)。1行を決まったビット数(既定は32)の升目にし、フィールドをビットの範囲の幅の箱で並べる。
 * 行をまたぐフィールドは行ごとに分けて描き、どの箱にも名前とビットの範囲を出す(続きの箱だけ見ても何のフィールドか読めるように)。
 * 狭い箱(1〜2ビットのフラグなど)は名前を縦書きにして全部の字を出す(「…」で切らない)。隣のフィールドは系列の色の淡い網で塗り分ける。
 * 指を置くと、名前・範囲・ビット数が出る
 */
export function Packet({ f }: { f: Pk }) {
  const { box, tip, show, hide } = useTip()
  const W = useWidth(box)
  const cell = (W - GUTTER) / f.bits
  const end = Math.max(...f.fields.map((x) => x.to)) + 1
  const rows = Math.ceil(end / f.bits)
  // ビットの番号は、升目が狭ければ 8 ビットごとの区切り(0・7・8・15…)だけ出す
  const every = cell < rem(1.5)
  const tick = (i: number) => !every || i % 8 === 0 || i % 8 === 7 || i === f.bits - 1
  // 空いたビット(check が知らせる)も、空きとわかるよう点線の箱で描く
  const filled = [...f.fields]
  const segs = [...Array(rows).keys()].flatMap((r) => {
    const r0 = r * f.bits
    const r1 = r0 + f.bits - 1
    const inRow = filled.filter((x) => x.to >= r0 && x.from <= r1).map((x) => ({ ...x, i: f.fields.indexOf(x), a: Math.max(x.from, r0), b: Math.min(x.to, r1) }))
    const gaps: typeof inRow = []
    let at = r0
    for (const s of inRow) {
      if (s.a > at) gaps.push({ from: at, to: s.a - 1, name: "", i: -1, a: at, b: s.a - 1 })
      at = s.b + 1
    }
    if (r === rows - 1 ? false : at <= r1) gaps.push({ from: at, to: r1, name: "", i: -1, a: at, b: r1 })
    return [...inRow, ...gaps].map((s) => ({ ...s, row: r }))
  })
  return (
    <figure data-figure="packet" className={cn(FRAME, "px-4 pt-3 pb-3")}>
      <div ref={box} className="relative" onPointerLeave={hide}>
        <div className="grid" style={{ gridTemplateColumns: `${GUTTER}px repeat(${f.bits}, minmax(0, 1fr))` }}>
          <span />
          {[...Array(f.bits).keys()].map((i) => (
            <span key={i} data-packet-bit={i} className="pb-0.5 text-center font-mono text-fine text-faint tabular-nums">
              {tick(i) ? i : ""}
            </span>
          ))}
        </div>
        <div className="grid gap-y-1" style={{ gridTemplateColumns: `${GUTTER}px repeat(${f.bits}, minmax(0, 1fr))` }}>
          {[...Array(rows).keys()].map((r) => (
            <span key={r} className="self-center pr-2 text-right font-mono text-fine text-faint tabular-nums" style={{ gridRow: r + 1, gridColumn: 1 }}>
              {r * f.bits}
            </span>
          ))}
          {segs.map((s, k) => {
            const span = s.b - s.a + 1
            // 横書きで1字も入らない幅なら縦書き(日本語も英字も1字ずつ縦に並ぶ)
            const narrow = span * cell < rem(2.75)
            const range = s.from === s.to ? `${s.from}` : `${s.from}–${s.to}`
            return (
              <div
                key={k}
                data-packet-field={s.name || undefined}
                data-bits={`${s.a}-${s.b}`}
                className={cn(
                  "-ml-px flex min-h-[3.25rem] min-w-0 flex-col items-center justify-center gap-0.5 border px-0.5 py-1 text-center text-sm leading-tight [overflow-wrap:anywhere]",
                  s.i < 0 ? "border-dashed border-line-2 bg-transparent" : "border-line-2 text-ink",
                  narrow && "[writing-mode:vertical-rl]",
                )}
                style={{ gridRow: s.row + 1, gridColumn: `${s.a - s.row * f.bits + 2} / span ${span}`, ...(s.i >= 0 ? { background: `color-mix(in srgb, ${color(s.i)} 16%, transparent)` } : {}) }}
                onPointerEnter={(e) =>
                  s.i >= 0 &&
                  show(
                    e,
                    <>
                      <TipRow c={color(s.i)} strong>
                        {s.name}
                      </TipRow>
                      <div>
                        {range} ビット({s.to - s.from + 1} ビット)
                      </div>
                    </>,
                  )
                }
              >
                <span className="font-medium">{s.name}</span>
                {s.i >= 0 && !narrow && <span className="font-mono text-fine text-faint tabular-nums">{range}</span>}
              </div>
            )
          })}
        </div>
        <Tip tip={tip} width={W} />
      </div>
    </figure>
  )
}
