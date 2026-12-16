import { useLayoutEffect, useMemo, useSyncExternalStore } from "react"
import type { LanguageRegistration } from "shiki/core"
import { plain, tokenizer, type Token } from "./highlightCore"

export type { Token }

/*
 * コードの色付け。言語の決定と文法は CLI(publish/serve)が渡す: その文書が参照するファイルの言語の文法だけがデータに入る
 * (ビューアに文法を同梱すると HTML が重くなる)。言語が決まらないファイルや文法のないデータ(開発中の同梱サンプルなど)は色なしで出す。
 *
 * 色付けは Worker で行い、本文の描画と図の配置を並べて進める(コードと文法の多い文書では、主スレッドで行うと読み込みのたびに
 * 100ms ほど描画が止まる)。色が届くまでのコードは色なしで描き、配置中の印(data-capture-busy)を付ける: 表示の完了と画像は色の付いた状態を待つ。
 * Worker を作れない・失敗した・応答しないときは、主スレッドで色付けする(結果は同じ)。
 * Worker の作り方はアプリの入口(main.tsx)が渡す(Vite のビルドで1ファイルに入れる書き方なので、テストなどほかの読み手には持ち込まない)。
 */

let makeWorker: ((init: string) => Worker) | undefined
/**
 * 色付けの Worker の作り方を渡す。渡さなければ主スレッドで色付けする。
 * init は Worker に最初に渡す文法と依頼(JSON)。Worker の名前にして渡す(Worker は起動してすぐ self.name で読む)
 */
export function highlightInWorker(make: (init: string) => Worker) {
  makeWorker = make
}

/** パス → 言語 id(CLI が決める) */
const langs = new Map<string, string>()
/** 主スレッドの色付け器(Worker を使えないときだけ使う。作るまで文法の変換をしない) */
const local = tokenizer()

/** 読み込んだ文書の言語と文法を登録する。serve で文書を切り替えると、色付けを始めた後にも届く */
export function registerGrammars(paths: Record<string, string> | undefined, grammars: LanguageRegistration[] | undefined) {
  for (const [p, l] of Object.entries(paths ?? {})) langs.set(p, l)
  if (!grammars?.length) return
  local.add(grammars)
  // Worker をまだ作っていなければ、作るときに届いた文法をまとめて渡す
  if (worker) worker.postMessage({ grammars })
}

type HighlightRequest = { key: string; text: string; lang: string }
const keyOf = (lang: string, text: string) => `${lang}\0${text}`

/**
 * 文書のコードの色付けを、本文を描く前にまとめて頼む。描画の中で頼むと、Worker が受け取るのは最初の描画が終わった後になる
 * (起動の済んでいない Worker への postMessage は主スレッドが預かり、手が空くまで渡さない)。
 * Worker を使えないときは頼まない(主スレッドで色付けすると最初の描画が遅れる。描くときに部品が頼む)
 */
export function prefetchHighlight(codes: { path: string; text: string }[]) {
  const rs: HighlightRequest[] = []
  for (const { path, text } of codes) {
    const lang = langs.get(path)
    if (!lang) continue
    const key = keyOf(lang, text)
    if (cache.has(key) || waiting.has(key)) continue
    waiting.set(key, { text, lang })
    rs.push({ key, text, lang })
  }
  if (rs.length && !request(rs)) for (const r of rs) waiting.delete(r.key)
}

// 同じコードを二度色付けしない。serve では保存のたびに新しい中身のコードが届くので、数に上限を付け、長く使っていないものから捨てる。
// 表示中の部品が使っている色は捨てない(捨てると、その部品が頼み直し、上限を超える数のコードを並べたときは頼み直しの返事が
// 別の部品の色を捨てて、描き直しが止まらない)
const cache = new Map<string, Token[][]>()
const CACHE_MAX = 500
/** 表示中の部品が使っている色(key → 使っている部品の数) */
const using = new Map<string, number>()
/** Worker に頼んで、まだ届いていないコード(key → 中身と言語) */
const waiting = new Map<string, { text: string; lang: string }>()

/** 色が届いたことを、色を待つ部品に知らせる。部品は自分のコードの色だけを読むので、描き直すのは色の届いた部品だけ */
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f))
function changed() {
  for (const f of listeners) f()
}

