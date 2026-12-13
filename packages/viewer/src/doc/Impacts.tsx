import { impactFacts } from "../lib/model"
import type { Impact } from "@shinaps/devview-schema"
import { DocumentItem } from "../components/parts"
import { Prose } from "../components/Markdown"

export function ImpactCard({ impact: x }: { impact: Impact }) {
  const reversible = impactFacts(x).find((f) => f.key === "reversible")
  const rows = [
    ["範囲", x.scope],
    ["費用・負荷", x.cost],
    ["取り消し", reversible?.severe ? reversible.detail : (reversible?.text ?? x.reversibleWhy)],
  ].filter(([, text]) => text)
  return (
    <DocumentItem
      id={x.id}
      title={x.when}
      aside={
        reversible?.severe && (
          <span data-severe-label className="text-sm font-semibold text-err">
            {reversible.short}
          </span>
        )
      }
    >
      <div className="max-w-prose space-y-1.5">
        <p>
          <Prose text={x.then} />
        </p>
        {x.why && (
          <p className="text-sm text-muted-foreground">
            <Prose text={x.why} />
          </p>
        )}
      </div>
      {!!rows.length && (
        <dl className="grid max-w-prose grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-sm">
          {rows.map(([label, text]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      )}
    </DocumentItem>
  )
}
