import { columnKeys, columnRef, indexColumn, primaryKey, type ChangeKind, type Column, type IndexDef, type Table } from "@shinaps/devview-schema"
import { Clock, Database } from "lucide-react"
import { Fragment, useRef, useState } from "react"
import { Change, CHANGE_BORDER, DIFF_BG, DIFF_NUM, inlineIdOnly, KindIcon, panelClass, StatesMark, statesMarkWidth, STRUCK } from "../components/parts"
import { Prose } from "../components/Markdown"
import { IndexColumns } from "./Data"
import { LayoutProgress, useFitLayout, ZoomPane } from "../components/ZoomPane"
import { useOrient, useZoomFrameHeight } from "../lib/overlay"
import { type Aim, readCost } from "../lib/fit"
import { badgeWidth, FONT, rem, textWidth, useFontsVersion } from "../lib/measure"
import { CHANGE_LABEL } from "../lib/model"
import { roundedPath } from "../lib/path"
import type { Pt, Rect } from "../lib/geom"
import { orphanFreeWidth } from "../lib/boxGraph"
import { useSpecData } from "../lib/store"
import { cn } from "../lib/utils"
import { routeWires, type Side, type Wire } from "../lib/wire"

/** 箱の寸法(rem から取る)。見出しの行・列の行の高さと、左右の余白・列の間 */
const HEAD = rem(2.75)
const ROW = rem(2.125)
/** 左右に分けた箱の「変更前」「変更後」の見出しの帯の高さ */
const SUB = rem(1.5)
const PAD = rem(0.875)
/**
 * 列の説明(desc)とテーブルの説明・保持期限の文字。説明は新人が読む案内でいちばん大事なので、指を置かなくても
 * 列の下に常に出す(テーブルのカードと同じ規則)。箱の高さは ELK に渡す前に決めるので、同じ組み方の要素で実際に測る
 * (日本語の禁則で折り返しが変わるため、文字の幅の足し算では行数を当てられない)
 */
const DESC = "font-sans text-fine font-normal text-muted-foreground wrap-anywhere whitespace-normal"
/** 説明を、列名の行の中央(線のつく高さ)は変えずに、列名へ少し寄せる量と、説明の下の余白 */
const DESC_UP = rem(0.375)
const DESC_PB = rem(0.5)
/** 説明が長いときに箱を広げる上限。これより長い説明は折り返す(図が横に間延びしないように) */
const DESC_MAX = rem(22)
/** テーブルの説明・保持期限の帯の上下の余白と、保持期限の行の高さ */
const INFO_PY = rem(0.5)
const INFO_LINE = rem(1.25)
/** 見出しのコンポーネントのアイコン(KindIcon の sm)と、その横の間 */
const ICON = rem(1.5) + rem(0.5)
const GAP = rem(0.75)
/** 左右に分けた箱の行の頭の、−/+ の印の幅 */
const MARK = rem(1.25)
/** 変更のピルの幅(箱の幅を決めるときに使う)。描くピルと同じ文字で測る(決め打ちの幅だと、文字の幅が変わったときに箱からはみ出すか余る) */
const pillWidth = (change: ChangeKind) => badgeWidth(CHANGE_LABEL[change])
/** 線の端の印を置く、箱からの距離。印と「1」「N」の札が線の曲がり角にかからないよう、線は箱からこれ以上まっすぐ出す */
const END = rem(1.5)

type Rel = { id: string; from: string; fromCol: string; to: string; toCol?: string; one: boolean; optional: boolean; change?: ChangeKind }
/** split: 変更前後の左右表示で箱を左右に分けるときの片側の幅と、片側の中の列の幅 */
type Split = { half: number; keyW: number; nameW: number; typeW: number }
/**
 * 箱の寸法。info はテーブルの説明・保持期限の帯の高さ、tops は列の行ごとの上端(箱の上から)。
 * 説明のある列の行は説明の分だけ高いので、行の位置は1行ずつ持つ。descX は列の説明の始まり(列名の頭にそろえる)
 */
type Box = { t: Table; x: number; y: number; w: number; h: number; keyW: number; nameW: number; info: number; tops: number[]; descX: number; split?: Split }
type Laid = { width: number; height: number; boxes: Map<string, Box>; lines: Map<string, Pt[]> }
/** 1本の線の両端。a が親(参照される側)のテーブルと、線のつく高さ(箱の上から)、b が子(外部キーの側) */
type Tie = { id: string; group: string; a: string; ay: number; b: string; by: number; aSide?: Side; bSide?: Side }

/**
 * 左右に分けた箱で、片側にしかない列の行から出る線の辺。新規の列は変更後(右)の辺、削除の列と参照先を変えた前の線は変更前(左)の辺。
 * 反対側の辺から出すと、その側の空き行から線が出て、ない列の関係に見える。両側にある列はどちらの辺でもよい
 */
function splitSide(t: Table, col: Column | undefined, before = false): Side | undefined {
  if (!col || !isSplit(t)) return undefined
  if (before || col.change === "removed") return -1
  return col.change === "new" ? 1 : undefined
}

/**
 * 描く列(入れ子は ER図では出さない)と、外部キーから読む関係。参照先が描くテーブルにない線は引かない。
 * 変更の列で参照先が変わったなら、前の線を削除・今の線を新規として両方引く
 */
function relations(tables: Table[]): Rel[] {
  const names = new Set(tables.map((t) => t.name))
  const rel = (t: Table, c: Column, id: string, change?: ChangeKind, before = false): Rel[] => {
    const r = columnRef(c)
    if (!r) return []
    const [to, toCol] = names.has(r) ? [r, undefined] : [r.slice(0, r.lastIndexOf(".")), r.slice(r.lastIndexOf(".") + 1)]
    if (!names.has(to)) return []
    // 複合主キーの1列は単独では一意でないので、外部キーでも1対多(多対多の中間テーブルの線が「1」にならないように)
    const keys = columnKeys(c)
    // その列だけの一意の索引(indexes)も、列の UQ と同じく1対1
    const uniqueIndex = t.indexes.some((x) => x.unique && x.change !== (before ? "new" : "removed") && x.columns.length === 1 && indexColumn(x.columns[0]).name === c.name)
    const one = keys.includes("UQ") || uniqueIndex || (keys.includes("PK") && primaryKey(t).length < 2)
    return [{ id, from: t.name, fromCol: c.name, to, toCol, one, optional: !!c.null, change }]
  }
  return tables.flatMap((t) =>
    t.columns.flatMap((c) => {
      const was = { ...c, ...c.before }
      const moved = c.change === "modified" && columnRef(was) !== columnRef(c)
      // 変更の列の線は、線の両端の印(1対1か・NULL を許すか)が変わったときだけ色を付ける。索引を足した・型を変えただけの外部キーの線を
      // 琥珀にすると、関係が変わったように読めるため(参照先を変えたときは下で前と今の線を引く)
      if (!moved && c.change === "modified") {
        const [a] = rel(t, was, "", undefined, true)
        const [b] = rel(t, c, "")
        return rel(t, c, `${t.name}.${c.name}`, a && b && a.one === b.one && a.optional === b.optional ? undefined : "modified")
      }
      if (!moved) return rel(t, c, `${t.name}.${c.name}`, c.change)
      return [...rel(t, was, `${t.name}.${c.name}~before`, "removed", true), ...rel(t, c, `${t.name}.${c.name}`, "new")]
    }),
  )
}

/**
 * 箱を左右(変更前・変更後)に分けるテーブル: 列に変更があり、変更前と変更後の両方に列があるもの。
 * コードの差分の1枚表示と同じく、片側が丸ごと空になるテーブル(テーブルごと新規・削除)は分けず、1つの箱と見出しのピルで示す
 * (空の「変更前」の欄が幅の半分を取り、列が狭く詰まるため)
 */
const isSplit = (t: Table) =>
  t.change !== "new" && t.change !== "removed" && t.columns.some((c) => c.change) && t.columns.some((c) => c.change !== "new") && t.columns.some((c) => c.change !== "removed")

/** 索引の行の札。一意の索引は UQ */
const indexKind = (x: IndexDef) => (x.unique ? "UQ" : "IDX")
/** 索引の行の文字(幅を測るため。描くのは IndexColumns と同じ並び) */
const indexText = (x: IndexDef) => x.columns.join(", ")

/** 箱の片側の1行に並べる列の定義。変わったかは語の単位で比べる(参照先は線で見せるので行には出さないが、変わったかには含める) */
type Def = { keys: string; name: string; type: string; ref: string }
const def = (c: Pick<Column, "name" | "type" | "key" | "ref" | "null">): Def => ({
  keys: [...columnKeys(c), ...(columnRef(c) ? ["FK"] : [])].join(" "),
  name: c.name,
  type: c.type + (c.null ? " NULL" : ""),
  ref: columnRef(c) ?? "",
})
/** 変更前の定義。before に書いた属性だけ差し替える(書いていない属性は変わっていない)。名前を変えた列は前の名前(renamedFrom)で出す */
const beforeDef = (c: Column) => def({ ...c, ...c.before, name: c.renamedFrom ?? c.before?.name ?? c.name })
/** 行の印。`~` は両側にある列の変更(型・NULL・名前など)で、削除と追加の組に見えないよう両側を橙にする(クラス図の変更の印と同じ) */
type Kind = "-" | "+" | "~" | " "
/** 列名と、状態遷移図へ移る札の間(ml-1.5) */
const MARK_GAP = rem(0.375)
/** 列の行の左右。同じ列は同じ行に、片側にしかない列の反対側は空き行にする(ファイルの差分の左右表示と同じ)。両側にあって定義が違う列は変更の行 */
function sides(c: Column, table?: Table["change"]) {
  const left = table === "new" || c.change === "new" ? undefined : c.change === "modified" ? beforeDef(c) : def(c)
  const right = table === "removed" || c.change === "removed" ? undefined : def(c)
  const same = left && right && (["keys", "name", "type", "ref"] as const).every((a) => left[a] === right[a])
  const kind = (k: Kind) => (same ? " " : left && right ? "~" : k)
  return { left, right, kind: { left: kind("-"), right: kind("+") } }
}

