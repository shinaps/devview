import { useLayoutEffect, type RefObject } from "react"
import { docScroller } from "./utils"

const KEEP_TOP = "devview:keep-top"

export function keepTop(el: HTMLElement | null) {
  el?.dispatchEvent(new Event(KEEP_TOP, { bubbles: true }))
}

/**
 * 中身の幅や高さが変わっても、画面の縦の真ん中にある内容を同じ位置に留める。
 * 本文の列の幅を変えると、文の折り返しや図の高さが変わって上の内容の高さが増減し、読んでいた所が画面の外へ飛んでいく。
 * 列の幅のドラッグ・既定の幅に戻す・窓の大きさの変更・図の組み直し(非同期で後から高さが変わる)のどれでも同じく直したいので、
 * 原因ごとではなく、中身の大きさが変わったこと(ResizeObserver)を合図に、覚えておいた点が元の画面位置に来るようスクロールを直す。
 * ブラウザのスクロールアンカー(overflow-anchor)は、どの要素を基準にするかを選べず画面の上端を基準にするので使わない。
 */
export function useKeepCenter(box: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    // 広い画面では <main> の中で、狭い画面ではページ全体でスクロールする。どちらかは画面の幅(768px)で変わるので、
    // 箱は使うたびに決め直す(最初に1回だけ決めると、窓の幅を境目をまたいで変えたとき、もう動かない箱を直し続ける)。
    // 両方の箱のスクロールアンカーを切る(切った箱だけに効くので、変わった後の箱でも上端を基準に動かさない)
    const main = root.closest("main")
    const boxes = [main, document.scrollingElement as HTMLElement].filter((x): x is HTMLElement => !!x)
    const prevAnchor = boxes.map((x) => x.style.overflowAnchor)
    for (const x of boxes) x.style.overflowAnchor = "none"
    const centerY = () => {
      const { page, box } = docScroller()
      if (page) return innerHeight / 2
      const r = box.getBoundingClientRect()
      return r.top + r.height / 2
    }
    // 真ん中の高さにある要素を、子へ降りながら一番小さいものまで探す(段落・部品の単位で留めたいので、文の中までは降りない)
    // 真ん中が部品の間の余白に当たったときは、いちばん近い子の端から真ん中までの距離(off)で覚える。
    // 外側の要素の高さの割合で覚えると、中の図の高さが変わったときに割合の分だけずれる
    // at は覚えたときの本文のスクロールの位置
    const pick = (): { el: Element; ratio: number; off: number; at: number } | null => {
      const at = docScroller().box.scrollTop
      const cy = centerY()
      let el: Element = root
      for (let depth = 0; depth < 8; depth++) {
        const kids = [...el.children].filter((c) => c.getBoundingClientRect().height > 0)
        const next = kids.find((c) => {
          const r = c.getBoundingClientRect()
          return r.top <= cy && cy < r.bottom
        })
        if (!next) {
          const dist = (c: Element) => {
            const r = c.getBoundingClientRect()
            return Math.min(Math.abs(r.top - cy), Math.abs(r.bottom - cy))
          }
          const near = kids.sort((a, b) => dist(a) - dist(b))[0]
          if (!near || el === root) break
          const r = near.getBoundingClientRect()
          return r.top > cy ? { el: near, ratio: 0, off: cy - r.top, at } : { el: near, ratio: 1, off: cy - r.bottom, at }
        }
        if (next.matches("p, li, h1, h2, h3, h4, pre, table, figure, svg, .react-flow")) {
          el = next
          break
        }
        el = next
      }
      if (el === root) return null
      const r = el.getBoundingClientRect()
      return { el, ratio: r.height ? (cy - r.top) / r.height : 0, off: 0, at }
    }
    let anchor = pick()
    // 手動の切り替えでは、図が非同期に組み上がる間も操作した位置を基準にする。
    // 画面中央にあった次の段落を追うと、図の高さの差だけボタンが画面外に動く。
    const onKeepTop = (e: Event) => {
      const el = e.target
      if (!(el instanceof HTMLElement)) return
      anchor = { el, ratio: 0, off: centerY() - el.getBoundingClientRect().top, at: docScroller().box.scrollTop }
      ours = false
    }
    // 前に直したときの本文の箱。箱が変わった直後は新しい箱が上端にあるが、読み手が上端へ戻ったのではないので、覚えた点へ送る
    let last = docScroller().box
    // 自分で直したスクロールで、覚えた点を選び直さない(選び直すと少しずつずれていく)
    let ours = false
    const remaining = (box: HTMLElement) => box.scrollHeight - box.clientHeight - box.scrollTop
    let below = remaining(last)
    // スクロールは本文の箱から上がってこない(<main> の scroll は泡立たない)ので、document で捕まえ、本文の箱のものだけを見る
    // (図や表の中の箱を横に送っても、覚えた点を選び直さない)
    const onScroll = (e: Event) => {
      const { page, box } = docScroller()
      if (page ? e.target !== document : e.target !== box) return
      below = remaining(box)
      if (ours) ours = false
      else anchor = pick()
    }
    const restore = () => {
      // いちばん上にいる間は、上端から読んでいるので上端に留める(真ん中に留めると、開いた直後に図の組み上がりで上の内容が
      // 伸びた分だけ下へ送られ、少し下から始まる)
      const scroller = docScroller().box
      // 列幅の変更で一度下端に詰まってから、表の折り返しで同じフレーム内に少し伸びることがある。
      // 読み手が上へ送ったなら下の残りは増える。残りも位置も減ったときは元の段落を維持する。
      const rest = remaining(scroller)
      const clamped = anchor && scroller.scrollTop < anchor.at && rest <= below + 1
      below = rest
      const switched = scroller !== last
      last = scroller
      if (!switched && scroller.scrollTop <= 0) return void (anchor = pick())
      if (!anchor?.el.isConnected) return void (anchor = pick())
      // 覚えた後に送られて、その scroll がまだ届いていない(同じフレームで見出しへ送った・ページを替えて着いた直後に図が組み上がった)。
      // 送った先が読む所なので、前の点へ戻さず、今の位置で覚え直す
      // ただし中身が縮んで、ブラウザが位置を送れる所の下端まで詰めた(読み手も見出しも送っていない)ときは、覚えた点へ直す
      if (!switched && scroller.scrollTop !== anchor.at && !clamped) return void (anchor = pick())
      const r = anchor.el.getBoundingClientRect()
      const d = r.top + anchor.ratio * r.height + anchor.off - centerY()
      if (Math.abs(d) < 0.5) return
      const before = scroller.scrollTop
      scroller.scrollTop = before + d
      anchor.at = scroller.scrollTop
      below = remaining(scroller)
      // 端で止まって動かなければ scroll は起きないので、印も立てない
      if (scroller.scrollTop !== before) ours = true
    }
    root.addEventListener(KEEP_TOP, onKeepTop)
    document.addEventListener("scroll", onScroll, { capture: true, passive: true })
    const ro = new ResizeObserver(restore)
    ro.observe(root)
    return () => {
      root.removeEventListener(KEEP_TOP, onKeepTop)
      document.removeEventListener("scroll", onScroll, { capture: true })
      ro.disconnect()
      boxes.forEach((x, i) => (x.style.overflowAnchor = prevAnchor[i]))
    }
  }, [box])
}
