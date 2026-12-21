/**
 * 図で見せるべきことを文だけで書いた段落・箇条書きを見つける(check の注意)。
 * 持ち主の指摘: 図で見せたほうが分かりやすい手順の流れ・数の比べ・構成のつながりを、部品を置かずに地の文に並べた文書は、めちゃくちゃ見にくい。
 * 手引きの「伝えたいことごとに図にできるかを先に決める」の文だけでは書き手が気づけないので、典型の形を check で知らせる。
 *
 * 誤って知らせると、書き手は図の要らない所に図を足す(手引きが避ける「不要な図」)。そのため場合を足さず、
 * 文で書くと読みにくくなる性質(並ぶ段の数・並ぶ数の個数・並ぶつながりの数)だけを数え、しきい値は examples・fixtures・カタログ(parts.md)で
 * 1つも出ない所に置く(下の各しきい値のコメント)。すぐ近くに同じ種類の部品があるときは知らせない(文が部品を繰り返しているかは別の確かめの範囲)。
 *
 * index.ts は validate からこれを呼ぶので、ここからは index.ts の値を読まない(型だけ。読むと輪になる)
 */
import { dayValue } from "./lanes.ts"
import { maskInlineCode, stripInlineCode, tableCells, TABLE_ROW, TABLE_RULE } from "./basics.ts"
import type { DocBlock, Spec } from "./index.ts"

type Kind = "trace" | "history" | "exchange" | "transfer" | "comparison" | "transitions" | "stages" | "schedule" | "flow" | "steps" | "numbers" | "structure"
export type ProseFigure = { line: number; kind: Kind; source: "表" | "段落" | "箇条書き" }

/** 文書の段落・箇条書き・表・見出しのまとまり。items は箇条書きなら1項目ずつ、段落なら1文ずつ */
type Unit = { type: "para" | "list" | "ordered" | "check" | "table" | "head"; start: number; end: number; items: string[] }

const LIST_ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/
const CHECK_ITEM = /^\s*[-*+]\s+\[[ xX]\]\s/

function units(text: string, line: number): Unit[] {
  const out: Unit[] = []
  let cur: Unit | undefined
  const close = () => (cur = undefined)
  text.split("\n").forEach((raw, k) => {
    // 注記(> [!NOTE] など)の中も地の文として読む。注記の見出しの行は文ではないので区切りにする
    const l = raw.replace(/^\s*>\s?/, "")
    const at = line + k
    if (!l.trim() || /^\s*\[!\w+\]/.test(l)) return close()
    const type: Unit["type"] = /^\s*#/.test(l)
      ? "head"
      : TABLE_ROW.test(l)
        ? "table"
        : CHECK_ITEM.test(l)
          ? "check"
          : LIST_ITEM.test(l)
            ? LIST_ITEM.exec(l)![1]
              ? "ordered"
              : "list"
            : "para"
    const item = type === "list" || type === "ordered" ? LIST_ITEM.exec(l)![2] : l.trim()
    // 箇条書きの項目の下に字下げして続く行は、その項目の続き
    if (cur && (cur.type === "list" || cur.type === "ordered") && type === "para" && /^\s/.test(l)) {
      cur.items[cur.items.length - 1] += item
      cur.end = at
      return
    }
    if (!cur || cur.type !== type || type === "head") {
      cur = { type, start: at, end: at, items: [] }
      out.push(cur)
    }
    cur.end = at
    if (type === "para") cur.items.push(...item.split(/(?<=[。!?])/).filter((s) => s.trim()))
    else cur.items.push(item)
  })
  // 段落は文の途中で改行してもよいので、1文ずつに切り直す
  for (const u of out)
    if (u.type === "para")
      u.items = u.items
        .join("")
        .split(/(?<=[。!?])/)
        .filter((s) => s.trim())
  return out
}

/** 矢印の連なり(A → B → C → D)。前後の値(¥320k → ¥120k)や改名(a → b)は2つなので数えない。数だけの段は流れの段ではない */
const ARROW = /\s*(?:→|->|⇒|⟶)\s*/
const chainLength = (s: string) =>
  stripInlineCode(s, "x")
    .split(ARROW)
    .filter((x) => /[^\d\s.,%+\-¥$万円件秒分]/.test(x)).length
