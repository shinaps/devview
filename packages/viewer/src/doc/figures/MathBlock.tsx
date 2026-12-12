import type { Figure } from "@shinaps/devview-schema"
import { HScroll } from "../../components/parts"
import { cn } from "@/lib/utils"

type P = Extract<Figure, { kind: "math" }>

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * 数式の組版の見た目。MathML はブラウザが組むので、要るのは次だけ(Temml の CSS のうち、devview で使う所。部品の CSS を styles.css に書かない決まりなので、ここに置く):
 * - 数式のフォント: OS に入っている数式のフォント(Windows の Cambria Math・macOS の STIX Two Math)。どれもなければブラウザの math。埋め込まない
 * - aligned・cases の列の揃え(Temml は列に tml-right / tml-left を付ける。付けないと列が真ん中に揃い、= の位置がずれる。Chromium の MathML のセルは right ではなく -webkit-right でしか寄らない)
 * - aligned の行の間(tml-jot)
 * - 表(行列・cases・aligned)のセルの余白。MathML Core の既定は 0.5ex 0.4em だが、Tailwind の preflight が全部の要素の padding を 0 にするので、
 *   行列の行どうしがくっつく。既定の値に戻す(Temml が左右の余白を style で書いたセルは、そちらが勝つ)
 * 色は文字の色(currentColor)のままなので、ダークでもそのまま読める
 */
export const MATH_CLASS =
  "[&_math]:font-['Cambria_Math','STIX_Two_Math','STIXTwoMath-Regular','Latin_Modern_Math',math] [&_math]:not-italic [&_.tml-right]:[text-align:-webkit-right] [&_.tml-left]:[text-align:-webkit-left] [&_mtd]:px-[0.4em] [&_mtd]:py-[0.5ex] [&_mtable.tml-jot>mtr>mtd]:py-[0.7ex]"

/**
 * ```math の囲み。式ごとに1行のブロックで、真ん中に置く。本文の列より長い式は、その式だけ横に送れる(HScroll。端はぼかさない)。
 * 読めない式は、書いたままの LaTeX を誤りの色で出す(check がエラーにするので、ふつうは出ない)
 */
export function MathBlock({ f }: { f: P }) {
  return (
    <div data-figure="math" className={cn("grid gap-1 text-[1.05rem] text-ink", MATH_CLASS)}>
      {f.items.map((x, i) =>
        x.html ? (
          <HScroll key={i}>
            {/* 分数の MathML が行の下に張り出す分を上下の余白に含め、横送りの枠に縦スクロールを作らない。 */}
            {/* 長い式は中身の幅で横に送り、短い式は列の真ん中に置く。番号(\tag)は右端に置く(左にも同じ幅の空きを取り、式を真ん中のまま保つ) */}
            <div data-math-item className="grid w-max min-w-full grid-cols-[1fr_auto_1fr] items-center gap-4 py-2">
              <span />
              <span dangerouslySetInnerHTML={{ __html: x.html }} />
              {x.tag !== undefined ? (
                <span data-math-tag className="justify-self-end" dangerouslySetInnerHTML={{ __html: `<math><mtext>(${esc(x.tag)})</mtext></math>` }} />
              ) : (
                <span />
              )}
            </div>
          </HScroll>
        ) : (
          <pre key={i} data-math-error className="overflow-x-auto font-mono text-sm text-err">
            {x.tex}
          </pre>
        ),
      )}
    </div>
  )
}