const keysOf = (c: Column) => [...columnKeys(c), ...(columnRef(c) ? ["FK"] : [])]
/**
 * 箱に出す印。複合主キーの PK には「(複合)」を添え、1列だけで一意だと読み違えないようにする。
 * 変わったかの比べには付けない元の印を使う(複合かどうかで、変わっていない PK が光らないように)
 */
const keyLabel = (k: string, composite: boolean) => (k === "PK" && composite ? "PK(複合)" : k)
/** 左右に分けた箱の、変更前の主キーが複合か(変更前に主キーだった列が2つ以上) */
const compositeBefore = (t: Table) => t.change !== "new" && t.columns.filter((c) => c.change !== "new" && columnKeys({ ...c, ...c.before }).includes("PK")).length > 1

/** 説明の文字を、実際に描くのと同じ組み方・幅で置いて、高さを測る */
function measureText(text: string, width: number, className: string) {
  const el = document.createElement("div")
  el.className = className
  el.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;left:-99999px;top:0;width:${width}px`
  el.textContent = text
  document.body.append(el)
  const h = el.getBoundingClientRect().height
  el.remove()
  return h
}

/** 参照先の列。指定がなければ主キー(なければ見出し) */
const targetIndex = (t: Table, col?: string) => (col === undefined ? t.columns.findIndex((c) => columnKeys(c).includes("PK")) : t.columns.findIndex((c) => c.name === col))
/** 線をつける高さ。説明のある行でも、列名の行の中央にする(説明の下まで含めた中央だと、線が列名からずれる) */
const rowCenter = (i: number, tops: number[]) => (i < 0 ? HEAD / 2 : tops[i] + ROW / 2)

/**
 * 箱の並べ方。dir は流す向き: DOWN(縦)は列の幅(width)に入る少ない列に、参照される側を上にして積む。RIGHT(横)は参照の深さごとの列を、参照される側を左にして並べる。
 * limit は枠の高さ(図の高さの目安)。縦は列の数をこの高さに入る少なさにし、横は1つの深さの列がこれより高くなれば、同じ深さの列を隣に足して分ける
 */
/**
 * wrap: 横に流した並びが枠の幅に入らないとき、段に折り返した並びも候補にするか(手で横を選んだ大きく見る画面では折り返さず、横に送って見る)。
 * fewest: 縦を、枠の高さに入るいちばん少ない列の数だけで並べるか(手で縦を選んだら、線のために列を増やして横長にしない)
 */
type Plan = { dir: Aim["dir"]; width: number; limit: number; wrap: boolean; fewest: boolean }

/**
 * テーブルを流す向き(aim.dir)と列の幅(aim.width)に合わせて並べ(place)、線を直交で引く(routeWires)。
 * 線は、参照される列の行と外部キーの列の行を、両端の箱の近いほうの辺(左右)どうしで結ぶ。
 * 1つのテーブルに入る線は列の行ごとに分かれ、同じ親の列から出る線だけが幹を共有する。
 * 層に分けて並べる配置(ELK)は使わない: つながりの深さだけ段が増えて縦1列に伸び、層をまたぐ線が図の外周を回るため
 */
async function layout(tables: Table[], rels: Rel[], aim: Plan, stores: Map<string, string>, plain: (text: string) => string, states: Set<string>): Promise<Laid> {
  // 説明の高さを測るので、文字の形が決まってから並べる
  await document.fonts?.ready
  const sizes = new Map(
    tables.map((t) => {
      const split = isSplit(t)
      const descs = t.columns
        .map((c) => c.desc)
        .filter(Boolean)
        .map(plain)
      const descW = Math.max(0, ...descs.map((d) => textWidth(d, FONT.fine, 400)))
      const tableDescW = t.desc ? textWidth(plain(t.desc), FONT.fine, 400) : 0
      const retW = t.retention ? rem(1.25) + textWidth(`保持期限 ${plain(t.retention)}`, FONT.fine, 400) : 0
      // 索引の行: 札・列の並び・ピル(新規・削除など)
      const idxW = Math.max(
        0,
        ...t.indexes.map(
          (x) => textWidth(indexKind(x), FONT.fine, 600, true) + GAP / 2 + textWidth(indexText(x), FONT.fine, 400, true) + (x.change ? GAP / 2 + pillWidth(x.change) : 0),
        ),
      )
      const store = stores.size > 1 ? (stores.get(t.store) ?? t.store) : ""
      const head =
        PAD * 2 +
        (store ? ICON : 0) +
        textWidth(t.name, FONT.base, 600) +
        (store ? GAP + textWidth(store, FONT.fine, 400) : 0) +
        (shownChange(t) ? pillWidth(shownChange(t)!) + GAP : 0)
      const info = (w: number) => Math.min(DESC_MAX, Math.max(w, 0)) + PAD * 2
      let keyW: number, nameW: number, w: number, descX: number
      let sp: Split | undefined = undefined
      if (split) {
        // 片側: 印・キー・列名・型。左右どちらの定義も入る幅にする
        const defs = t.columns.flatMap((c) => [def(c), beforeDef(c)])
        const composite = primaryKey(t).length > 1 || compositeBefore(t)
        keyW = Math.max(
          0,
          ...defs.map((d) =>
            d.keys
              ? textWidth(
                  d.keys
                    .split(" ")
                    .map((k) => keyLabel(k, composite))
                    .join(" "),
                  FONT.fine,
                  600,
                  true,
                ) + rem(0.25)
              : 0,
          ),
        )
        nameW = Math.max(
          0,
          ...defs.map((d) => textWidth(d.name, FONT.sm, 500, true) + rem(0.25)),
          // 状態遷移図へ移る札は、今の側の名前の後ろに出す
          ...t.columns.filter((c) => states.has(`${t.name}.${c.name}`)).map((c) => textWidth(c.name, FONT.sm, 500, true) + MARK_GAP + statesMarkWidth() + rem(0.25)),
        )
        const typeW = Math.max(0, ...defs.map((d) => textWidth(d.type, FONT.sm, 400, true) + rem(0.5)))
        const half = Math.ceil(MARK + (keyW ? keyW + GAP : 0) + nameW + GAP + typeW + PAD)
        // 列の説明は片側(今の定義の側)の列名の頭にそろえて出す。片側の幅は説明のために少しだけ広げ、長い説明は折り返す
        descX = MARK + (keyW ? keyW + GAP : 0)
        const descHalf = descs.length ? Math.min(DESC_MAX / 2, descW) + descX + PAD : 0
        w = Math.ceil(Math.max(head, 2 * half, 2 * descHalf, info(tableDescW), info(retW), info(idxW)))
        // 左右の片側は、箱の枠(左右 1px ずつ)の内側を半分ずつ使う(枠の分まで並べると、右の側の端が枠で切れる)
        sp = { half: (w - 2) / 2, keyW, nameW, typeW }
      } else {
        const composite = primaryKey(t).length > 1
        keyW = Math.max(
          0,
          ...t.columns.map((c) =>
            keysOf(c).length
              ? textWidth(
                  keysOf(c)
                    .map((k) => keyLabel(k, composite))
                    .join(" "),
                  FONT.fine,
                  600,
                  true,
                )
              : 0,
          ),
        )
        nameW = Math.max(0, ...t.columns.map((c) => textWidth(c.name, FONT.sm, 500, true) + (states.has(`${t.name}.${c.name}`) ? MARK_GAP + statesMarkWidth() : 0)))
        const typeW = Math.max(0, ...t.columns.map((c) => textWidth(c.type + (c.null ? " NULL" : ""), FONT.sm, 400, true)))
        descX = PAD + (keyW ? keyW + GAP : 0)
        const body = descX + nameW + GAP + typeW + PAD
        w = Math.ceil(Math.max(rem(13), body, head, info(tableDescW), info(retW), info(idxW), descs.length ? Math.min(DESC_MAX, descW) + descX + PAD : 0))
      }
      // 列とテーブルの説明の最後の行に 1〜2 字だけが落ちる幅なら、1行少なく収まる所まで箱を広げる
      for (const d of descs) {
        const c = (sp ? (w - 2) / 2 : w - 2) - descX - PAD
        const wider = orphanFreeWidth(d, c, DESC, (sp ? DESC_MAX / 2 : DESC_MAX) * 1.3)
        if (wider > c) w = Math.ceil(sp ? 2 * (wider + descX + PAD) + 2 : wider + descX + PAD + 2)
      }
      if (t.desc) {
        const c = w - 2 - PAD * 2
        const wider = orphanFreeWidth(plain(t.desc), c, DESC, DESC_MAX * 1.3)
        if (wider > c) w = Math.ceil(wider + PAD * 2 + 2)
      }
      if (sp) sp = { ...sp, half: (w - 2) / 2 }
      // 文字が並ぶ幅は、箱の枠(左右 1px ずつ)の内側で測る(枠の分だけ広く測ると、描いたときに1行多く折り返して切れる)
      const inner = w - 2
      const infoH =
        t.desc || t.retention || t.indexes.length
          ? INFO_PY * 2 + (t.desc ? measureText(plain(t.desc), inner - PAD * 2, DESC) : 0) + (t.retention ? INFO_LINE : 0) + t.indexes.length * INFO_LINE
          : 0
      const tops: number[] = []
      let y = HEAD + infoH + (split ? SUB : 0)
      for (const c of t.columns) {
        tops.push(y)
        // 左右に分けた箱では、説明は片側の幅に収める
        y += ROW + (c.desc ? measureText(plain(c.desc), (sp ? sp.half : inner) - descX - PAD, DESC) - DESC_UP + DESC_PB : 0)
      }
      // 箱の枠(上下 1px ずつ)の分を足す。足さないと最後の行の説明の下が枠の内側で切れる
      const h = Math.ceil((t.columns.length ? y : y + ROW) + 2)
      return [t.name, { keyW, nameW, w, h, info: infoH, tops, descX, split: sp }]
    }),
  )
  const byName = new Map(tables.map((t) => [t.name, t]))
  // 参照先を変えた外部キーは、同じ列の行に前の線(削除)と今の線(新規)の2本が入る。重ならないよう、前の線を少し上に、今の線を少し下にずらす
  const rowOf = (r: Rel) => byName.get(r.from)!.columns.findIndex((c) => c.name === r.fromCol)
  const twice = new Set(rels.filter((r, i) => rels.findIndex((q) => q.from === r.from && q.fromCol === r.fromCol) !== i).map((r) => `${r.from}.${r.fromCol}`))
  // 線の両端の、箱の上からの高さ(a が親・b が子)。配置の縦の位置合わせにも使う
  const ties: Tie[] = rels.map((r) => {
    const ti = targetIndex(byName.get(r.to)!, r.toCol)
    const shift = twice.has(`${r.from}.${r.fromCol}`) ? (r.change === "removed" ? -TWIN : TWIN) : 0
    const [to, from] = [byName.get(r.to)!, byName.get(r.from)!]
    const aSide = splitSide(to, to.columns[ti])
    const bSide = splitSide(from, from.columns[rowOf(r)], r.id.endsWith("~before"))
    return {
      id: r.id,
      group: `${r.to}:${ti}`,
      a: r.to,
      ay: rowCenter(ti, sizes.get(r.to)!.tops),
      b: r.from,
      by: rowCenter(rowOf(r), sizes.get(r.from)!.tops) + shift,
      aSide,
      bSide,
    }
  })
  const route = (pos: Map<string, Pt>) => {
    const names = [...pos.keys()]
    const rects: Rect[] = names.map((n) => ({ ...pos.get(n)!, w: sizes.get(n)!.w, h: sizes.get(n)!.h }))
    const at = new Map(names.map((n, i) => [n, i]))
    const wires: Wire[] = ties.map((t) => {
      const end = (name: string, y: number, side?: Side) => ({ rect: at.get(name)!, y: pos.get(name)!.y + y, side })
      return { id: t.id, group: t.group, from: end(t.a, t.ay, t.aSide), to: end(t.b, t.by, t.bSide) }
    })
    // 揃った線(両端が同じ高さ)を先に引き、ほかの線に道をふさがれずに水平の直線で引けるようにする。
    // 残りは近いテーブルどうしの線から引く(先に引いた線ほど短い道を取れるので、短く引ける線に譲る)。同じ親から出る線は続けて引き、幹を共有させる
    const level = (w: Wire) => (Math.abs(w.from.y - w.to.y) < 0.5 && w.from.rect !== w.to.rect ? 0 : 1)
    const dist = (w: Wire) => {
      const a = rects[w.from.rect],
        b = rects[w.to.rect]
      return Math.abs(a.x + a.w / 2 - b.x - b.w / 2) + Math.abs(w.from.y - w.to.y)
    }
    const near = new Map<string, number>()
    for (const w of wires) near.set(w.group, Math.min(near.get(w.group) ?? Infinity, dist(w)))
    wires.sort((a, b) => level(a) - level(b) || near.get(a.group)! - near.get(b.group)! || a.group.localeCompare(b.group) || dist(a) - dist(b))
    const right = Math.max(0, ...rects.map((r) => r.x + r.w))
    const bottom = Math.max(0, ...rects.map((r) => r.y + r.h))
    // 線を通す範囲は列の幅まで。線のつく箱が列の幅いっぱいで、どちらの脇にも端の印と札の入る幅(ROOM)がなければ、右の脇の分だけ列の外へ広げる
    // (まっすぐな部分を短くして中に収めると、印と札が曲がり角の先の枠の外へはみ出す。図は列より広くなり、枠の中を横に送って見る)
    const col = aim.width - 2 * MARGIN
    const wired = new Set(ties.flatMap((t) => [t.a, t.b]))
    const tight = names.some((n, i) => wired.has(n) && rects[i].x < STUB + WIRE_CELL && col - (rects[i].x + rects[i].w) < STUB + WIRE_CELL)
    const room = Math.max(col, right + (tight ? ROOM : 0))
    // 端の札(「1」「0..1」「N」)の置き場所を、ほかの線が通りにくくする。札は箱から END の所の線の上側に置く(RelLine)ので、
    // 箱の脇の狭い通り道を縦に走る線が札の上を通ると、札が線に切られて読めない(左右どちらの辺から出るかは引くまで決まらないので、両側を見る)
    // 同じ列から出る線の束の親の札は、いなくてもよい線と必ずいる線が混ざると「1・0..1」と2つ書く(ErCanvas)
    const kinds = new Map<string, Set<boolean>>()
    ties.forEach((t, i) => kinds.set(t.group, (kinds.get(t.group) ?? new Set()).add(rels[i].optional)))
    const tags = ties.flatMap((t) =>
      (
        [
          [t.a, t.ay, t.aSide, kinds.get(t.group)!.size > 1 ? "1・0..1" : "0..1"],
          [t.b, t.by, t.bSide, "N"],
        ] as const
      ).flatMap(([name, y, side, text]) => {
        const r = rects[at.get(name)!]
        const half = textWidth(text, FONT.fine, 600) / 2 + 3
        const top = r.y + y - rem(0.5) - FONT.fine
        return ((side ? [side] : [-1, 1]) as Side[]).map((sd) => {
          const cx = sd === 1 ? r.x + r.w + END : r.x - END
          return { l: cx - half, r: cx + half, t: top, b: top + FONT.fine + 3 }
        })
      }),
    )
    const onTag = (x: number, y: number) => (tags.some((g) => x > g.l - WIRE_CELL / 2 && x < g.r + WIRE_CELL / 2 && y > g.t && y < g.b) ? TAG_COST : 0)
    const routed = routeWires(rects, wires, { x: 0, y: -GAP_Y, w: room, h: bottom + 2 * GAP_Y }, { stub: STUB, detour: DETOUR, extra: onTag })
    return { names, rects, routed, bottom }
  }
  // 縦の位置合わせは、揃えた線のために箱を下げると、ほかの線の道が長くなり曲がりが増えることがある。
  // 並びの候補(縦なら列の数ごと)を、揃えた並びと揃えない並び(列の順番だけ)の両方で線を引き、線がいちばんたどりやすいもの
  // (交わり・曲がり・長さ。readCost。同じなら低いほう)を使う
  const all = [...place(tables, rels, sizes, aim, ties), ...place(tables, rels, sizes, aim, [])].map(route)
  // 枠の幅に入る並びがあれば、その中から選ぶ(折り返さない横の帯は、線は少なくても枠をはみ出す)
  const inside = all.filter((c) => Math.max(...c.rects.map((r) => r.x + r.w)) <= aim.width - 2 * MARGIN + 1)
  const tried = aim.wrap && inside.length ? inside : all
  const score = (c: (typeof tried)[number]) => readCost([...c.routed.values()])
  const { names, rects, routed } = tried.reduce((b, c) => (score(c) < score(b) - 0.5 || (Math.abs(score(c) - score(b)) <= 0.5 && c.bottom < b.bottom) ? c : b))
  // 箱と線の全体を、余白を付けて左上から置く
  // 線の両端の札(親の側の「1」「0..1」、子の側の「1」「N」)は、箱から線に沿って置き(RelLine)、まっすぐな部分の先へ横に広がることがあるので、その分も図の範囲に入れる
  const byId = new Map(rels.map((r) => [r.id, r]))
  const reach = (text: string, at: number) => at + textWidth(text, FONT.fine, 600) / 2 + 2
  const labels = [...routed].flatMap(([id, ps]) => {
    const r = byId.get(id)
    if (!r || ps.length < 2) return []
    const ends = [
      { p: ps[0], q: ps[1], d: reach(r.optional ? "0..1" : "1", r.optional ? END + rem(0.5) : END) },
      { p: ps[ps.length - 1], q: ps[ps.length - 2], d: reach(r.one ? "1" : "N", END) },
    ]
    return ends.filter((e) => Math.abs(e.q.y - e.p.y) < 0.5).map((e) => ({ x: e.p.x + Math.sign(e.q.x - e.p.x) * e.d, y: e.p.y }))
  })
  const pts = [...routed.values()].flat().concat(labels)
  const minX = Math.min(...rects.map((r) => r.x), ...pts.map((p) => p.x)) - MARGIN
  const minY = Math.min(...rects.map((r) => r.y), ...pts.map((p) => p.y)) - MARGIN
  const maxX = Math.max(...rects.map((r) => r.x + r.w), ...pts.map((p) => p.x)) + MARGIN
  const maxY = Math.max(...rects.map((r) => r.y + r.h), ...pts.map((p) => p.y)) + MARGIN
  const boxes = new Map(names.map((n, i) => [n, { t: byName.get(n)!, ...sizes.get(n)!, x: rects[i].x - minX, y: rects[i].y - minY }]))
  const lines = new Map([...routed].map(([id, ps]) => [id, ps.map((p) => ({ x: p.x - minX, y: p.y - minY }))]))
  return { width: Math.ceil(maxX - minX), height: Math.ceil(maxY - minY), boxes, lines }
}

/** 箱の並びの間(横・縦)。横の間は線の通り道なので、縦の間より広くとる */
const GAP_X = rem(6)
const GAP_Y = rem(3)
/** 線が箱からまっすぐ出る長さ。端の印と「1」「N」の札を、線の曲がり角にかからない所に置く */
const STUB = END + rem(0.5)
/** 横に何も並ばない箱の脇に、線を通すのに要る幅 */
const ROOM = STUB + rem(1.5)
/** 端の札の上の升に入る重さ。別の線と重なる升(lib/wire の OVERLAP)と同じくらい重くし、遠回りしてでも札を避ける */
const TAG_COST = 40
/** 線を引く升の大きさ(lib/wire)。辺から出す升は、まっすぐな部分(STUB)の先にもう1升要る */
const WIRE_CELL = 8
/** 線が両端の箱を囲む矩形からはみ出してよい量。これより遠回りする線は作らない(図の外周を大回りしないため) */
const DETOUR = rem(4)
/** 図の外側の余白。枠(ZoomPane)にも余白があるので、ここは小さくし、広い箱の脇に線を通す幅を残す */
const MARGIN = rem(0.25)
/** 同じ列の行に入る2本の線(参照先を変えた外部キーの前と今)の、行の中央からのずれ */
const TWIN = rem(0.3125)

/**
 * 参照の深さ。ほかを参照しないテーブルが 0、参照するテーブルは参照先のいちばん深いものより1つ深い。参照されるだけで深さ 0 のテーブルは、
 * 参照する側のいちばん浅いものの1つ手前に寄せる(離れた列を越える線を減らす)。循環する参照は、たどっている途中へ戻る辺を無視して切る。
 * なくなる関係(削除の列・参照先を変えた前の線)は深さを決めない(今の関係と合わせて循環したり、箱が古い参照先の側に寄ったりしないように)
 */
function depths(tables: Table[], rels: Rel[]) {
  const parents = new Map(tables.map((t) => [t.name, [] as string[]]))
  const children = new Map(tables.map((t) => [t.name, [] as string[]]))
  for (const r of rels) {
    if (r.from === r.to || r.change === "removed") continue
    parents.get(r.from)!.push(r.to)
    children.get(r.to)!.push(r.from)
  }
  const d = new Map<string, number>()
  const path = new Set<string>()
  const visit = (n: string): number => {
    if (d.has(n)) return d.get(n)!
    if (path.has(n)) return -1
    path.add(n)
    let v = 0
    for (const p of parents.get(n)!) v = Math.max(v, visit(p) + 1)
    path.delete(n)
    d.set(n, v)
    return v
  }
  for (const t of tables) visit(t.name)
  for (const t of tables) {
    const kids = children.get(t.name)!
    if (d.get(t.name) === 0 && !parents.get(t.name)!.length && kids.length) d.set(t.name, Math.max(0, Math.min(...kids.map((k) => d.get(k)!)) - 1))
  }
  return d
}

/**
 * テーブルの箱の位置。列と列の間は上から下まで空けておき、線の通り道にする。左端の列の箱は右に、
 * 右端の列の箱は左に寄せ、通り道の両側に箱の辺が並ぶようにする(線が短く、箱の近い辺どうしで結べる)。
 * どちらの向きでも、列の並びの順番(orderColumns)と列の中の箱の縦の位置(alignRows)で、揃えられる線を水平の直線にする。
 *
 * 縦(DOWN): 参照の多いテーブルから、つながる順(幅優先)に、参照される側を上にして並べ、列の幅(width)に入るだけの縦の列に詰める
 * (次の箱は、いちばん短い列の下へ)。列に入らない広い箱は、列の上と下に1つずつ積む(列の途中に置くと、通り道がふさがり、上下の箱を結ぶ線が図の外周を回る)。
 * 列の数は、枠の高さ(limit)に入るいちばん少ない数にする(縦に読む配置なので、入るなら横に広げない)。どれでも入らなければ、図がいちばん低くなるもの
 * (1割も低くならないなら少ないほう。列が多いほど、離れた列を結ぶ線が増えるため)。
 * 横(RIGHT): 参照の深さ(depths)ごとに1つの列にし、参照される側を左に並べる(線は左の親から右の子へ流れる)。列の中は、つながる左の箱の並びの平均の順にする
 * (線が交差しにくい)。列が枠の高さより高くなる深さは、同じ深さの列を隣に足して分ける。並びの順番を変えるのは同じ深さの列の中だけ(左から右への向きを保つ)
 */
function place(tables: Table[], rels: Rel[], sizes: Map<string, { w: number; h: number }>, aim: Plan, ties: Tie[]) {
  const { width, limit } = aim
  // 箱を並べる幅。列に並べる箱は、外側の辺に少しだけ線を通す余白を残す(線はおもに列の間を通る)
  const hard = width - 2 * MARGIN
  const soft = hard - rem(2)
  const adj = new Map(tables.map((t) => [t.name, new Set<string>()]))
  for (const r of rels) {
    if (r.from === r.to) continue
    adj.get(r.from)!.add(r.to)
    adj.get(r.to)!.add(r.from)
  }
  const order = new Map(tables.map((t, i) => [t.name, i]))
  const byDeg = (a: string, b: string) => adj.get(b)!.size - adj.get(a)!.size || order.get(a)! - order.get(b)!
  /** roots から、つながる順(幅優先)。つながらないテーブルは、参照の多いものから同じように続ける */
  const bfs = (roots: string[]) => {
    const seq: string[] = []
    const seen = new Set<string>()
    for (const root of [...roots, ...[...adj.keys()].sort(byDeg)]) {
      if (seen.has(root)) continue
      seen.add(root)
      const queue = [root]
      while (queue.length) {
        const t = queue.shift()!
        seq.push(t)
        for (const u of [...adj.get(t)!].sort(byDeg)) {
          if (seen.has(u)) continue
          seen.add(u)
          queue.push(u)
        }
      }
    }
    return seq
  }
  const depth = depths(tables, rels)
  // 参照される側を先に(同じ深さの中はつながる順)
  const seq = bfs([]).sort((a, b) => depth.get(a)! - depth.get(b)!)
  const w = (n: string) => sizes.get(n)!.w
  const h = (n: string) => sizes.get(n)!.h
  /** roots からの、つながりをたどった距離 */
  const hops = (roots: string[]) => {
    const d = new Map(roots.map((r) => [r, 0]))
    const queue = [...roots]
    while (queue.length) {
      const t = queue.shift()!
      for (const u of adj.get(t)!) {
        if (d.has(u)) continue
        d.set(u, d.get(t)! + 1)
        queue.push(u)
      }
    }
    return (n: string) => d.get(n) ?? Infinity
  }
  const plan = (k: number) => {
    const colW = (soft - (k - 1) * GAP_X) / k
    const fits = k === 1 ? seq : seq.filter((n) => w(n) <= colW)
    // 列に入らない広い箱は、列の外側へ積む(脇に線を通す幅のない広い箱を図の端に置き、列と広い箱を結ぶ線が、ほかの広い箱の脇を回らずに済む)。
    // 参照される側を上にする向きを保つよう、列の箱の深さの真ん中より浅い箱は列の上に、深い箱は列の下に、浅いものから積む
    const mid = [...fits].map((n) => depth.get(n)!).sort((a, b) => a - b)[Math.floor(fits.length / 2)] ?? 0
    const wide = seq.filter((n) => !fits.includes(n))
    // 下に積む広い箱を参照する(深い側の)箱と、上に積む広い箱が参照する(浅い側の)箱も、同じ側へ一緒に積む。
    // 列に残すと、広い箱より上の列にその子が、下の列にその親が来て、参照される側を上にする向きが逆になり、線が広い箱を回り込んで交わる
    const kin = (from: Set<string>, up: boolean) => {
      const out = new Set(from)
      for (let grew = true; grew;) {
        grew = false
        for (const r of rels) {
          if (r.from === r.to || r.change === "removed") continue
          const [have, add] = up ? [r.from, r.to] : [r.to, r.from]
          if (out.has(have) && !out.has(add) && fits.includes(add)) {
            out.add(add)
            grew = true
          }
        }
      }
      return out
    }
    const byDepth = (a: string, b: string) => depth.get(a)! - depth.get(b)! || w(b) - w(a)
    const downSet = kin(new Set(wide.filter((n) => depth.get(n)! >= mid)), false)
    const upSet = kin(new Set(wide.filter((n) => depth.get(n)! < mid)), true)
    // 両側に引かれる箱(上の広い箱の親で、下の広い箱の子でもある)は列に残す
    const above = [...upSet].filter((n) => !downSet.has(n) || wide.includes(n)).sort(byDepth)
    const below = [...downSet].filter((n) => !upSet.has(n) || wide.includes(n)).sort(byDepth)
    const inCols = fits.filter((n) => !above.includes(n) && !below.includes(n))
    // 同じ深さの中では、上の広い箱とつながるテーブルほど列の上に、下の広い箱とつながるテーブルほど列の下に置く
    const up = hops(above),
      down = hops(below)
    // 近さは距離の逆数(つながらなければ 0)。上に近いほど小さく、下に近いほど大きい
    const lean = (n: string) => 1 / down(n) - 1 / up(n)
    const fill = [...inCols].sort((a, b) => depth.get(a)! - depth.get(b)! || lean(a) - lean(b))
    const cols: string[][] = Array.from({ length: k }, () => [])
    const tall = Array<number>(k).fill(0)
    for (const n of fill) {
      // 次の箱は、いちばん短い列の下へ
      const c = tall.indexOf(Math.min(...tall))
      cols[c].push(n)
      tall[c] += h(n) + GAP_Y
    }
    const used = cols.filter((c) => c.length)
    const stack = (ns: string[]) => ns.reduce((a, n) => a + h(n) + GAP_Y, 0)
    return { cols: used, above, below, height: stack(above) + Math.max(0, ...tall) + stack(below) - GAP_Y, ok: k === 1 || used.length === k }
  }
  const layered = () => {
    const layers: string[][] = []
    for (const n of seq) (layers[depth.get(n)!] ??= []).push(n)
    const at = new Map<string, number>()
    const cols: string[][] = []
    const groups: number[] = []
    layers.filter(Boolean).forEach((layer, g) => {
      // つながる左の箱の並びの平均。左につながらない箱は、元の並び(つながる順)のまま後ろへ
      const bary = (n: string) => {
        const ps = [...adj.get(n)!].filter((u) => at.has(u)).map((u) => at.get(u)!)
        return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : Infinity
      }
      const sorted = layer
        .map((n, i) => ({ n, i, b: bary(n) }))
        .sort((a, b) => a.b - b.b || a.i - b.i)
        .map((x) => x.n)
      const total = sorted.reduce((a, n) => a + h(n) + GAP_Y, 0) - GAP_Y
      const k = Math.max(1, Math.ceil(total / Math.max(limit, ...sorted.map(h))))
      // 同じ深さの箱を、並びの順のまま k 個の列へ、高さがほぼ等しくなるよう分ける(箱の真ん中が次の列の分に入ったら次の列へ)
      let cur: string[] = []
      let acc = 0
      let made = 0
      for (const n of sorted) {
        if (cur.length && made < k - 1 && acc + h(n) / 2 > total / k) {
          cols.push(cur)
          groups.push(g)
          made++
          cur = []
          acc = 0
        }
        cur.push(n)
        acc += h(n) + GAP_Y
      }
      cols.push(cur)
      groups.push(g)
      cols.flat().forEach((n, i) => at.set(n, i))
    })
    return { cols, groups, above: [] as string[], below: [] as string[] }
  }
  // 縦の候補: 枠の高さ(limit)に入る列の数の並びを全部返し、どれが読みやすいかは線を引いてから比べる(layout)。
  // 列の数で線の交わり方が大きく変わり、いちばん少ない列の数がいちばん読みやすいとは限らないため。
  // どれも入らなければ、図がいちばん低くなるもの(1割も低くならないなら少ないほう。列が多いほど、離れた列を結ぶ線が増えるため)
  const chooseDown = () => {
    let best = plan(1)
    const fit = best.height <= limit ? [best] : []
    if (fit.length && aim.fewest) return fit
    for (let k = 2; (soft - (k - 1) * GAP_X) / k >= Math.min(...seq.map(w)); k++) {
      const p = plan(k)
      if (!p.ok) continue
      if (p.height <= limit) {
        fit.push(p)
        if (aim.fewest) break
      } else if (!fit.length && p.height < best.height * 0.9) best = p
    }
    return fit.length ? fit : [best]
  }
  const plans = aim.dir === "RIGHT" ? [layered()] : chooseDown().map((p) => ({ ...p, groups: undefined }))
  const out = plans.map((best) => posOf(best, [orderColumns(best.cols, rels, best.groups)]))
  // 横に流した並びが枠の幅に入らなければ、参照の深さの順のまま、幅に入るだけの列ずつの段に折り返した並びも候補にする
  // (左から右へ読む向きを保ったまま、細長い帯にせず枠の形に近づける。どちらを使うかは線を引いてから layout が決める)
  if (aim.dir === "RIGHT" && aim.wrap) {
    const best = plans[0]
    const cols = orderColumns(best.cols, rels, best.groups)
    const span = (cs: string[][]) => cs.reduce((a, c) => a + Math.max(...c.map(w)), 0) + (cs.length - 1) * GAP_X
    if (span(cols) > soft && cols.length > 1) {
      const bands: string[][][] = [[]]
      for (const c of cols) {
        const cur = bands[bands.length - 1]
        if (cur.length && span([...cur, c]) > soft) bands.push([c])
        else cur.push(c)
      }
      if (bands.length > 1) out.push(posOf(best, bands))
    }
  }
  return out
  /** 箱の位置。bands は横に並べる列の段(上から下へ積む)。段ごとに、列の中の箱の縦の位置を揃える */
  function posOf(best: { above: string[]; below: string[] }, bands: string[][][]) {
    const pos = new Map<string, { x: number; y: number }>()
    let y = 0
    const stack = (ns: string[]) => {
      for (const n of ns) {
        // 真ん中に置く。両脇に線を通す幅がなければ、右の脇だけでも空ける
        pos.set(n, { x: Math.max(0, Math.min((hard - w(n)) / 2, hard - w(n) - ROOM)), y })
        y += h(n) + GAP_Y
      }
    }
    stack(best.above)
    for (const cols of bands) {
      // 列の中の箱の縦の位置(つながる行の高さを揃える)
      const ys = alignRows(cols, h, ties)
      const colW = cols.map((c) => Math.max(...c.map(w)))
      // 列の並びは真ん中に置く。両脇に線を通す幅がなければ、右の脇だけでも空ける(広い箱の積みと同じ)
      const total = colW.reduce((a, b) => a + b, 0) + (colW.length - 1) * GAP_X
      let x = Math.max(0, Math.min((hard - total) / 2, hard - total - ROOM))
      const top = y
      cols.forEach((c, i) => {
        for (const n of c) {
          // 左端の列は右へ、右端の列は左へ、間の列は真ん中に寄せる
          const slack = colW[i] - w(n)
          const dx = cols.length === 1 ? slack / 2 : i === 0 ? slack : i === cols.length - 1 ? 0 : slack / 2
          pos.set(n, { x: x + dx, y: top + ys.get(n)! })
          y = Math.max(y, top + ys.get(n)! + h(n) + GAP_Y)
        }
        x += colW[i] + GAP_X
      })
    }
    stack(best.below)
    return pos
  }
}

/**
 * 列の並びの順番。線でつながる箱どうしが隣り合う列に来るよう、列を並べ替える(間の列を越える線は、
 * 間の列の箱の上下を回り込む)。越える列の数の合計がいちばん少ない並びにし、同じなら線の横の長さの合計が短いもの、
 * それも同じなら元の並び(参照の多いテーブルからつながる順)に近いものを選ぶ。列の中の箱と列の幅は変えない。
 * groups(横の配置の、列ごとの参照の深さ)があれば、同じ深さの列の中だけで並べ替える(参照される側を左に置く向きを保つ)
 */
function orderColumns(cols: string[][], rels: Rel[], groups?: number[]) {
  const runs = groups ? [...new Set(groups)].map((g) => cols.map((_, i) => i).filter((i) => groups[i] === g)) : [cols.map((_, i) => i)]
  const perms = (xs: number[]): number[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])))
  const fact = (n: number): number => (n <= 1 ? 1 : n * fact(n - 1))
  // 3列より少ない並びは入れ替えても越える列が変わらない。並べ方が 7 列の分(5040)より多いときは元のまま(列の幅の決まりで、ふつうはそこまで並ばない)
  const count = runs.reduce((a, r) => a * fact(r.length), 1)
  if (cols.length < 3 || count <= 1 || count > fact(7)) return cols
  const col = new Map(cols.flatMap((c, i) => c.map((n) => [n, i] as const)))
  const pairs = rels.filter((r) => r.from !== r.to && col.has(r.from) && col.has(r.to)).map((r) => [col.get(r.from)!, col.get(r.to)!] as const)
  // perm[i] は i 番目に置く元の列。at[元の列] は置く位置
  const cost = (perm: number[]) => {
    const at = perm.reduce<number[]>((a, c, i) => ((a[c] = i), a), [])
    let over = 0,
      span = 0
    for (const [a, b] of pairs) {
      const d = Math.abs(at[a] - at[b])
      over += Math.max(0, d - 1)
      span += d
    }
    return over * 1000 + span
  }
  // 深さごとの並べ方の組み合わせ。元の並びが最初に来るので、同じ重さなら元の並びを保つ
  const all = runs.reduce<number[][]>((acc, r) => acc.flatMap((head) => perms(r).map((p) => [...head, ...p])), [[]])
  let best = cols.map((_, i) => i)
  let low = cost(best)
  for (const p of all) {
    const c = cost(p)
    if (c < low) [best, low] = [p, c]
  }
  return best.map((i) => cols[i])
}

/**
 * 縦の位置合わせで、列の部分の高さを伸ばしてよい上限(詰めて並べた高さの2割か、ALIGN_ROOM の大きいほう)。
 * 揃った線は曲がりが2つ減るが、箱を下げた分だけ空きが増え、図が1画面に入らなくなると全体を見渡せなくなる。
 * 2割までなら、空きより線のたどりやすさが勝つ。小さな図は割合では1行も下げられないので、行3つ分ほど(ALIGN_ROOM)までは伸ばしてよい
 */
const ALIGN_GROW = 1.2
const ALIGN_ROOM = rem(6)

/**
 * 列の中の箱の縦の位置(列の部分の上からの高さ)。隣り合う列の箱を結ぶ線は、両端の行の高さが揃えば水平の直線で引ける
 * (揃わない線は、行の高さの差を縦に渡るので2回曲がる)。箱を縦にずらして、揃う線の数がいちばん多くなるようにする
 * (曲がりの合計がいちばん少なくなる)。1つの箱に複数の線があって全部は揃えられないときも、揃う数の多いほうを選ぶ。
 * 揃える線を1本ずつ足し、足すたびに、揃う数がいちばん多く、同じなら図の低い1本を選ぶ。箱の位置は、列の中の順番と間(GAP_Y)と
 * 揃える線の条件を満たす、いちばん上の位置(差の制約の最長路)。高さが上限(ALIGN_GROW・ALIGN_ROOM)を超える揃え方は選ばない
 */
function alignRows(cols: string[][], h: (n: string) => number, ties: Tie[]) {
  const col = new Map(cols.flatMap((c, i) => c.map((n) => [n, i] as const)))
  // 水平の直線にできるのは、隣り合う列の箱どうしの線だけ(同じ列の箱は横に並ばず、離れた列の線は間の列を越える)
  const cands = ties.filter((t) => col.has(t.a) && col.has(t.b) && Math.abs(col.get(t.a)! - col.get(t.b)!) === 1)
  const names = cols.flat()
  const solve = (fix: Tie[]) => {
    const y = new Map(names.map((n) => [n, 0]))
    for (let pass = 0; pass <= 2 * names.length + 2; pass++) {
      let moved = false
      const raise = (n: string, v: number) => {
        if (v > y.get(n)! + 0.01) {
          y.set(n, v)
          moved = true
        }
      }
      for (const c of cols) for (let i = 1; i < c.length; i++) raise(c[i], y.get(c[i - 1])! + h(c[i - 1]) + GAP_Y)
      for (const t of fix) {
        raise(t.a, y.get(t.b)! + t.by - t.ay)
        raise(t.b, y.get(t.a)! + t.ay - t.by)
      }
      if (!moved) return y
    }
    // 揃える条件どうしが食い違う(同じ列の箱の順番や間と両立しない)
    return null
  }
  const height = (y: Map<string, number>) => Math.max(0, ...names.map((n) => y.get(n)! + h(n)))
  const aligned = (y: Map<string, number>) => cands.filter((t) => Math.abs(y.get(t.a)! + t.ay - y.get(t.b)! - t.by) < 0.5).length
  let cur = solve([])!
  const cap = Math.max(height(cur) * ALIGN_GROW, height(cur) + ALIGN_ROOM)
  const fix: Tie[] = []
  for (;;) {
    let next: { y: Map<string, number>; n: number; h: number; t: Tie } | null = null
    for (const t of cands) {
      if (fix.includes(t)) continue
      const y = solve([...fix, t])
      if (!y || height(y) > cap) continue
      const s = { y, n: aligned(y), h: height(y), t }
      if (!next || s.n > next.n || (s.n === next.n && s.h < next.h - 0.5)) next = s
    }
    if (!next || next.n <= aligned(cur)) return cur
    fix.push(next.t)
    cur = next.y
  }
}

/** 線の端から線に沿って d だけ進んだ点と、その向き(端の印を線の向きに合わせて描く) */
function along(pts: Pt[], end: "start" | "end") {
  const [p, q] = end === "start" ? [pts[0], pts[1]] : [pts[pts.length - 1], pts[pts.length - 2]]
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
  const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len }
  return { p, u, at: (d: number, n = 0) => ({ x: p.x + u.x * d - u.y * n, y: p.y + u.y * d + u.x * n }) }
}

/**
 * 1本の関係の線と、両端の印。親(参照される側)の端は、必ずいるなら2本線、いなくてもよいなら1本線と丸。
 * 子(外部キーの側)の端は、多なら三叉、1対1なら1本線。記号を知らなくても読めるよう「1」「N」「0..1」も添える
 */
function RelLine({
  r,
  pts,
  state,
  parent,
  tone,
  onHover,
}: {
  r: Rel
  pts: Pt[]
  state: "on" | "dim" | "idle"
  parent?: { optional: boolean; label: string }
  tone?: ChangeKind
  onHover: (on: boolean) => void
}) {
  const s = along(pts, "start")
  const e = along(pts, "end")
  const t = rem(0.4375)
  const seg = (a: Pt, b: Pt) => `M${a.x},${a.y} L${b.x},${b.y}`
  const bar = (m: typeof s, d: number) => seg(m.at(d, -t), m.at(d, t))
  // 親の端は同じ列から出る線で重なるので、まとめて1本だけが描く(parent を渡された線)
  const parentMark = !parent ? "" : parent.optional ? bar(s, rem(0.5)) : bar(s, rem(0.5)) + bar(s, rem(0.8125))
  const childMark = r.one ? bar(e, rem(0.625)) : seg(e.at(rem(0.875)), e.at(0, -t)) + seg(e.at(rem(0.875)), e.at(0, t)) + seg(e.at(rem(0.875)), e.at(0))
  // 札は線の上側(左右に出る線なら上、上下に出る線なら右)に置き、線と重ねない
  const labelAt = (m: typeof s, d: number) => {
    const p = m.at(d)
    return Math.abs(m.u.x) > 0.5 ? { x: p.x, y: p.y - rem(0.5) } : { x: p.x + rem(0.5), y: p.y }
  }
  const pl = labelAt(s, parent?.optional ? END + rem(0.5) : END)
  const cl = labelAt(e, END)
  return (
    <g
      data-rel={r.id}
      data-from={r.to}
      data-to={r.from}
      data-change={tone}
      className={cn("transition-opacity", state === "on" ? "text-primary" : tone ? LINE_TONE[tone] : "text-faint", state === "dim" && "opacity-25")}
    >
      {/* なくなる関係は点線にして、今もある線と見分ける */}
      <path d={roundedPath(pts, rem(0.75))} fill="none" stroke="currentColor" strokeWidth={state === "on" ? 2 : 1.5} strokeDasharray={tone === "removed" ? "5 4" : undefined} />
      <path d={parentMark + childMark} fill="none" stroke="currentColor" strokeWidth={1.5} />
      {/* 指を置きやすいよう、見えない太い線で受ける */}
      <path
        data-rel-hit
        d={roundedPath(pts, rem(0.75))}
        fill="none"
        stroke="transparent"
        strokeWidth={12}
        pointerEvents="stroke"
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
      />
      {parent?.optional && <circle cx={s.at(rem(1.125)).x} cy={s.at(rem(1.125)).y} r={rem(0.25)} className="fill-panel" stroke="currentColor" strokeWidth={1.5} />}
      {parent && (
        <text x={pl.x} y={pl.y} textAnchor="middle" {...HALO} className={cn("text-fine font-semibold", state === "on" ? "fill-primary" : "fill-muted-foreground")}>
          {parent.label}
        </text>
      )}
      <text x={cl.x} y={cl.y} textAnchor="middle" {...HALO} className={cn("text-fine font-semibold", state === "on" ? "fill-primary" : "fill-muted-foreground")}>
        {r.one ? "1" : "N"}
      </text>
    </g>
  )
}

/** 新規・変更・削除の線の色(外部キーの列の印に合わせる) */
const LINE_TONE = { new: "text-new", modified: "text-mod", removed: "text-err" } as const

/** 札の文字の縁取り。札が別の線の上に来ても読めるよう、背景の色で縁を付ける */
const HALO = { stroke: "var(--color-panel)", strokeWidth: 4, paintOrder: "stroke", strokeLinejoin: "round" } as const

/** 箱の見出しのコンポーネントのアイコン。コンポーネントが見つからなければデータベースの印 */
function StoreMark({ store }: { store: string }) {
  const { model } = useSpecData()
  const c = model.components.get(store)
  return c ? <KindIcon kind={c.kind} icon={c.icon} size="sm" /> : <Database strokeWidth={1.75} aria-hidden="true" className="size-4 flex-none text-faint" />
}

/** 列の説明。列名の頭にそろえ、列名の行のすぐ下に出す */
function ColumnDesc({ c, x }: { c: Column; x: number }) {
  if (!c.desc) return null
  return (
    <div data-col-desc className={DESC} style={{ marginTop: -DESC_UP, paddingLeft: x, paddingRight: PAD, paddingBottom: DESC_PB }}>
      <Prose text={c.desc} />
    </div>
  )
}

/**
 * 指を置いている所。テーブル(t:名前)・列(c:テーブル.列)・関係の線(r:線の id)。テーブルならそのテーブルの線を、列ならその列から出る・入る線を、
 * 線ならその線だけを光らせ、ほかを薄くする(構成図と同じ動き。線が多いと、どれがどこへ行くか追えないため)
 */
type Hover = string | null

/**
 * 見出しのピルの変更の区分。テーブルに書いた区分がなくても、列が1つでも変わっていれば「変更」にする(列を改名しただけのテーブルにも付け、
 * 列を変えたテーブルどうしでピルの付き方をそろえる)
 */
const shownChange = (t: Table): ChangeKind | undefined => t.change ?? (t.columns.some((c) => c.change) ? "modified" : undefined)

function TableBox({ b, dim, many, onHover }: { b: Box; dim: boolean; many: boolean; onHover: (h: Hover) => void }) {
  const thumb = useZoomFrameHeight() === null
  const { t } = b
  const tc = shownChange(t)
  const { model } = useSpecData()
  const composite = primaryKey(t).length > 1
  return (
    <div
      data-copy={t.name}
      data-split={b.split ? "" : undefined}
      data-col-change={t.columns.some((c) => c.change) ? "" : undefined}
      data-table-change={t.change}
      onPointerOver={(e) => {
        const col = (e.target as HTMLElement).closest<HTMLElement>("[data-col]")?.dataset.col
        onHover(col ? `c:${t.name}.${col}` : `t:${t.name}`)
      }}
      onPointerLeave={() => onHover(null)}
      // 大きく見る画面では、テーブルをキーボードで選んで、指を置いたときと同じくそのテーブルの線を強調できる
      tabIndex={thumb ? undefined : 0}
      role={thumb ? undefined : "group"}
      aria-label={thumb ? undefined : `テーブル ${t.name}`}
      onFocus={() => onHover(`t:${t.name}`)}
      onBlur={() => onHover(null)}
      className={cn(
        "outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        // 並べ直したとき(枠の幅が変わったとき)は、箱が新しい位置へ動く
        "absolute overflow-hidden rounded-xl border bg-raised transition-[left,top,opacity] duration-300 motion-reduce:transition-none",
        // 縁の色はテーブルに書いた区分だけで付ける(列だけ変えたテーブルは、ピルと左右の箱で読める)
        t.change ? CHANGE_BORDER[t.change] : "border-line-2",
        dim && "opacity-45",
      )}
      style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
    >
      <div className="flex items-center gap-2 border-b border-line bg-soft" style={{ height: HEAD, paddingInline: PAD }}>
        {/* 置き場所(BigQuery のデータセットなど)。同じ名前のテーブルが層ごとにあっても、どこの表か分かるように。
            全部のテーブルが同じ置き場所なら、どの箱にも同じアイコンと名前が並ぶだけなので出さない */}
        {many && <StoreMark store={t.store} />}
        <span className={cn("min-w-0 text-base font-semibold whitespace-nowrap", tc === "removed" && STRUCK)}>{t.name}</span>
        {many && (
          <span data-store className="min-w-0 text-fine whitespace-nowrap text-muted-foreground" style={{ marginLeft: GAP - rem(0.5) }}>
            {model.components.get(t.store)?.name ?? t.store}
          </span>
        )}
        {tc && <Change change={tc} className="ml-auto" />}
      </div>
      {b.info > 0 && (
        <div className="grid content-center border-b border-line" style={{ height: b.info, paddingInline: PAD }}>
          {t.desc && (
            <p data-table-desc className={DESC}>
              <Prose text={t.desc} />
            </p>
          )}
          {t.retention && (
            <p data-retention className="flex items-center gap-1 font-sans text-fine whitespace-nowrap text-muted-foreground" style={{ height: INFO_LINE }}>
              <Clock aria-hidden="true" className="flex-none text-faint" />
              <span>
                保持期限 <Prose text={t.retention} />
              </span>
            </p>
          )}
          {/* 索引は1つを1行に(複合索引を列ごとの IDX で描くと、単独の索引がいくつもあるように見える)。名前は指を置くと出る */}
          {t.indexes.map((x, i) => {
            const struck = x.change === "removed" && STRUCK
            return (
              <p
                key={i}
                data-index={x.name ?? x.columns.join(",")}
                data-change={x.change}
                title={[x.name, x.change === "modified" && x.before?.columns ? `変更前: ${x.before.columns.join(", ")}` : ""].filter(Boolean).join("\n") || undefined}
                className="flex items-center font-mono text-fine whitespace-nowrap"
                style={{ height: INFO_LINE, gap: GAP / 2 }}
              >
                <span className={cn("font-semibold text-muted-foreground", struck)}>{indexKind(x)}</span>
                <span data-index-cols className={cn("text-ink", struck)}>
                  <IndexColumns columns={x.columns} />
                </span>
                {x.change && <Change change={x.change} />}
              </p>
            )
          })}
        </div>
      )}
      {b.split && (
        // 左右のどちらが変更前かを見出しで示す(見出しがないと、同じ列が2回並んでいるように見える)
        <div aria-hidden="true" className="flex border-b border-line text-fine font-semibold text-muted-foreground" style={{ height: SUB }}>
          <span className="flex items-center" style={{ width: b.split.half, paddingInline: PAD }}>
            変更前
          </span>
          <span className="flex items-center border-l border-line" style={{ width: b.split.half, paddingInline: PAD }}>
            変更後
          </span>
        </div>
      )}
      {b.split && <SplitRows t={t} s={b.split} descX={b.descX} />}
      {!b.split &&
        t.columns.map((c) => {
          // 列ごとの色の帯・ピルは出さない(列が変わったテーブルは左右に分けて描き、テーブルごとの新規・削除は見出しのピル1つで示す)
          return (
            <div key={c.name} data-col={c.name} className="font-mono">
              <div className="flex items-center" style={{ height: ROW, gap: GAP, paddingInline: PAD }}>
                {b.keyW > 0 && (
                  <span data-keys className="flex-none text-fine font-semibold text-muted-foreground" style={{ width: b.keyW }}>
                    {keysOf(c)
                      .map((k) => keyLabel(k, composite))
                      .join(" ")}
                  </span>
                )}
                <span className="flex flex-none items-center" style={{ width: b.nameW, gap: MARK_GAP }}>
                  <span className="text-sm font-medium text-ink">{c.name}</span>
                  {model.stateColumns.has(`${t.name}.${c.name}`) && <StatesMark column={`${t.name}.${c.name}`} />}
                </span>
                <span className="flex-none text-sm text-muted-foreground">
                  {c.type}
                  {c.null && <span className="text-faint"> NULL</span>}
                </span>
              </div>
              <ColumnDesc c={c} x={b.descX} />
            </div>
          )
        })}
    </div>
  )
}

/** 変わった語を強調する色。行の地より濃くして、ファイルの差分の単語の強調と同じ見え方にする */
const WORD = { "-": "rounded-sm bg-err/25 px-0.5", "+": "rounded-sm bg-new/25 px-0.5", "~": "rounded-sm bg-mod/25 px-0.5", " ": "" }

/**
 * 左右に分けた箱の列の行。左が変更前、右が変更後で、片側だけの列はファイルの差分の左右表示と同じ色と印(−/+)、両側にある変更の列は橙と ~ で描く。
 * 変更の列では、反対側の同じ属性にない語だけを強調する(索引を足しただけなら IDX だけ、型を変えたなら型だけ)
 */
function SplitRows({ t, s, descX }: { t: Table; s: Split; descX: number }) {
  const marked = useSpecData().model.stateColumns
  const composite = { before: compositeBefore(t), after: primaryKey(t).length > 1 }
  const half = (c: Column, side: "before" | "after", d: Def | undefined, other: Def | undefined, kind: Kind, desc: boolean) => {
    const row = c.name
    // 名前を変えた列は、両側の名前が語の強調で光る。同じ列だと分かるよう、名前に指を置くと変更前後の名前を出す
    const renamed = c.change === "modified" && !!d && !!other && d.name !== other.name
    if (!d) return <div data-empty={`${side}:${row}`} className={cn("h-full bg-soft", side === "after" && "border-l border-line")} style={{ width: s.half }} />
    const words = (a: "keys" | "name" | "type") => {
      const theirs = new Set(other?.[a].split(" "))
      return d[a].split(" ").map((w, i) => {
        const hit = !!other && kind !== " " && !theirs.has(w)
        return (
          <Fragment key={i}>
            {i > 0 && " "}
            <span data-changed={hit ? a : undefined} className={cn(hit && WORD[kind])}>
              {a === "keys" ? keyLabel(w, composite[side]) : w}
            </span>
          </Fragment>
        )
      })
    }
    return (
      <div data-cell={`${side}:${row}`} data-kind={kind} className={cn("h-full", DIFF_BG[kind], side === "after" && "border-l border-line")} style={{ width: s.half }}>
        <div className="flex items-center whitespace-pre" style={{ height: ROW, gap: GAP, paddingRight: PAD }}>
          <span aria-hidden="true" className={cn("flex-none text-center select-none", DIFF_NUM[kind])} style={{ width: MARK, marginRight: -GAP }}>
            {kind === " " ? "" : kind}
          </span>
          {s.keyW > 0 && (
            <span className="flex-none text-fine font-semibold text-muted-foreground" style={{ width: s.keyW }}>
              {d.keys && words("keys")}
            </span>
          )}
          <span
            data-renamed={renamed ? side : undefined}
            title={renamed ? `名前を変更: ${side === "before" ? d.name : other.name} → ${side === "before" ? other.name : d.name}` : undefined}
            className="flex-none text-sm font-medium text-ink"
            style={{ width: s.nameW }}
          >
            {/* 改名は、同じ行の左に前の名前・右に今の名前が並び、両側の ~ と名前の強調で読める(削除と追加なら −/+ の別々の行になる)。
                今の側に「← 前の名前」も添えると、同じことを2度言う */}
            {words("name")}
            {side === "after" && marked.has(`${t.name}.${c.name}`) && <StatesMark column={`${t.name}.${c.name}`} className="ml-1.5 align-[1px]" />}
          </span>
          <span className="flex-none text-sm text-muted-foreground">{words("type")}</span>
        </div>
        {desc && <ColumnDesc c={c} x={descX} />}
      </div>
    )
  }
  return t.columns.map((c) => {
    const x = sides(c, t.change)
    // 列の説明は1つしか持たないので、今の定義の側(変更後。削除する列は変更前)に1度だけ出す(両側に同じ文を並べない)
    const after = !!x.right
    return (
      <div key={c.name} data-col={c.name} className="flex font-mono">
        {half(c, "before", x.left, x.right, x.kind.left, !after)}
        {half(c, "after", x.right, x.left, x.kind.right, after)}
      </div>
    )
  })
}

/** テーブルの箱と線を、配置で決めた位置に描く */
function ErCanvas({ laid, rels, hover, setHover }: { laid: Laid; rels: Rel[]; hover: Hover; setHover: (h: Hover) => void }) {
  const many = new Set([...laid.boxes.values()].map((b) => b.t.store)).size > 1
  // 線が入る列(参照先の列。書いていなければ主キー)
  const target = (r: Rel) => {
    const t = laid.boxes.get(r.to)?.t
    return r.toCol ?? t?.columns.find((c) => columnKeys(c).includes("PK"))?.name
  }
  const touches = (r: Rel) => {
    if (hover === null) return false
    const [kind, v] = [hover.slice(0, 1), hover.slice(2)]
    if (kind === "r") return r.id === v
    if (kind === "t") return r.from === v || r.to === v
    return `${r.from}.${r.fromCol}` === v || `${r.to}.${target(r)}` === v
  }
  // 線に指を置いていない列(関係のない列)は、テーブルに置いたのと同じにする
  const lit = rels.filter(touches)
  if (hover?.startsWith("c:") && !lit.length) {
    const table = hover.slice(2, hover.lastIndexOf("."))
    lit.push(...rels.filter((r) => r.from === table || r.to === table))
  }
  const on = (r: Rel) => lit.includes(r)
  // 同じ列(同じ点)から出る線の束ごとに、親の端の印と札を1つにまとめる。いなくてもよい線と必ずいる線が混ざるときは札に両方を書く
  const parents = new Map<Rel, { optional: boolean; label: string }>()
  const bundles = new Map<string, Rel[]>()
  for (const r of rels) {
    const p = laid.lines.get(r.id)?.[0]
    if (!p) continue
    const k = `${Math.round(p.x)},${Math.round(p.y)}`
    bundles.set(k, [...(bundles.get(k) ?? []), r])
  }
  for (const group of bundles.values()) {
    // 強調している線があれば、その線が束の印を描く(上に重なって色が付く)
    const lead = group.find(on) ?? group[0]
    const kinds = [...new Set(group.map((r) => (r.optional ? "0..1" : "1")))]
    parents.set(lead, { optional: kinds.length === 1 && kinds[0] === "0..1", label: kinds.join("・") })
  }
  // 引く順: 光らせる線を上に。同じ束の線は続けて引く
  const strokes: { key: string; rels: Rel[] }[] = []
  for (const r of [...rels].filter((r) => (laid.lines.get(r.id)?.length ?? 0) > 1).sort((a, b) => Number(on(a)) - Number(on(b)))) {
    const key = `${Number(on(r))}:${r.to}.${target(r)}`
    const same = strokes.find((g) => g.key === key)
    if (same) same.rels.push(r)
    else strokes.push({ key, rels: [r] })
  }
  const hovered = hover?.startsWith("r:") ? [] : hover ? [hover.slice(2).split(".")[0]] : []
  const near = new Set(hover ? lit.flatMap((r) => [r.from, r.to]).concat(hovered) : [])
  return (
    <div className="relative" style={{ width: laid.width, height: laid.height }}>
      {/* 並べ直したときは、線は動かさずに新しい配置で描き直して浮かび上がらせる(曲がり方が変わる線は形を補間できないため) */}
      <svg
        key={`${laid.width}x${laid.height}`}
        aria-hidden="true"
        width={laid.width}
        height={laid.height}
        className="absolute inset-0 animate-page-in overflow-visible motion-reduce:animate-none"
      >
        {strokes.map((g) => (
          <Fragment key={g.key}>
            {/* 線の束(同じ列から出る線)ごとに、下に背景の色の縁を敷いてから線を引く。ほかの束の線と交わる所は、上の線が下の線を切って渡るように見え、
                曲がり角どうしがつながった1本の線(幹の共有)に見えない。同じ束の線どうしは切らない(分かれ目がつながって見えるように) */}
            {g.rels.map((r) => (
              <path key={r.id} d={roundedPath(laid.lines.get(r.id)!, rem(0.75))} fill="none" stroke="var(--color-panel)" strokeWidth={6} />
            ))}
            {g.rels.map((r) => (
              <RelLine
                key={r.id}
                r={r}
                pts={laid.lines.get(r.id)!}
                parent={parents.get(r)}
                tone={r.change}
                state={hover === null ? "idle" : on(r) ? "on" : "dim"}
                onHover={(h) => setHover(h ? `r:${r.id}` : null)}
              />
            ))}
          </Fragment>
        ))}
      </svg>
      {[...laid.boxes.values()].map((b) => (
        <TableBox key={b.t.name} b={b} many={many} dim={hover !== null && !near.has(b.t.name)} onHover={setHover} />
      ))}
    </div>
  )
}

/**
 * ER図(```devview の後ろのつながったテーブル、または tables)。テーブルを箱、外部キー(列の ref)を線にする。
 * 縦は列の幅に入る少ない列に参照される側を上にして積み、横は参照の深さごとの列を参照される側を左にして並べる。自動はほかの図と同じく枠に大きく入るほう。
 * 線は参照される列の行と外部キーの列の行を、両端の箱の近い辺どうしで、構成図と同じ直交の線で結ぶ。
 * テーブルに指を置くと、そのテーブルの線とつながる相手だけを強調する(テーブルが多いと線をたどりにくいため)。
 * 列の変わったテーブルの箱は、いつも左右に分け、左に変更前・右に変更後の列の定義を並べる(コードレビューの左右表示と同じ読み方)。
 * 図は1枚のままなので、関係をたどりながら変わったテーブルだけを読み比べられる。参照先を変えた外部キーは、前の線を赤の点線、今の線を緑で引く
 */
