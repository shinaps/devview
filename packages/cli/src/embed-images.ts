import { existsSync, readFileSync, realpathSync, statSync } from "node:fs"
import { basename, dirname, extname, resolve, sep } from "node:path"
import { docImages, imageProblem, IMAGE_TYPES, parseDoc, type Validation } from "@shinaps/devview-schema"

/** 文書に埋め込んだ画像。w・h は本文に描く大きさ(CSS の px。Retina の2倍の画像は半分) */
export type DocImage = { src: string; w: number; h: number }

/*
 * 大きさの上限。HTML には base64(4/3 倍)で入り、ビューアそのものも数 MB ある。
 * アーティファクトはファイルで送ると 1 つ 32 MiB までなので、合計 15 MB(base64 で約 20 MB)とビューアで収まる。
 * 1 枚は、Retina の画面全体のスクリーンショット(2880×1800 の PNG)が 1〜3 MB なので 3 MB まで。超えるのは写真か縮めていない画像
 */
const ONE_MAX = 3 * 1024 * 1024
const TOTAL_MAX = 15 * 1024 * 1024
const MB = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`
const SHRINK = "macOS なら sips -Z 1600 <画像> で長い辺を 1600px に縮められます。写真のような画像は sips -s format jpeg -s formatOptions 80 <画像> --out <名前>.jpg で JPEG にすると小さくなります"

/**
 * 文書の画像(文書の .md からの相対パス)を読み、data URI にして返す。HTML を1枚で完結させるため、外のファイルや URL は読ませない。
 * 誤りは書き出しを止めるエラーにする(画像の抜けた文書を人に見せない)。キーは文書に書いたパスのまま
 */
export function embedImages(docFile: string, pages: { doc: string; file?: string }[], errors: Validation["errors"]): Record<string, DocImage> {
  const out: Record<string, DocImage> = {}
  const dir = realpathSync(dirname(docFile))
  let total = 0
  // ページ(<id>.<page>.md)は最初のページと同じフォルダにあるので、どのページの画像も同じフォルダからの相対パスで読む。大きさの上限は全ページの合計(1枚の HTML に入る)
  for (const { x, file } of pages.flatMap((p) => docImages(parseDoc(p.doc)).map((x) => ({ x, file: p.file })))) {
    const at = file ? `${file} ${x.line} 行目` : `文書 ${x.line} 行目`
    // 説明・URL・外・形式の誤りは validate が出している
    if (imageProblem(x) || out[x.path]) continue
    const path = resolve(dir, x.path)
    if (!existsSync(path)) {
      errors.push({ path: at, message: `画像 ${x.path} がありません。文書(${basename(docFile)})からの相対パスで書いてください` })
      continue
    }
    // リンクをたどった先も文書のフォルダの中か確かめる(リンクで秘密のファイルを指せないように)
    const real = realpathSync(path)
    if (real !== dir && !real.startsWith(dir + sep)) {
      errors.push({ path: at, message: `画像 ${x.path} はリンクで文書のフォルダの外を指しています。画像そのものを文書のフォルダに置いてください` })
      continue
    }
    const size = statSync(real).size
    if (size > ONE_MAX) {
      errors.push({ path: at, message: `画像 ${x.path} が ${MB(size)} あります。1枚 ${MB(ONE_MAX)} までにしてください(${SHRINK})` })
      continue
    }
    const bytes = readFileSync(real)
    const dim = imageSize(bytes)
    if (!dim) {
      errors.push({ path: at, message: `画像 ${x.path} の寸法が読めません。壊れていないか、拡張子と中身の形式が合っているか確かめてください` })
      continue
    }
    total += size
    // Retina のスクリーンショットは、名前の @2x か、画像に書かれた解像度(144dpi など)で2倍の画像として描く
    const scale = /@2x\.[^.]+$/i.test(x.path) ? 2 : dim.scale
    out[x.path] = { src: `data:${IMAGE_TYPES[extname(real).toLowerCase()]};base64,${bytes.toString("base64")}`, w: Math.round(dim.w / scale), h: Math.round(dim.h / scale) }
  }
  if (total > TOTAL_MAX) errors.push({ path: "doc", message: `文書の画像が合わせて ${MB(total)} あります。${MB(TOTAL_MAX)} までにしてください(枚数を絞るか、${SHRINK})` })
  return out
}

/**
 * 画像の寸法と、画像に書かれた解像度からの倍率(Retina の 144dpi なら 2)。読めなければ undefined。
 * 頭のバイトだけを読む(画像のライブラリを入れない)
 */
export function imageSize(b: Buffer): { w: number; h: number; scale: number } | undefined {
  // PNG: IHDR の幅・高さと、pHYs の 1m あたりの画素数(72dpi が 2835、144dpi が 5669)
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) {
    let scale = 1
    for (let p = 8; p + 8 <= b.length; ) {
      const len = b.readUInt32BE(p)
      const type = b.toString("latin1", p + 4, p + 8)
      if (type === "pHYs" && p + 17 <= b.length && b[p + 16] === 1) scale = dpiScale(b.readUInt32BE(p + 8) * 0.0254)
      if (type === "IDAT" || type === "IEND") break
      p += 12 + len
    }
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), scale }
  }
  // GIF
  if (b.length > 10 && b.toString("latin1", 0, 3) === "GIF") return { w: b.readUInt16LE(6), h: b.readUInt16LE(8), scale: 1 }
  // JPEG: JFIF の解像度(単位が dpi のとき)と、SOF の幅・高さ
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let scale = 1
    for (let p = 2; p + 9 < b.length; ) {
      if (b[p] !== 0xff) return undefined
      const marker = b[p + 1]
      const len = b.readUInt16BE(p + 2)
      if (marker === 0xe0 && b.toString("latin1", p + 4, p + 9) === "JFIF\0" && b[p + 11] === 1) scale = dpiScale(b.readUInt16BE(p + 12))
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { w: b.readUInt16BE(p + 7), h: b.readUInt16BE(p + 5), scale }
      p += 2 + len
    }
    return undefined
  }
  // WebP: VP8(非可逆)・VP8L(可逆)・VP8X(拡張)
  if (b.length > 30 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") {
    const chunk = b.toString("latin1", 12, 16)
    if (chunk === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff, scale: 1 }
    if (chunk === "VP8L") {
      const bits = b.readUInt32LE(21)
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1, scale: 1 }
    }
    if (chunk === "VP8X") return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1, scale: 1 }
  }
  return undefined
}

/** 解像度(dpi)を倍率に。144dpi 前後なら 2、それ以外は 1(72dpi・96dpi・書かれていない画像は等倍) */
const dpiScale = (dpi: number) => (dpi >= 130 && dpi <= 160 ? 2 : 1)