function store(key: string, lines: Token[][]) {
  cache.set(key, lines)
  if (cache.size <= CACHE_MAX) return
  for (const k of cache.keys())
    if (!using.has(k)) {
      cache.delete(k)
      return
    }
}

/** undefined: まだ作っていない。null: 使えない(主スレッドで色付けする) */
let worker: Worker | null | undefined
/** 頼んでから返事がないまま、主スレッドに切り替えるまでの長さ(ms)。色付けは長い文書でも数百msで済む */
const NO_REPLY = 3000
let silence: ReturnType<typeof setTimeout> | undefined

/** 色付けを Worker に頼む。Worker を使えなければ false(呼び手が主スレッドで色付けする) */
function request(rs: HighlightRequest[]): boolean {
  if (worker === undefined) {
    // 最初の文法と依頼は、作るときに名前で渡す。作った直後に postMessage で送ると、主スレッドが預かったまま最初の描画が終わるまで
    // 届かない(写真の文書で約50ms)。Blob の URL を渡して Worker から同期で読む形は、読み終えるのに主スレッドを待ち、さらに遅かった。
    // 名前は Worker が動く間残る(文法の JSON の分。写真の文書で約0.35MB)
    try {
      worker = makeWorker && typeof Worker !== "undefined" ? makeWorker(JSON.stringify({ grammars: local.grammars(), requests: rs })) : null
    } catch {
      worker = null
    }
    if (worker) {
      worker.onmessage = (e: MessageEvent<{ key: string; lines: Token[][] }>) => {
        if (!waiting.delete(e.data.key)) return
        store(e.data.key, e.data.lines)
        watch()
        changed()
      }
      worker.onerror = giveUp
    }
  } else if (worker) for (const r of rs) worker.postMessage(r)
  if (!worker) return false
  if (silence === undefined) watch()
  return true
}

/** 待っているコードがあれば、返事を待つ時計を(返事のたびに)かけ直す */
function watch() {
  clearTimeout(silence)
  silence = waiting.size ? setTimeout(giveUp, NO_REPLY) : undefined
}

/** Worker を使うのをやめ、待っているコードを主スレッドで色付けする */
function giveUp() {
  worker?.terminate()
  worker = null
  clearTimeout(silence)
  silence = undefined
  for (const [key, { text, lang }] of waiting) store(key, local.tokens(text, lang))
  waiting.clear()
  changed()
}

/**
 * コードを行ごとのトークンにする。複数行のコメントや文字列も正しく色が付くよう、まとめて色付けする。
 * busy は色がまだ届いていないこと(lines は色なしの行)。部品は busy の間 data-capture-busy を付ける
 */
export function useHighlight(text: string, path: string): { lines: Token[][]; busy: boolean } {
  const lang = langs.get(path)
  const key = lang && keyOf(lang, text)
  const hit = useSyncExternalStore(subscribe, () => (key ? cache.get(key) : undefined))
  useLayoutEffect(() => {
    if (!key) return
    using.set(key, (using.get(key) ?? 0) + 1)
    return () => {
      const n = using.get(key)! - 1
      if (n) using.set(key, n)
      else using.delete(key)
    }
  }, [key])
  // 色を待つ間は同じ配列を返す(行を組み直す処理を、色が届くまでやり直さない)
  const bare = useMemo(() => plain(text), [text])
  if (!lang || !key) return { lines: bare, busy: false }
  if (hit) {
    // 使った順に並べ直す(Map は入れた順に並ぶので、先頭がいちばん長く使っていないもの)
    cache.delete(key)
    cache.set(key, hit)
    return { lines: hit, busy: false }
  }
  // 描画の中で頼む(描き終えるのを待たずに色付けを始める)。同じコードを二度頼まない
  if (!waiting.has(key)) {
    waiting.set(key, { text, lang })
    if (!request([{ key, text, lang }])) {
      waiting.delete(key)
      const lines = local.tokens(text, lang)
      store(key, lines)
      return { lines, busy: false }
    }
  }
  return { lines: bare, busy: true }
}

/** 差分の見出し(@@ -古い行,数 +新しい行,数 @@)の開始行。見出しでなければ undefined */
export function parseHunk(line: string): { old: number; new: number } | undefined {
  const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
  return m ? { old: Number(m[1]), new: Number(m[2]) } : undefined
}
