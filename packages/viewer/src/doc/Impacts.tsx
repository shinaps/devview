import { impactRows, recoveryWarning } from "../lib/model"
import type { Impact } from "@shinaps/devview-schema"
import { DocumentItem } from "../components/parts"
import { Prose } from "../components/Markdown"

export function ImpactCard({ impact: x }: { impact: Impact }) {
  const warning = recoveryWarning(x)
  const rows = impactRows(x)
  return (
    <DocumentItem
      id={x.id}
      title={x.when}
      aside={
        warning && (
          <span data-severe-label className="text-sm font-semibold text-err">
            {warning}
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
        <dl className="grid max-w-prose grid-cols-[5.5em_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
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
