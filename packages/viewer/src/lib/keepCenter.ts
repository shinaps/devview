import { useLayoutEffect, type RefObject } from "react"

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
    // 広い画面では <main> の中で、狭い画面ではページ全体でスクロールする
    const main = root.closest("main")
    const scroller = main && getComputedStyle(main).overflowY !== "visible" ? main : (document.scrollingElement as HTMLElement)
    const prevAnchor = scroller.style.overflowAnchor
    scroller.style.overflowAnchor = "none"
    const centerY = () => {
      if (scroller === document.scrollingElement) return innerHeight / 2
      const r = scroller.getBoundingClientRect()
      return r.top + r.height / 2
    }
    // 真ん中の高さにある要素を、子へ降りながら一番小さいものまで探す(段落・部品の単位で留めたいので、文の中までは降りない)
    // 真ん中が部品の間の余白に当たったときは、いちばん近い子の端から真ん中までの距離(off)で覚える。
    // 外側の要素の高さの割合で覚えると、中の図の高さが変わったときに割合の分だけずれる
    const pick = (): { el: Element; ratio: number; off: number } | null => {
      const cy = centerY()
      let el: Element = root
      for (let depth = 0; depth < 8; depth++) {
        // 列の端の取っ手は列と同じ高さで並んでいるので、基準にしない
        const kids = [...el.children].filter((c) => !c.matches("[data-col-handle]") && c.getBoundingClientRect().height > 0)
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
          return r.top > cy ? { el: near, ratio: 0, off: cy - r.top } : { el: near, ratio: 1, off: cy - r.bottom }
        }
        if (next.matches("p, li, h1, h2, h3, h4, pre, table, figure, svg, .react-flow")) {
          el = next
          break
        }
        el = next
      }
      if (el === root) return null
      const r = el.getBoundingClientRect()
      return { el, ratio: r.height ? (cy - r.top) / r.height : 0, off: 0 }
    }
    let anchor = pick()
    // 自分で直したスクロールで、覚えた点を選び直さない(選び直すと少しずつずれていく)
    let ours = false
    const onScroll = () => {
      if (ours) ours = false
      else anchor = pick()
    }
    const restore = () => {
      // いちばん上にいる間は、上端から読んでいるので上端に留める(真ん中に留めると、開いた直後に図の組み上がりで上の内容が
      // 伸びた分だけ下へ送られ、少し下から始まる)
      if (scroller.scrollTop <= 0) return void (anchor = pick())
      if (!anchor?.el.isConnected) return void (anchor = pick())
      const r = anchor.el.getBoundingClientRect()
      const d = r.top + anchor.ratio * r.height + anchor.off - centerY()
      if (Math.abs(d) < 0.5) return
      const before = scroller.scrollTop
      scroller.scrollTop = before + d
      // 端で止まって動かなければ scroll は起きないので、印も立てない
      if (scroller.scrollTop !== before) ours = true
    }
    const target = scroller === document.scrollingElement ? window : scroller
    target.addEventListener("scroll", onScroll, { passive: true })
    const ro = new ResizeObserver(restore)
    ro.observe(root)
    return () => {
      target.removeEventListener("scroll", onScroll)
      ro.disconnect()
      scroller.style.overflowAnchor = prevAnchor
    }
  }, [box])
}
