import { parseDoc } from "@shinaps/devview-schema"
import { Markdown, Prose } from "../components/Markdown"
import { CodeFence } from "../components/CodeFence"
import { FileTree, Stats } from "./Blocks"

export function FieldDescription({ field }: { field: { desc: string; details?: string } }) {
  if (!field.details) return field.desc && <Prose text={field.desc} />
  return (
    <div className="min-w-0 space-y-1.5 py-0.5 wrap-anywhere">
      {field.desc && (
        <div>
          <Prose text={field.desc} />
        </div>
      )}
      {parseDoc(field.details).map((b) => {
        switch (b.type) {
          case "md":
            return <Markdown key={b.line} text={b.text} />
          case "code":
            return <CodeFence key={b.line} lang={b.lang} compact text={b.text} highlight={b.highlight} />
          case "tree":
            return <FileTree key={b.line} items={b.items} />
          case "stats":
            return <Stats key={b.line} items={b.items} />
        }
      })}
    </div>
  )
}
