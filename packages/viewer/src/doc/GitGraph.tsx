import { panelClass } from "../components/parts"
import { cn } from "../lib/utils"
import { gitCommits, type GitGraph as GitData } from "@shinaps/devview-schema"
import { FIGURE_BAR, FigureBar } from "@/components/PartTools"
import { Cherry, GitBranch, GitMerge, Tag } from "lucide-react"
import { useMemo, useRef } from "react"
import { Badge } from "@/components/ui/badge"
import { Markdown } from "../components/Markdown"
import { rem } from "../lib/measure"
import { LANE_COLORS, useRowCenters } from "./laneKit"

/** ブランチ1本のレーンの幅 */
const LANE = rem(1.5)

/**
 * Git のブランチ図(```gitgraph)。コミットを上から時間の順に1行ずつ並べ、ブランチを左の縦のレーンにする
 * (横に並べると説明の文が重なって斜めに書くしかなくなる。縦なら説明を行末まで流し込める)。
 * ブランチの分かれは親のレーンから曲がって出る線、マージは元のレーンから曲がって入る線と二重丸、cherry-pick は破線の丸と元のコミットの説明で見せる。
 * ブランチの名前はそのブランチの最初のコミットの行に、タグはコミットの行に札で出す
 */
export function GitGraph({ git }: { git: GitData }) {
  const { commits, branches } = useMemo(() => gitCommits(git), [git])
  const grid = useRef<HTMLDivElement>(null)
  const ys = useRowCenters(grid, "[data-git-commit]", [commits])
  const lane = (b: string) => Math.max(0, branches.indexOf(b))
  const lx = (b: string) => LANE / 2 + lane(b) * LANE
  const color = (b: string) => LANE_COLORS[lane(b) % LANE_COLORS.length]
  const first = new Set(branches.map((b) => commits.findIndex((c) => c.branch === b)))
  const w = branches.length * LANE
  const edges =
    ys.length === commits.length
      ? commits.flatMap((c, i) =>
          c.parents.map((p, n) => {
            const a = commits[p]
            const x1 = lx(a.branch)
            const y1 = ys[p]
            const x2 = lx(c.branch)
            const y2 = ys[i]
            if (x1 === x2) return { d: `M${x1},${y1} V${y2}`, color: color(c.branch), key: `${p}-${i}` }
            // ブランチの最初のコミットは、親のすぐ下で自分のレーンへ曲がってから下りる(分かれ)。
            // それ以外(マージの元)は、元のレーンを下りてから、コミットのすぐ上で曲がって入る
            if (n === 0 && first.has(i)) {
              const ym = Math.min(y2, ys[p + 1] ?? y2)
              return { d: `M${x1},${y1} C${x1},${(y1 + ym) / 2} ${x2},${(y1 + ym) / 2} ${x2},${ym} V${y2}`, color: color(c.branch), key: `${p}-${i}` }
            }
            const ym = Math.max(y1, ys[i - 1] ?? y1)
            return { d: `M${x1},${y1} V${ym} C${x1},${(ym + y2) / 2} ${x2},${(ym + y2) / 2} ${x2},${y2}`, color: color(a.branch), key: `${p}-${i}` }
          }),
        )
      : []
  return (
    <figure data-gitgraph className={cn(panelClass, "overflow-x-auto px-4 py-3")}>
      <FigureBar className={FIGURE_BAR} />
      <div ref={grid} className="relative grid gap-x-3 text-sm" style={{ gridTemplateColumns: `${w}px minmax(8rem, 1fr)` }}>
        <svg aria-hidden="true" className="pointer-events-none absolute top-0 left-0 overflow-visible" width={w} height="100%">
          {edges.map((e) => (
            <path key={e.key} d={e.d} fill="none" stroke={e.color} strokeWidth={2.5} strokeLinecap="round" />
          ))}
          {ys.length === commits.length &&
            commits.map((c, i) =>
              c.kind === "merge" ? (
                <g key={i} data-git-dot={i}>
                  <circle cx={lx(c.branch)} cy={ys[i]} r={7} fill="var(--color-panel)" stroke={color(c.branch)} strokeWidth={2.5} />
                  <circle cx={lx(c.branch)} cy={ys[i]} r={3} fill={color(c.branch)} />
                </g>
              ) : c.kind === "cherry-pick" ? (
                <circle key={i} data-git-dot={i} cx={lx(c.branch)} cy={ys[i]} r={6} fill="var(--color-panel)" stroke={color(c.branch)} strokeWidth={2.5} strokeDasharray="3 2.5" />
              ) : (
                <circle key={i} data-git-dot={i} cx={lx(c.branch)} cy={ys[i]} r={5.5} fill={color(c.branch)} stroke="var(--color-panel)" strokeWidth={2} />
              ),
            )}
        </svg>
        {commits.map((c, i) => (
          <div key={i} className="contents">
            <span style={{ gridColumn: 1 }} />
            {/* 札と文を1つの行の流れに並べる(札と文を別の箱にすると、長いブランチ名の札に押されて文が丸ごと次の行に落ちる)。
                長いブランチ名の札は、省かずに札の中で折り返す */}
            <div data-git-commit={i} data-git-branch={c.branch} data-git-kind={c.kind} className="flex min-h-9 items-center py-1" style={{ gridColumn: 2 }}>
              <span className="min-w-0 leading-relaxed [&>*]:mr-2 [&>*:last-child]:mr-0">
                {first.has(i) && (
                  // 枠は付けない: レーンの色はアイコンと線がすでに言い、色の縁の箱がブランチの数だけ並ぶと札ばかりが目に付く。字は墨の太字
                  // (レーンの色の字は白地で 2〜4:1 で読めない)
                  <span data-git-branch-tag className="inline-flex items-center gap-1 align-middle font-semibold text-ink [overflow-wrap:anywhere]">
                    <GitBranch aria-hidden="true" className="size-4 flex-none" style={{ color: color(c.branch) }} />
                    {c.branch}
                  </span>
                )}
                {c.kind === "merge" && (
                  <span className="text-muted-foreground">
                    <GitMerge className="mr-1 inline size-4 align-[-3px]" style={{ color: color(c.from!) }} aria-hidden="true" />
                    {c.from} を {c.branch} にマージ
                  </span>
                )}
                {c.kind === "cherry-pick" && (
                  <span className="text-muted-foreground">
                    {/* マージの行と同じく、アイコンは持ってきた元のブランチの色 */}
                    <Cherry className="mr-1 inline size-4 align-[-3px]" style={{ color: color(commits[c.source!].branch) }} aria-hidden="true" />
                    {commits[c.source!].branch} から cherry-pick:
                  </span>
                )}
                {c.text && (
                  <span className="text-ink">
                    <Markdown text={c.text} inline />
                  </span>
                )}
                {c.tags.map((t) => (
                  <Badge key={t} data-git-tag variant="secondary" className="gap-0.5 align-middle font-semibold text-ink">
                    <Tag aria-hidden="true" />
                    {t}
                  </Badge>
                ))}
              </span>
            </div>
          </div>
        ))}
      </div>
    </figure>
  )
}
