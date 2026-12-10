import { createContext, createElement, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react"

/**
 * 文書の中の部品と、それを大きく見る画面の部品とで分け合う状態(手順図の再生の位置・再生中か・速さ、差分の折り返しなど)。
 * 大きく見る画面は部品をもう一度描くので、部品が自分で持つ状態は開くたびに最初に戻り、閉じても文書の側へ戻らない。
 * 部品の包み(Part)ごとに1つの入れ物(SharedScope)を置き、文書の中と大きく見る画面の両方の部品が同じ値を読み書きする
 */
type Scope = { get: (k: string) => unknown; init: (k: string, v: () => unknown) => void; set: (k: string, v: unknown) => void; sub: (fn: () => void) => () => void }

function createScope(): Scope {
  const values = new Map<string, unknown>()
  const subs = new Set<() => void>()
  return {
    get: (k) => values.get(k),
    // 初めの値は知らせずに入れる(描く途中で呼ぶので、ほかの部品を描き直させない)
    init: (k, v) => void (values.has(k) || values.set(k, v())),
    set: (k, v) => {
      if (values.get(k) === v) return
      values.set(k, v)
      subs.forEach((f) => f())
    },
    sub: (fn) => (subs.add(fn), () => void subs.delete(fn)),
  }
}

const ScopeCtx = createContext<Scope | null>(null)

export function SharedScope({ children }: { children: ReactNode }) {
  const [scope] = useState(createScope)
  return createElement(ScopeCtx, { value: scope }, children)
}

/** 分け合わない所(画像に写すために画面の外に描く写し。写しの再生や折り返しの操作が、文書の部品に移らないように) */
export function Unshared({ children }: { children: ReactNode }) {
  return createElement(ScopeCtx, { value: null }, children)
}

/**
 * 包みの中で同じ部品が2度描かれるとき(一覧の2つのストーリーが同じ手順図を持つなど)、それぞれの状態を分ける名前。
 * 鍵が部品の ID だけだと、片方の次へでもう片方の手順も進み、両方が自分の吹き出しへ本文を送り合う
 */
const PathCtx = createContext("")
export function ShareAt({ at, children }: { at: string; children: ReactNode }) {
  const outer = useContext(PathCtx)
  return createElement(PathCtx, { value: `${outer}${at}/` }, children)
}

const none = () => () => {}

/** 包みの中で分け合う状態。包みの外(表の中など)では、その部品だけの状態になる */
export function useShared<T>(name: string, init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
  const scope = useContext(ScopeCtx)
  const key = useContext(PathCtx) + name
  const [local, setLocal] = useState(init)
  // 最初に描いた側(文書の中の部品)の初めの値を入れておく
  scope?.init(key, () => (typeof init === "function" ? (init as () => T)() : init))
  const shared = useSyncExternalStore(scope?.sub ?? none, () => scope?.get(key))
  if (!scope) return [local, setLocal]
  const set = (v: T | ((p: T) => T)) => scope.set(key, typeof v === "function" ? (v as (p: T) => T)(scope.get(key) as T) : v)
  return [shared as T, set]
}

/**
 * 画面の上に重ねて開いているもの(大きく見る画面・添付の図のモーダル)。手順図の再生は、上に何かが開いている間は進めず、
 * 自分を描いている所のほかのもの(添付の図のモーダル・ほかの部品の大きく見る画面)が開いたら止める(裏で手順が進むと、閉じたときに見ていない手順まで進んでいる)。
 * 開いたものは持ち主と組で数える。自分の包みの大きく見る画面を持ち主で除けば、閉じる途中の描き直しでも「ほかのものが開いた」と取り違えない
 */
const layers = new Set<{ owner: unknown }>()
const layerSubs = new Set<() => void>()
const subLayers = (fn: () => void) => (layerSubs.add(fn), () => void layerSubs.delete(fn))
/** 中に描いている、開いたもの(添付の図のモーダル)。その中の手順図にとっては、自分を描いている所なので「上に開いたもの」に数えない */
const InLayerCtx = createContext<unknown[]>([])
export function InLayer({ owner, children }: { owner: unknown; children: ReactNode }) {
  const outer = useContext(InLayerCtx)
  return createElement(InLayerCtx, { value: [owner, ...outer] }, children)
}
/** 開いているものの数。own なら、自分を描いている所(自分の包みの大きく見る画面と、中に描いているモーダル)を除く */
export function useLayers(own = false) {
  const scope = useContext(ScopeCtx)
  const inside = useContext(InLayerCtx)
  return useSyncExternalStore(subLayers, () => [...layers].filter((l) => !own || (l.owner !== scope && !inside.includes(l.owner))).length)
}
/** 自分の包みの大きく見る画面が開いているか */
export function useOwnOpen() {
  const scope = useContext(ScopeCtx)
  return useSyncExternalStore(subLayers, () => scope !== null && [...layers].some((l) => l.owner === scope))
}
/** open の間、重ねて開いているものとして数える。owner は開いたものの持ち主(大きく見る画面は部品の包み、モーダルは InLayer に渡したもの) */
export function useLayer(open: boolean, owner: unknown) {
  useEffect(() => {
    if (!open) return
    const l = { owner }
    layers.add(l)
    layerSubs.forEach((f) => f())
    return () => {
      layers.delete(l)
      layerSubs.forEach((f) => f())
    }
  }, [open, owner])
}

/** 自分の包みの大きく見る画面の中か(Expand が中身を InLayer で包む) */
export function useInOwnExpand() {
  const scope = useContext(ScopeCtx)
  const inside = useContext(InLayerCtx)
  return scope !== null && inside.includes(scope)
}

/** 部品の包み(大きく見る画面を開いたものの持ち主にする)。包みの外では null */
export const useScope = () => useContext(ScopeCtx)
