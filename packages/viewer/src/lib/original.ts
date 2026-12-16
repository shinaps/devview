/*
 * 書き出した HTML(devview publish)を開いているときの「HTML で保存」のために、開いた時点の元の文書を覚えておく。
 * main.tsx の最初に読み込み、ほかのモジュールより先(React が描く前)に動かす。何も import しない(先に動くものを増やさない)。
 *
 * 保存する HTML は、publish と同じ形(ビューアの script と CSS、空の #root、文書のデータの #spec)を組み直したもの。
 * 今の DOM をそのまま保存すると、React が描いた本文・開いたモーダル・選んだ項目・スクロールまで入り、開き直すと二重に描いたり
 * 保存した人の画面の状態から始まったりするので使わない。fetch(location.href) で元のファイルを読み直す方法は、file:// と
 * 埋め込みの枠では断られるので使えない。publish に元の形の写しを埋めておく方法は、ビューアの script と CSS(約400万字)を
 * 二重に持つことになる。ビューアの script が動き始めた時点の head と body はまだ publish の書いたままなので、そこで覚えるのが素直
 */
const html = document.documentElement
const spec = document.getElementById("spec")

/** 開く前に head の script(テーマの読み込み)が <html> に付ける data-theme は、保存した人のテーマなので覚えない */
const attrs = (el: Element, skip: string[] = []) =>
  [...el.attributes]
    .filter((a) => !skip.includes(a.name))
    .map((a) => ` ${a.name}="${a.value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`)
    .join("")

const htmlAttrs = attrs(html, ["data-theme"])
const bodyAttrs = attrs(document.body)
/**
 * 開いた時点の子を覚え、保存するときに文字にする。head(ビューアの script と CSS)は約400万字で、日本語を含み2バイトの文字列になるので、
 * 文字にして持つと開いている間ずっと約8MB を使う。ビューアは head の元の要素を書き換えない前提で、要素のまま持つ
 * (書き換えるもの(今は <title>。ビューアが文書の題にする)は文字にして覚える。後から足された要素(Worker の代わりの script・操作デモの style)は入らない)。
 * body は、#spec は要素のまま(ビューアは読むだけで書き換えない)、ほかは文字で覚える(#root はまだ空で、後で React が描く)
 */
const snapshot = (parent: Element, keep: (n: Node) => boolean) =>
  [...parent.childNodes].map((n) =>
    keep(n)
      ? n
      : n.nodeType === Node.ELEMENT_NODE
        ? (n as Element).outerHTML
        : n.nodeType === Node.TEXT_NODE
          ? (n.textContent ?? "")
          : n.nodeType === Node.COMMENT_NODE
            ? `<!--${(n as Comment).data}-->`
            : "",
  )
const head = snapshot(document.head, (n) => n.nodeType === Node.ELEMENT_NODE && (n as Element).tagName !== "TITLE")
const body = snapshot(document.body, (n) => n === spec)
const serialize = (parts: (string | Node)[]) => parts.map((x) => (typeof x === "string" ? x : (x as Element).outerHTML)).join("")

/** publish が書いた元の HTML。データ(#spec)がなければ(serve・開発中)undefined */
export function originalHtml(): string | undefined {
  if (!spec?.textContent?.trim()) return undefined
  // 終わりの空白は落として決まった形で閉じる。</body> と </html> の後ろの改行は、開くと body の終わりの文字に入るので、
  // そのまま書くと保存して開き直すたびに改行が増え、二度保存した HTML が同じにならない
  const b = serialize(body).replace(/\s+$/, "")
  return `<!doctype html>\n<html${htmlAttrs}>\n  <head>${serialize(head)}</head>\n  <body${bodyAttrs}>${b}\n  </body>\n</html>\n`
}
