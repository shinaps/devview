import { Map as MapIcon, Rocket, SquareTerminal } from "lucide-react"
import { TableCell, TableRow } from "@/components/ui/table"
import { CopyButton, FieldTable, FieldType, List, Page, Row, RowId, RowSide, SectionHead } from "../components/parts"

const STEPS = [
  { cmd: "/design-spec 〇〇機能", desc: "Claude Code がスペックを書く" },
  { cmd: "specview check", desc: "スキーマと参照を検証して直す" },
  { cmd: "specview serve", desc: "外部ブラウザで開く。保存すると自動更新" },
  { cmd: "specview publish <file>", desc: "単一 HTML にしてアーティファクトで共有" },
  { cmd: "レビューを反映して", desc: "Claude Code がコメントを読んで直す" },
]

const MAP = [
  ["概要と構成", "何が新しく、どうつながるか", "components · connections · zones"],
  ["ストーリー", "誰のためで、何が完成か", "stories"],
  ["フロー", "何がどの順に起きるか", "flows"],
  ["API", "入出力とエラー", "endpoints"],
  ["データ", "どこに何を置くか", "data"],
  ["判断・未決", "なぜこの形か、何が未定か", "decisions · questions"],
]

const NEXT = ["実装からスペックを逆生成し、設計とのズレを出す", "wrangler の設定から構成図の部品を自動抽出", "PR で変わる部分だけを強調"]

export function System() {
  return (
    <Page title="仕組み">
      <div className="grid grid-cols-2 gap-x-5 max-lg:grid-cols-1">
        <section>
          <SectionHead icon={SquareTerminal} title="使い方" />
          <List>
            {STEPS.map((s, i) => (
              <Row key={s.cmd}>
                <RowId>{i + 1}</RowId>
                <span>
                  <code className="font-medium">{s.cmd}</code>
                  <span className="block text-xs text-muted-foreground">{s.desc}</span>
                </span>
                <RowSide>{!s.cmd.startsWith("レ") && <CopyButton text={s.cmd} />}</RowSide>
              </Row>
            ))}
          </List>
        </section>
        <section>
          <SectionHead icon={MapIcon} title="ビューと元データ" />
          <List>
            <FieldTable>
              {MAP.map(([v, q, src]) => (
                <TableRow key={v}>
                  <TableCell>{v}</TableCell>
                  <TableCell className="text-muted-foreground">{q}</TableCell>
                  <TableCell>
                    <FieldType>{src}</FieldType>
                  </TableCell>
                </TableRow>
              ))}
            </FieldTable>
          </List>
          <SectionHead icon={Rocket} title="次に広げること" />
          <List>
            {NEXT.map((n, i) => (
              <Row key={n}>
                <RowId>N-{i + 1}</RowId>
                <span>{n}</span>
              </Row>
            ))}
          </List>
        </section>
      </div>
    </Page>
  )
}
