import { Map as MapIcon, SquareTerminal } from "lucide-react"
import { TableCell, TableRow } from "@/components/ui/table"
import { CopyButton, FieldTable, FieldType, List, Page, Row, RowId, RowSide, Section } from "../components/parts"

const STEPS = [
  { cmd: "/design-spec 〇〇機能", desc: "Claude Code がスペックを書く", copy: true },
  { cmd: "specview check", desc: "スキーマと参照を検証して直す", copy: true },
  { cmd: "specview serve", desc: "外部ブラウザで開く。保存すると自動更新", copy: true },
  { cmd: "specview publish <file>", desc: "単一 HTML にしてアーティファクトで共有", copy: true },
  { cmd: "レビューを反映して", desc: "Claude Code がコメントを読んで直す", copy: false },
]

const MAP = [
  ["概要と構成", "何が新しく、どうつながるか", "components · connections · zones"],
  ["ストーリー", "誰のためで、何が完成か", "stories"],
  ["フロー", "何がどの順に起きるか", "flows"],
  ["API", "入出力とエラー", "endpoints"],
  ["データ", "どこに何を置くか", "data"],
  ["判断・未決", "なぜこの形か、何が未定か", "decisions · questions"],
]

export function System() {
  return (
    <Page title="仕組み">
      <div className="grid grid-cols-2 gap-x-5 max-lg:grid-cols-1">
        <Section icon={SquareTerminal} title="使い方">
          <List>
            {STEPS.map((s, i) => (
              <Row key={s.cmd}>
                <RowId>{i + 1}</RowId>
                <span>
                  <code className="font-medium">{s.cmd}</code>
                  <span className="block text-xs text-muted-foreground">{s.desc}</span>
                </span>
                <RowSide>{s.copy && <CopyButton text={s.cmd} />}</RowSide>
              </Row>
            ))}
          </List>
        </Section>
        <Section icon={MapIcon} title="ビューと元データ" className="lg:mt-0">
          <List>
            <FieldTable cols={["label", "desc", "src"]}>
              {MAP.map(([v, q, src]) => (
                <TableRow key={v}>
                  <TableCell className="font-medium">{v}</TableCell>
                  <TableCell className="text-muted-foreground">{q}</TableCell>
                  <TableCell>
                    <FieldType>{src}</FieldType>
                  </TableCell>
                </TableRow>
              ))}
            </FieldTable>
          </List>
        </Section>
      </div>
    </Page>
  )
}