/** 順を言う語。「そして」「また」は並べるだけの文にも出るので数えない */
const ORDER = /まず|最初に|次に|その次|その後|そのあと|続いて|それから|最後に|終わったら/g
/** 数と単位の組(日付・時刻・版は単位がないので数えない)。長い単位(人日・件/秒)を短い単位(人・件)より先に置く(先に書いた方が当たるので、逆だと 5 人日 が 人 に数えられる) */
const QTY =
  /(?<![\d.,/:#vV-])\d[\d,]*(?:\.\d+)?\s*(%|％|ms|秒|s(?![a-z])|分|min|時間|件\/秒|件|万件|行|万行|円|千円|万円|億円|人日|人|回|倍|KB|MB|GB|TB|rps|req\/s|台|個|日|週|か月|ヶ月|ドル|\$)/g
/**
 * 並んだ数の個数(all)と、いちばん多くの項目に出る単位の、その項目の数(same)。items は箇条書きなら1項目ずつ、段落なら1文ずつ。
 * 比べる数は、同じ単位の数が別々の項目に1つずつ並ぶ(「- 案A は 820ms」「- 案B は 340ms」)。同じ項目の中で同じ単位が重なっても1つに数える
 * (「CS は 42 人。うち在宅が 15 人、個人の PC が 6 人」は1つの事実の内訳で、項目を並べた比べではない)
 */
function quantities(items: string[]): { all: number; same: number } {
  const per = items.map((s) => [...stripInlineCode(s, "x").matchAll(QTY)].map((m) => m[1].replace("％", "%")))
  const count = new Map<string, number>()
  for (const units of per) for (const x of new Set(units)) count.set(x, (count.get(x) ?? 0) + 1)
  return { all: per.flat().length, same: Math.max(0, ...count.values()) }
}
/** コンポーネントどうしのつながりを言う動詞(呼ぶ・送る・書く・読む・返す・受ける・流す・発行・購読・保存・転送) */
const RELATION = /呼(?:ぶ|び|ん)|送(?:る|り|っ)|書(?:く|き|い)|読(?:む|み|ん)|返(?:す|し)|受け(?:る|取|て)|流(?:す|し)|発行|購読|保存|転送|問い合わせ|渡(?:す|し)|投げ|叩/
/**
 * つながりの両端になる名前: チップ([[api]])・英字の名前(API・Worker・R2)・3字以上のカタカナ(キュー・ワーカー)。
 * 漢字の語は普通の語と見分けられないので数えない(見逃しても、誤って知らせるよりよい)。コードの中は書き方の例(`devview E-1`・`before`)なので数えない
 */
const ENTITY = /\[\[[^\]]+\]\]|[A-Za-z][\w.-]*[A-Za-z0-9]|[ァ-ヶー]{3,}/g
const entities = (s: string) => new Set(stripInlineCode(s, " ").match(ENTITY) ?? [])
const relates = (s: string) => RELATION.test(s) && entities(s).size >= 2
/**
 * 番号付きの手順の1段: コンポーネントの名前が主語か呼ぶ先の項目(「payment-gw で確定する」「points-api `POST /grants`」)か、
 * 名前とつながりの動詞のある項目(「orders-db から読む」)。手順では呼ぶ側が前の段から決まるので、名前は1つでよい。
 * 「コインゲートの遅延に備える」のような対策の並び(名前の後ろが「の」)は段にしない
 */
const STEP_HEAD = new RegExp(`^(?:${ENTITY.source})\\s*(?:から|で|に|へ|が|は|を|\`)`)
const acts = (s: string) => STEP_HEAD.test(s.trim()) || (RELATION.test(s) && entities(s).size >= 1)

/**
 * しきい値。examples・fixtures・parts.md・docs/site.md で数えた一番大きい値より上に置く(誤って知らせると、書き手は要らない図を足す)。
 * 評価のケースの材料(evals/cases の各 context)では、手順を番号で並べた現行の処理(6段)・影響の数の並び(7つ)などに掛かる。
 * - 矢印は1文で4段(見本の最大は3段。前後の値・改名は2段)
 * - 順を言う語は1つのまとまりに4つ(見本の最大は2つ。「まず…次に…」は短い説明に普通に出る)
 * - 番号付きの箇条書きで、コンポーネントの名前が主語か呼ぶ先の段が4つ(見本には2つ以上の所がない)
 * - 数と単位の組は1つのまとまりに6つで、同じ単位が別々の項目に3つ、かつその項目の数が全部の数の半分以上(見本の最大は4つ。結論の決め手の前後と目標までは普通に出る)。
 *   決まりや事実を並べた箇条書き(廃止の決まりの「6 か月・1 日に 15 分・週 1 回」、運用の事実の「42 人・1 日 60 件・1 回 200〜800 件」)は、
 *   単位がばらばらで、同じ単位の数も同じ項目に固まるので、比べる単位が数の半分に届かない(evals の 08・10・11・20 の context)
 * - 構成のつながりの項目は1つの箇条書きに4つ(見本の最大は1つ)
 */
const MIN_CHAIN = 4
const MIN_ORDER = 4
const MIN_STEPS = 4
const MIN_QTY = 6
const MIN_SAME_UNIT = 3
/**
 * 数の比べは数が詰まって並ぶ(100字に1つ以上)。長い説明の段落に決まりの数(幅 16px・45%・2倍)が散らばっているのは比べではない
 * (部品カタログの注釈の節の段落は 1400 字に7つで、図にしても読みやすくならない)
 */
const QTY_PER_100 = 1
const MIN_RELATION = 4

// 日付だけでは障害記録や過去の経緯と区別できない。計画の見出しの下で
// 3つ以上の別々の日に作業を並べた場合に限る。現在日によって検査結果を変えない。
function schedule(u: Unit, heading: string) {
  if (/実績|履歴|経緯|振り返り/.test(heading)) return false
  const stageTable = u.type === "table" && /段階|工程/.test(u.items[0])
  if (!stageTable && !/計画|予定|日程|スケジュール/.test(heading)) return false
  const dates = new Set<string>()
  for (const item of u.items) {
    // 年を推測してガントに移させない。月日だけの工程表と進捗の分数はそのままでよい。
    const day = stripInlineCode(item).match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
    if (day && Number.isFinite(dayValue(day))) dates.add(day)
  }
  return dates.size >= 3
}

// 列の追加と削除を別の段階で行うときだけ、中間状態が判断材料になる。
function changesColumns(u: Unit) {
  if (!/段階|フェーズ/.test(u.items[0])) return false
  const rows = u.items.slice(2).map((row) => stripInlineCode(row, "x"))
  const add = rows.findIndex((row) => /列.{0,10}追加/.test(row))
  return add >= 0 && rows.slice(add + 1).some((row) => /列.{0,10}(削除|廃止|差し替え)/.test(row))
}

// 候補ごとに同じ二つ以上の観点を繰り返す箇条書きに限定する。単なる選択肢や作業の列挙は除く。
function repeatedCriteria(u: Unit) {
  if (u.type !== "list" || u.items.length < 2) return false
  const criteria = u.items.map(
    (item) => new Set(Array.from(stripInlineCode(item, "x").matchAll(/(?:^|(?<=[、,\s（(：:]))([\p{L}][^、,。()（）\s：:]{0,15})[：:](?=\s*[^\s、,])/gu), (m) => m[1])),
  )
  return [...criteria[0]].filter((key) => criteria.every((keys) => keys.has(key))).length >= 2
}

// 列名だけが似た比較表を誤って変えないよう、専用部品に移せる列構成と値を併せて見る。
function tableKind(items: string[]): Kind | undefined {
  const [header, ...rows] = items.filter((l) => !TABLE_RULE.test(l)).map(tableCells)
  if (!header || rows.length < 2 || rows.some((r) => r.length !== header.length || r.some((c) => !c))) return
  const columns = header.map((c) => c.replace(/\*\*|`/g, "")).join("|")
  if (/^(遷移元|現在の状態|変更前の状態)\|(イベント|きっかけ)\|(遷移先|次の状態|変更後の状態)$/.test(columns)) return "transitions"
  if (/^(?:#\|)?送信元\|送信先\|(処理|メッセージ)$/.test(columns)) return "exchange"
  if (/^(区間|処理)\|開始(位置)?\|所要時間$/.test(columns) && rows.every((r) => r.slice(1).every((v) => /^\d+(?:\.\d+)?\s*(?:µs|us|ms|s|min|h)$/.test(v)))) return "trace"
  if (
    /^(時刻|日時|日付)\|(出来事|イベント)$/.test(columns) &&
    (rows.length >= 5 || rows.some((r) => r[0].includes(":"))) &&
    rows.every((r) => /^(?:\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d)?|\d\d:\d\d)$/.test(r[0]))
  )
    return "history"
  if (
    /^(元|流入元)\|(先|流出先)\|[^|]+[（(][^|()（）]+[）)]$/.test(columns) &&
    rows.every((r) => /^\d+(?:\.\d+)?$/.test(r[2]) && Number(r[2]) > 0) &&
    new Set(rows.map((r) => r[0])).size < new Set(rows.map((r) => JSON.stringify(r.slice(0, 2)))).size
  )
    return "transfer"
}

function judge(spec: Spec, u: Unit, heading: string): Kind | undefined {
  if (u.type === "table" && !spec.views.length && changesColumns(u)) return "stages"
  if (schedule(u, heading)) return "schedule"
  if (u.type === "table") {
    return tableKind(u.items)
  }
  if (repeatedCriteria(u)) return "comparison"
  const plain = stripInlineCode(u.items.join("\n"), "x")
  if (u.items.some((s) => chainLength(s) >= MIN_CHAIN) || (plain.match(ORDER)?.length ?? 0) >= MIN_ORDER || (u.type === "ordered" && u.items.filter(acts).length >= MIN_STEPS))
    // コンポーネントどうしのやりとり(名前とつながりの動詞のある段が2つ以上)は手順図、そうでない手順(人が順にする作業・移行の段階)はチェックリスト。
    // 手引きの手順図は「実行時のコンポーネントどうしのやりとり」に限るので、人の作業を手順図に寄せない
    return u.items.flatMap((s) => s.split(ARROW)).filter((s) => RELATION.test(s) && entities(s).size >= 1).length >= 2 ? "flow" : "steps"
  const q = quantities(u.items)
  if (q.all >= MIN_QTY && q.same >= MIN_SAME_UNIT && 2 * q.same >= q.all && q.all * 100 >= plain.length * QTY_PER_100) return "numbers"
  // 構成のつながりは箇条書きだけを見る。段落の文は書き方の説明(「`path` に書く」)にも同じ動詞と英字の名前が並び、見分けられない
  if (u.type === "list" && u.items.filter(relates).length >= MIN_RELATION) return "structure"
}

/** 同じ種類の部品か(近くにあれば、その文は部品の前置きか読み上げで、この確かめの範囲ではない) */
function partKinds(spec: Spec, b: DocBlock | Unit | undefined): Set<Kind> {
  const out = new Set<Kind>()
  if (!b) return out
  const add = (...ks: Kind[]) => ks.forEach((k) => out.add(k))
  if ("items" in b && "start" in b) {
    if (b.type === "table") add("numbers", "structure", "steps", "comparison")
    if (b.type === "check") add("steps", "flow")
    return out
  }
  const d = b as DocBlock
  if (d.type === "compare" || d.type === "select") {
    for (const x of d.type === "compare" ? d.parts.flat() : d.items.flatMap((y) => y.parts)) for (const k of partKinds(spec, x)) out.add(k)
    return out
  }
  if (d.type === "states") add("transitions")
  if (d.type === "trace") add("trace")
  if (d.type === "timeline") add("history")
  if (d.type === "figure" && d.figure.kind === "sankey") add("transfer")
  if (d.type === "arch" && d.inline) add("exchange")
  if (d.type === "states" || d.type === "timeline" || d.type === "gantt" || d.type === "journey" || d.type === "gitgraph") add("flow", "steps")
  if (d.type === "gantt" || d.type === "calendar") add("schedule")
  if (d.type === "trace") add("flow", "numbers")
  if (d.type === "chart" || d.type === "stats" || d.type === "figure") add("numbers")
  if (d.type === "arch" || d.type === "er" || d.type === "tree") add("structure", "numbers")
  if (d.type === "code") add("steps")
  if (d.type === "embed" || d.type === "list") {
    const ids = d.type === "embed" ? d.ids : [d.what]
    const comps = new Set([...spec.components.map((c) => c.id), ...spec.zones.map((z) => z.id), ...spec.models.map((m) => m.id), ...spec.data.tables.map((t) => t.name)])
    for (const id of ids) {
      if (spec.flows.some((f) => f.id === id)) add("exchange")
      if (spec.flows.some((f) => f.id === id) || spec.stories.some((s) => s.id === id) || id === "stories") add("flow", "steps", "structure")
      if (comps.has(id) || spec.endpoints.some((e) => e.id === id) || id === "api" || id === "data") add("structure", "flow")
    }
  }
  return out
}

/** 段落が部品から離れているとみなす間(この間の短い前置き「〜を見る」の1文は挟んでよい) */
const isLead = (u: Unit) => u.type === "para" && u.items.length === 1 && u.items[0].length <= 80

function scan(spec: Spec, list: DocBlock[], out: ProseFigure[], heading: string) {
  list.forEach((b, i) => {
    if (b.type === "compare") return b.parts.forEach((p) => scan(spec, p, out, heading))
    if (b.type === "select") return b.items.forEach((x) => scan(spec, x.parts, out, heading))
    if (b.type !== "md") return
    const us = units(b.text, b.line)
    us.forEach((u, k) => {
      if (u.type === "head") heading = u.items[0]
      if (u.type === "head" || u.type === "check") return
      const kind = judge(spec, u, heading)
      if (!kind) return
      // 前後の隣(前置きの1文を挟んでもよい)。md の端なら、隣のブロック
      const side = (dir: -1 | 1) => {
        let j = k + dir
        if (us[j] && isLead(us[j])) j += dir
        return j < 0 ? list[i - 1] : j >= us.length ? list[i + 1] : us[j]
      }
      if ([side(-1), side(1)].some((x) => partKinds(spec, x).has(kind))) return
      out.push({ line: u.start, kind, source: u.type === "table" ? "表" : u.type === "para" ? "段落" : "箇条書き" })
    })
  })
}

/** 文書(ページごとのブロック)の中の、図で見せるべきことを文で書いた段落・箇条書き */
export function proseFigures(spec: Spec, byPage: DocBlock[][]): ProseFigure[] {
  const out: ProseFigure[] = []
  byPage.forEach((blocks, i) => scan(spec, blocks, out, i === 0 ? spec.feature.title : (spec.pages?.[i - 1]?.title ?? "")))
  return out
}

const ADVICE: Record<Kind, string> = {
  trace: "区間の開始位置と所要時間がそろっています。処理の重なりを見るならトレース `trace` に「区間 | 開始 | 所要時間」を書きます",
  history: "日時と出来事が並んでいます。経緯を追うならタイムライン `timeline` に「日時 | 出来事」を書きます",
  transfer: "同じ元から複数の先に量が分かれています。配分を追うならサンキー `sankey` に「元 | 先 | 量(単位)」と実測値を書きます",
  exchange: "送信元・送信先・処理が並んでいます。サービス間の順序を追うなら手順図 `flow` の flows に各手順とその説明を書きます。表も同時に出ます",
  comparison: "複数の項目に同じ観点が繰り返されています。候補を行、共通の観点を列にした Markdown 表にまとめると、違いが一目で読めます",
  transitions: "状態とイベントごとの遷移先が並んでいます。状態遷移図 `states` に置き換えると一つの定義で表と図が出ます。元の表は重ねません",
  stages:
    "列の追加と削除が別の段階にあります。各段階の列を views に定義し、表の行から [[V-1]] の形で参照すると、新旧の列が共存する期間が一目で読めます。材料にない列は補わないでください",
  schedule:
    "複数の日付にまたがる計画です。日付が決まった工程はガントチャート（gantt）にまとめると、順番や重なりが一目で読めます。材料にない年や期間は補わず、日付だけの節目は「◆ 名前 | 日付」で示してください",
  flow: "コンポーネントどうしのやりとりの流れを文で書いています。手順図にすると、分岐と順番が一目で読めます",
  steps: "手順の流れを文で書いています。人が順に行う作業はチェックリスト、移行の段階は段階表(状態の移り変わりなら状態遷移図)にすると、順番が一目で読めます",
  numbers: "数の比べを文で並べています。グラフ・表・指標のカードにすると、大小と増減が一目で読めます",
  structure: "コンポーネントのつながりを文で並べています。構成図にすると、何が何を呼ぶかが一目で読めます",
}

/** check の注意の文 */
export const proseFigureMessage = (x: ProseFigure) => `この${x.source}は${ADVICE[x.kind]}(地の文には、図から読み取れない判断・理由・読む順だけを残す)`

/**
 * 表のセル・チェックリストの項目の、読む字数。リンクは見える文字だけ、チップは ID、コード(コマンド・項目名)は1語(2字)に数え、空白と強調の印は数えない。
 * コードを長さに入れると、運用手順の「1文とコマンド」の項目が長く見える(コマンドは折り返しても読める)
 */
const cellLength = (t: string) =>
  stripInlineCode(t, "xx")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\*\*|\s/g, "").length
const sentences = (t: string) =>
  stripInlineCode(t, "x")
    .split(/(?<=[。!?])/)
    .filter((s) => s.replace(/[\s)）」]/g, "")).length

/**
 * 長いセル・項目のしきい値。表のセルとチェックリストの1項目は短い言い切りの句(目安 40 字・1文)にし、条件・理由・例外は別の列・入れ子・注記に分ける。
 * 60 字を超えるか、2文で 45 字を超えると知らせる。examples のセル・項目は 45 字未満、fixtures の2文のセルは 44 字まで(「同じ冪等キーで再送。3回失敗したら…」)。
 * 掛かるのは、長い文の折り返しを確かめる fixtures/text.md の3つのセルと、evals のケースの材料で2〜3文を詰めた「メモ」「コメント」の列の2つ
 */
const MAX_CELL = 60
const MAX_CELL_TWO = 45

export type LongCell = { line: number; column?: string; check: boolean }

/** 長い表のセル(見出しの行は除く)とチェックリストの項目。画像だけのセルは字数で折り返さないので見ない */
export function longCells(byPage: DocBlock[][]): LongCell[] {
  const out: LongCell[] = []
  const long = (t: string) => {
    if (/^!\[[^\]]*\]\([^)]*\)$/.test(t.trim())) return false
    const n = cellLength(t)
    return n > MAX_CELL || (n > MAX_CELL_TWO && sentences(t) >= 2)
  }
  const scan = (list: DocBlock[]) =>
    list.forEach((b) => {
      if (b.type === "compare") return b.parts.forEach(scan)
      if (b.type === "select") return b.items.forEach((x) => scan(x.parts))
      if (b.type !== "md") return
      let head: string[] | undefined
      b.text.split("\n").forEach((raw, k) => {
        const l = raw.replace(/^\s*>\s?/, "")
        if (!TABLE_ROW.test(l)) head = undefined
        const item = /^\s*[-*+]\s+\[[ xX]\]\s+(.*)$/.exec(l)
        if (item && long(item[1])) out.push({ line: b.line + k, check: true })
        if (!TABLE_ROW.test(l) || TABLE_RULE.test(l)) return
        // コードの中の |(シェルのパイプなど)は区切りにしない
        const row = l.trim().replace(/^\||\|$/g, "")
        const cuts = [...maskInlineCode(row).matchAll(/(?<!\\)\|/g)].map((m) => m.index)
        const cells = [-1, ...cuts].map((at, j) => row.slice(at + 1, cuts[j] ?? row.length).trim())
        if (!head) return void (head = cells)
        const seen = new Set<string>()
        cells.forEach((c, j) => {
          if (!long(c)) return
          const column = head?.[j]?.replace(/\*\*/g, "") || undefined
          // 同じ行に長いセルが2つあれば列ごとに知らせる(どの列を分けるかが読めるように)
          if (!seen.has(column ?? "")) out.push({ line: b.line + k, column, check: false })
          seen.add(column ?? "")
        })
      })
    })
  for (const blocks of byPage) scan(blocks)
  return out
}

export const longCellMessage = (x: LongCell) =>
  x.check
    ? "このチェックリストの項目は長い文です。1項目は短い言い切りの句(目安 40 字・1文)にし、条件や理由は入れ子の箇条書きか直前の注意に分けてください"
    : `${x.column ? `「${x.column}」の列の` : "この表の"}セルは長い文です。セルは短い言い切りの句(目安 40 字・1文)にし、条件や理由は別の列か表の下の箇条書きに分けてください`
