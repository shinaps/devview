import type { Impact } from "@shinaps/devview-schema"
import { ArrowRight } from "lucide-react"
import { Fragment } from "react"
import { Card, CardHead, chipsClass, Page, RefChip, RowId, SevereBadge } from "../components/parts"
import { impactFacts, severeLabel } from "../lib/model"
import { useSpecData, useUI } from "../lib/store"
import { cn } from "../lib/utils"
import { ArchCanvas } from "./ArchCanvas"

/**
 * 影響のビュー。1件ずつ大きなカードで読み、選んだ影響が構成図のどこに及ぶかを横で見る。
 * 広い画面ではカードと構成図を左右に並べ、構成図はスクロールしても見えるように留める。狭い画面では構成図を上に置く
 */
export function Impacts() {
  const { model } = useSpecData()
  const { selected, select } = useUI()
  return (
    <Page title="影響" sub="この変更が、既存のデータ・ほかの処理・費用・利用者の体験に波及すること">
      <div className="@container">
        <div className="grid gap-6 @min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="@min-[1100px]:order-2">
            <div className="@min-[1100px]:sticky @min-[1100px]:top-6">
              <ArchCanvas compact />
            </div>
          </div>
          <div>
            {model.spec.impacts.map((x) => (
              <ImpactCard key={x.id} impact={x} selected={selected === x.id} onSelect={() => select(x.id, { inspector: false })} />
            ))}
          </div>
        </div>
      </div>
    </Page>
  )
}

/**
 * 影響1件のカード。一覧の1行に詰めると、きっかけ・起きること・性質の区別がつかないので、1件ずつ場所を取る。
 * 左に「何をすると何が起きるか」、右に判断の材料(範囲・元に戻せるか・費用・関係する要素)を、見出し付きで並べる。
 * 戻せない・費用が増えるものは、カードの縁と見出しの札を強い色にして、読む前に目に入るようにする
 */
export function ImpactCard({ impact: x, selected, onSelect }: { impact: Impact; selected: boolean; onSelect: () => void }) {
  const facts = impactFacts(x)
  const severe = facts.filter((f) => f.severe)
  return (
    <Card data-ref={x.id} current={selected} className={cn("@container", severe.length > 0 && !selected && "border-[color-mix(in_srgb,var(--color-err)_40%,var(--color-line))]")}>
      <CardHead onClick={onSelect} selected={selected}>
        <RowId tone={severe.length ? "error" : "warn"} className="w-8 flex-none">{x.id}</RowId>
        <span className="min-w-0 flex-1 text-base font-semibold">{x.when}</span>
        {severe.map((f) => (
          <SevereBadge key={f.label}>{severeLabel(f)}</SevereBadge>
        ))}
      </CardHead>
      {/* 中身は題の頭(ID の列の右)にそろえる。左右に並べるのはカードが広いときだけ(狭いと両方が細く折り返して読みにくい) */}
      {/* 本文を押しても選べるようにする(キーボードでは見出しのボタンで選ぶ)。中のチップは自分の移動を優先する */}
      <div
        className="grid cursor-pointer gap-x-8 gap-y-4 pt-1 pr-4.5 pb-4.5 pl-[62px] @min-[720px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
        onClick={(e) => !(e.target as Element).closest("button") && onSelect()}
      >
        <div className="grid content-start gap-3">
          <p className="-ml-6 flex gap-2 text-[15px] leading-relaxed">
            <ArrowRight size={16} aria-hidden="true" className="mt-1 flex-none text-mod" />
            <span>{x.then}</span>
          </p>
          {x.why && <p className="text-sm text-muted-foreground">{x.why}</p>}
        </div>
        <dl className="grid content-start gap-x-4 gap-y-2.5 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
          {facts.map((f) => (
            <Fragment key={f.label}>
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className={cn(f.severe && "font-medium text-err")}>
                {f.value}
                {f.note && <span className="block text-xs font-normal text-muted-foreground">{f.note}</span>}
              </dd>
            </Fragment>
          ))}
          {x.targets.length > 0 && (
            <>
              <dt className="text-muted-foreground">関係する要素</dt>
              <dd className={chipsClass}>
                {x.targets.map((t) => (
                  <RefChip key={t} id={t} />
                ))}
              </dd>
            </>
          )}
        </dl>
      </div>
    </Card>
  )
}