export function ErDiagram({ tables }: { tables: Table[] }) {
  const [hover, setHover] = useState<Hover>(null)
  const { model } = useSpecData()
  const rels = relations(tables)
  // 見出しに出す置き場所の名前(箱の幅を決めるのに要る)
  const stores = new Map(tables.map((t) => [t.store, model.components.get(t.store)?.name ?? t.store]))
  // 説明の [[ID]] はチップで描くので、幅と高さはチップに出る文字で測る(チップの枠と余白の分に1字、名前で出るチップはアイコンの分にもう1字足す)
  const plain = (text: string) =>
    text.replace(/\[\[([^\]]+)\]\]/g, (_, raw: string) => {
      const id = raw.trim()
      const ref = model.refs.get(id)
      return inlineIdOnly(ref) ? `${id}\u2003` : `${ref?.label ?? id}\u2003\u2003`
    })
  // tables は描くたびに新しい配列になるので、中身で比べる
  // 文字の形を読み終えたら並べ直す(説明の行数と箱の幅は、実際の文字の形で測るため)
  const fonts = useFontsVersion()
  const key = JSON.stringify([tables, [...stores], fonts, [...model.stateColumns]])
  // 枠の高さ(配置の高さの目安)。大きく見る画面で横を選んだときは、useFitLayout が離れた塊も横に並べるよう縦横の比を横長の上限にして渡すので、比からではなく枠の高さを使う
  const frame = useZoomFrameHeight()
  const { orient } = useOrient()
  const across = frame !== null && orient === "right"
  // useFitLayout は向きの候補ごとに呼び、拡大縮小のあとにも同じ配置を求め直すことがあるので、同じ中身・向き・幅・高さの配置は1度だけ求める
  const memo = useRef<{ key: string; laid: Map<string, Promise<Laid>> }>({ key: "", laid: new Map() })
  // 拡大縮小のあとは見える範囲に合わせて横に流した配置も候補にする。線の長さと曲がりで読みやすさを比べ、テーブルの箱の真ん中を目印にする
  const { ref, laid, alts, cost, wide, hold, onSettle, onMove } = useFitLayout(
    key,
    (aim) => {
      if (memo.current.key !== key) memo.current = { key, laid: new Map() }
      // 枠の余白(上下)の分を引いた高さに入れる
      const limit = Math.max(rem(10), (across && frame ? frame : aim.width / aim.aspect) - rem(3))
      const m = memo.current.laid
      const get = (dir: Aim["dir"]) => {
        const k = `${dir}:${aim.width}:${Math.round(limit)}:${orient}`
        if (!m.has(k))
          m.set(k, layout(tables, rels, { dir, width: aim.width, limit, wrap: !across, fewest: frame !== null && orient === "down" }, stores, plain, model.stateColumns))
        return m.get(k)!
      }
      if (aim.dir === "DOWN" || across) return get(aim.dir)
      // 横は、段に折り返しても枠の幅に入らなければ、縦をその幅で並べたものを横の候補にする(手で横を選んだときだけ、はみ出す横を描いて横に送って見る)。
      // 自動で枠をはみ出す横を選ばないためと、拡大縮小のあとに見える範囲の幅で詰め直せるようにするため
      return get("RIGHT").then((l) => (l.width <= aim.width ? l : get("DOWN")))
    },
    { read: true, cost: (l) => readCost([...l.lines.values()]), points: (l) => new Map([...l.boxes].map(([n, b]) => [n, { x: b.x + b.w / 2, y: b.y + b.h / 2 }])) },
  )
  return (
    <div ref={ref}>
      {laid ? (
        <ZoomPane width={laid.width} height={laid.height} label="ER図" alts={alts} cost={cost} wide={wide} hold={hold} onMove={onMove} onSettle={onSettle}>
          <ErCanvas laid={laid} rels={rels} hover={hover} setHover={setHover} />
        </ZoomPane>
      ) : (
        // 配置を計算している間の枠。画像にするときは、この印がなくなるまで待つ(lib/capture)
        <div data-capture-busy className={cn(panelClass, "h-60")}>
          <LayoutProgress />
        </div>
      )}
    </div>
  )
}
