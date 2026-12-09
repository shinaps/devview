import type { Impact } from "@shinaps/devview-schema"
import { ArrowRight, Coins, Target, Undo2 } from "lucide-react"
import { Card, CardHead, chipsClass, RefChip, RowId, SevereBadge } from "../components/parts"
import { impactFacts } from "../lib/model"
import { cn } from "../lib/utils"
import { Prose } from "../components/Markdown"

/**
 * 影響1件のカード。一覧の1行に詰めると、きっかけ・起きること・性質の区別がつかないので、1件ずつ場所を取る。
 * 左に「何をすると何が起きるか」、右に判断の材料(元に戻せるか・費用・範囲)を1文ずつと、関係する要素を並べる。
 * 戻せない・一部しか戻せないものは、カードの縁と見出しの札を強い色にして、読む前に目に入るようにする。
 * 費用・負荷の増加は見出しの札だけで知らせ、縁は強くしない(取り消せば戻せる影響まで赤いと、戻せない影響と危険度の差が見えない)
 */
const FACT_ICON = { reversible: Undo2, cost: Coins, scope: Target }
/** 戻せる影響の費用の札。影響のチップ(戻せる影響)と同じ変更の色にし、戻せない影響の赤い札と見分ける */
const warnBadge =
  "inline-flex min-h-5.5 flex-none items-center rounded-md border border-[color-mix(in_srgb,var(--color-mod)_45%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-mod)_10%,transparent)] px-1.5 py-0.5 text-fine leading-snug font-medium text-mod"

export function ImpactCard({ impact: x }: { impact: Impact }) {
  const facts = impactFacts(x)
  const severe = facts.some((f) => f.severe)
  return (
    <Card data-ref={x.id} data-severe={severe || undefined} className={cn("@container", severe && "border-[color-mix(in_srgb,var(--color-err)_40%,var(--color-line))]")}>
      <CardHead>
        <RowId tone={severe ? "error" : "warn"} className="w-8 flex-none">{x.id}</RowId>
        <span className="min-w-0 flex-1 text-base font-semibold">{x.when}</span>
        {facts.map((f) =>
          !f.short ? null : f.severe ? (
            <SevereBadge key={f.key}>{f.short}</SevereBadge>
          ) : (
            <span key={f.key} data-fact={f.key} className={warnBadge}>
              {f.short}
            </span>
          ),
        )}
      </CardHead>
      {/* 中身は題の頭(ID の列の右)にそろえる。左右に並べるのはカードが広いときだけ(狭いと両方が細く折り返して読みにくい) */}
      <div className="grid gap-x-8 gap-y-4 pt-3.5 pr-4.5 pb-4.5 pl-[62px] @min-[720px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-3">
          <p className="-ml-6 flex gap-2 text-base leading-relaxed">
            <ArrowRight aria-hidden="true" className="mt-1 flex-none text-mod" />
            <span>
              <Prose text={x.then} />
            </span>
          </p>
          {x.why && (
            <p className="text-sm text-muted-foreground">
              <Prose text={x.why} />
            </p>
          )}
        </div>
        <div className="grid content-start gap-2.5 text-sm">
          {facts.map((f) => {
            const Icon = FACT_ICON[f.key]
            return (
              <p key={f.key} className="flex gap-2">
                <Icon aria-hidden="true" className={cn("mt-0.5 flex-none", f.severe ? "text-err" : "text-faint")} />
                <span>
                  <span className={cn("font-medium", f.severe && "text-err")}>{f.lead}</span>
                  {f.detail && <span className="text-muted-foreground">。{f.detail}</span>}
                </span>
              </p>
            )
          })}
          {x.targets.length > 0 && (
            <div className={cn(chipsClass, facts.length > 0 && "mt-1")}>
              {x.targets.map((t) => (
                <RefChip key={t} id={t} />
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
