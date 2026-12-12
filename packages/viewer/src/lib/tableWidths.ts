/**
 * Markdown の表の列の幅の配り方。画面の表(components/Markdown の MdTable)と、画像の写しの表(lib/capture。写しは React が動かない DOM なので、
 * 画像の幅で組み直すときにここで配り直す)が同じ規則で配るよう、1か所に置く
 */

/** 列の幅の目安。min は途中で折らない語の幅(左右の余白込み)、max は1行に収める幅 */
export type TableCol = { min: number; max: number }

export function naturalTableWidth(cols: TableCol[]) {
  return cols.reduce((sum, c) => sum + c.max, 0)
}

/**
 * 表の列の幅を、本文の列の幅(width)の中に配る。
 * 1行に収まる短い列(1列あたりの取り分に入る列)は中身の幅のままにして折り返さず、残りを長い列に文字数(中身の幅)の比で配る
 * (表の自動の組み方は、短いセルを1語として決めた最小の幅が並ぶと本文の列からはみ出し、余りも短い列に回すので、長い説明の列が細く折れる)。
 * 長い列も最小の幅(いちばん長い語)より狭くはしない。それでも入らないときだけ、全体を縮めて列の中で折り返す
 */
export function columnWidths(cols: TableCol[], width: number) {
  const w = cols.map(() => 0)
  let open = cols.map((_, i) => i)
  let left = width
  for (let fixed = true; fixed && open.length;) {
    const share = left / open.length
    const fit = open.filter((i) => cols[i].max <= share)
    fixed = fit.length > 0
    for (const i of fit) left -= w[i] = cols[i].max
    open = open.filter((i) => !fit.includes(i))
  }
  if (!open.length) {
    // 全部の列が1行に収まる: 余りは中身の幅の比で配る(表は本文の列いっぱいに広げる)
    const sum = naturalTableWidth(cols)
    return w.map((x, i) => x + (left * cols[i].max) / sum)
  }
  while (open.length) {
    const sum = open.reduce((a, i) => a + cols[i].max, 0)
    const under = open.filter((i) => (left * cols[i].max) / sum < cols[i].min)
    if (!under.length) {
      for (const i of open) w[i] = (left * cols[i].max) / sum
      break
    }
    for (const i of under) left -= w[i] = cols[i].min
    open = open.filter((i) => !under.includes(i))
  }
  // 最小の幅(途中で折らない識別子・コード)の合計でも本文の列に入らないときだけ、全体を縮める。
  // そのときは最小の幅より狭くなった列(MdTable の tight)で、識別子を区切りの所でだけ折る(表は本文の列からはみ出させない)
  const total = w.reduce((a, x) => a + x, 0)
  return total > width ? w.map((x) => (x * width) / total) : w
}

/**
 * 表の組み方。width は枠線の内側の幅。内訳表(total。合計の行のある表)は中身が入るなら中身の幅(snug)、ほかは width に配る
 */
export function tableLayout(cols: TableCol[], width: number, total: boolean): { snug: boolean; natural: number; widths: number[] } {
  const natural = naturalTableWidth(cols)
  const snug = total && natural <= width
  return { snug, natural, widths: snug ? cols.map((c) => c.max) : columnWidths(cols, width) }
}
