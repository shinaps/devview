import { Map as MapIcon, Rocket, SquareTerminal } from "lucide-react"
import { CopyButton, SectionHead } from "../components/ui"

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

const NEXT = ["実装からスペックを逆生成し、設計とのズレを出す", "wrangler の設定から構成図の部品を自動抽出", "PR で変わる部分だけを強調", "スキーマを公開仕様として版管理"]

export function System() {
  return (
    <div className="page">
      <header className="page-head">
        <h1>仕組み</h1>
        <p className="page-sub">Claude Code がスペックを書き、ビューアが描く。</p>
      </header>
      <div className="grid-2">
        <section>
          <SectionHead icon={SquareTerminal} title="使い方" />
          <div className="list">
            {STEPS.map((s, i) => (
              <div key={s.cmd} className="row" data-static>
                <span className="row-id">{i + 1}</span>
                <span className="row-main">
                  <code className="cmd">{s.cmd}</code>
                  <span className="muted small block">{s.desc}</span>
                </span>
                <span className="row-side">{!s.cmd.startsWith("レ") && <CopyButton text={s.cmd} />}</span>
              </div>
            ))}
          </div>
        </section>
        <section>
          <SectionHead icon={MapIcon} title="ビューと元データ" />
          <div className="list">
            <table className="fields">
              <tbody>
                {MAP.map(([v, q, src]) => (
                  <tr key={v}>
                    <td>{v}</td>
                    <td className="muted">{q}</td>
                    <td><code className="field-type">{src}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SectionHead icon={Rocket} title="次に広げること" />
          <div className="list">
            {NEXT.map((n, i) => (
              <div key={n} className="row" data-static>
                <span className="row-id">N-{i + 1}</span>
                <span className="row-main">{n}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
