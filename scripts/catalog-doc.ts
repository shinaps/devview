// 人が見る部品カタログの文書を、書き手の資料 catalog/parts.md から組み立てる。
// parts.md の各項目は「描かれ方(文書のソースそのもの)・説明の文・書き方(````markdown の囲み)」でできている。
// 書き出しには描かれ方だけを残す: 書き方の囲みの中身と同じ文が、その前に描かれ方として書いてあるので、そこを残し、
// 書き方の囲み・説明の文・データの形の見本(json のコード)は外す。項目ごとの手作業はしない(新しい部品を parts.md に足せば、そのまま並ぶ)
import { embedGroups, parseDoc, type DocBlock, type Spec } from "../packages/schema/src/index.ts"

/** 目次のまとまり。この順に並べる。どこにも当たらない新しい種類の部品は図に入れる(足される部品はたいてい図なので) */
export const GROUPS = ["図", "グラフ", "データ", "レビュー", "文章"] as const
type Group = (typeof GROUPS)[number]

/**
 * 項目の見出しの下に出す1行の「何を見せる部品か」。parts.md の説明は書き方の説明なので、見る人向けの1行はここに持つ。
 * ここにない項目(新しく足された部品)は、parts.md の説明のうちコードを含まない最初の1文を出す
 */
const SUMMARY: Record<string, string> = {
  "見出し・段落・箇条書き": "文書の地の文。見出し・段落・箇条書き・番号付きの手順。",
  "強調・コード・引用・リンク": "文の中の強調・コード・引用と、外や文書の中へのリンク。",
  要素へのチップ: "文の中から部品・API・テーブルなどを指す、押して移れる名前。",
  チェックリスト: "読み手が押して印を付けられる、やることの一覧。",
  囲み: "決めてほしいこと・注意・危険など、読み落とせない文を目立たせる枠。",
  表: "権限や網羅を記号の色で、作業の状態をピルで読ませる表。",
  時系列: "出来事を時刻の順に縦に並べた記録。",
  時系列グラフ: "値の推移を、しきい値と出来事の線と一緒に見せるグラフ。",
  増減の内訳: "開始から合計までの増減を、項目ごとの棒の上がり下がりで見せる。",
  トレース: "1つの処理の区間ごとの時間を、棒の長さで見せる。",
  状態遷移図: "どの状態から何をするとどこへ移るか。",
  ファイルツリー: "変えたファイルを、フォルダの入れ子と新規・変更・削除の印で見せる。",
  数値: "大事な数を大きな数字で並べ、良し悪しを色で見せる。",
  左右の比較: "変更前と変更後、案と案を左右に並べる。",
  API: "API ごとの受け取る項目・返す項目・エラーと、処理がたどる部品。",
  イベント: "発行する部品からトピックを通って受ける部品へ届くイベントと、そのペイロード。",
  "エラーのヘッダ・すべてのメソッド": "エラーのときだけ返すヘッダと、どのメソッドでも受ける API。",
  "API の変更前と変更後": "版を上げた API の、前のパス・型・名前と今の違い。",
  "テーブル・バケット": "テーブルの列・札・説明と、バケットの決まり。",
  索引: "複合索引の列の順と、足した・消した索引。",
  ER図: "外部キーでつながったテーブルの関係。",
  ER図の変更前と変更後: "列を変えたテーブルの、変更前と変更後の定義を左右に並べる。",
  列の名前の変更: "名前を変えた列の、前の名前と今の名前。",
  ストーリーとフロー: "誰が何をしたいかと、それを実現する手順の図。",
  影響: "変更で起きることと、判断の材料・元に戻せるか。",
  実装レビューの見るべき所: "レビューで読んでほしいコードの場所と、その理由。",
  "判断・未決事項": "選んだ案と理由、決めてほしいことと案の比べ。",
  一覧: "データにある同じ種類の要素を、全部並べる。",
  前提: "読む前に知っておく前提。",
  構成図: "部品とつながりの全体と、話題の部品の強調。",
  "新規・変更・削除の部品": "構成図の中で、足す・変える・消す部品を見分ける。",
  部品の量の変更前後: "構成図の箱に、部品ごとの費用などの量の変更前と変更後を出す。",
  障害の起きた部品: "構成図の中で、障害・劣化した部品を見分ける。",
  "インフラ構成図(クラウドのサービス)": "クラウドのサービスと、アカウント・リージョン・VPC の入れ子。",
  "公式アイコンのないサービス(アイコン集のロゴ)": "公式の図用アイコンのないサービスを、ロゴで描いた構成図。",
  差分: "コードの変更前と変更後を左右に並べる。",
  ふつうのコード: "コマンドや JSON の例を、色を付けたコピーできるコードで見せる。",
  "例: 運用手順(文書だけ)": "データなしで書いた運用手順の文書の例。",
  ガントチャート: "作業の期間・依存・マイルストーンを日付の軸に並べた計画。",
  ユーザージャーニー: "段階ごとの行動と、満足度の上がり下がり。",
  かんばん: "状態の列ごとに並べた作業のカード。",
  "Git のブランチ図": "コミット・ブランチ・マージ・タグでたどるリリースの流れ。",
  タイミング図: "時間に沿った、レーンごとの信号や状態の変化。",
}

export type CatalogItem = { title: string; group: Group; summary: string; body: string }

// 囲みの開き。閉じは同じ数の ` で始まる行(parseDoc と同じ読み方。5つの ` の囲みの中の4つの ` の囲みは閉じにならない)
const FENCE = /^(`{3,})\s*(\S*)/
const HEADING = /^#{2,3}\s+(.+)$/

/** parts.md を項目に分ける。項目は、描かれ方が1つでもある見出し(中身のない見出し「地の文」などはまとまりの名前なので項目にしない) */
export function catalogItems(md: string, spec: Spec): CatalogItem[] {
  const lines = md.split("\n")
  const fences: { start: number; end: number; how: boolean }[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = FENCE.exec(lines[i])
    if (!m) continue
    let j = i + 1
    while (j < lines.length && !lines[j].startsWith(m[1])) j++
    fences.push({ start: i, end: Math.min(j, lines.length - 1), how: m[2] === "markdown" && m[1].length >= 4 })
    i = j
  }
  // 書き方の囲みの中身と同じ行の並びを、その囲みより前で一番近い所から探す。そこが描かれ方
  const shown = new Set<number>()
  for (const f of fences.filter((f) => f.how)) {
    const want = lines.slice(f.start + 1, f.end)
    for (let s = f.start - want.length; s >= 0; s--) {
      if (want.every((l, k) => lines[s + k] === l)) {
        want.forEach((_, k) => shown.add(s + k))
        break
      }
    }
  }
  type Draft = { title: string; parts: string[]; prose: string[] }
  const drafts: Draft[] = []
  let cur: Draft | undefined
  for (let i = 0; i < lines.length; i++) {
    if (shown.has(i)) {
      let j = i
      while (shown.has(j + 1)) j++
      cur?.parts.push(lines.slice(i, j + 1).join("\n"))
      i = j
      continue
    }
    const f = fences.find((x) => x.start === i)
    if (f) {
      const text = lines.slice(f.start, f.end + 1).join("\n")
      // 書き方の囲みとふつうのコード(データの形の見本の json など)は外す。部品になる囲み(devview・chart など、新しい種類も)は描かれ方として残す
      if (!f.how && parseDoc(text).some((b) => b.type !== "code")) cur?.parts.push(text)
      i = f.end
      continue
    }
    const h = HEADING.exec(lines[i])
    if (h) {
      cur = { title: h[1].trim(), parts: [], prose: [] }
      drafts.push(cur)
    } else if (lines[i].trim()) cur?.prose.push(lines[i])
  }
  return drafts
    .filter((d) => d.parts.length)
    .map((d) => {
      const body = d.parts.join("\n\n")
      return { title: d.title, group: groupOf(parseDoc(body), spec), summary: SUMMARY[d.title] ?? firstSentence(d.prose), body }
    })
}

/** 書き出す文書。まとまりごとの見出しの下に、項目の見出し・1行の説明・描かれ方を並べる */
export function catalogDoc(md: string, spec: Spec): string {
  const items = catalogItems(md, spec)
  return GROUPS.flatMap((g) => {
    const xs = items.filter((x) => x.group === g)
    return xs.length ? [`## ${g}`, ...xs.flatMap((x) => [`### ${x.title}`, ...(x.summary ? [x.summary] : []), x.body])] : []
  }).join("\n\n") + "\n"
}

/**
 * 説明の中の、コード(書き方)を含まない最初の1文。見る人のカタログに書き方を出さないため、どの文にもコードがあれば空にする
 */
function firstSentence(prose: string[]): string {
  const text = prose.filter((l) => !/^\s*[-|>*\d]/.test(l)).join("")
  return text.match(/[^。]+。/g)?.find((x) => !x.includes("`"))?.trim() ?? ""
}

/** 項目のまとまりは、最初の部品の種類で決める(地の文だけの項目は文章) */
function groupOf(blocks: DocBlock[], spec: Spec): Group {
  const b = blocks.find((x) => x.type !== "md")
  if (!b) return "文章"
  switch (b.type) {
    case "chart":
    case "trace":
    case "stats":
      return "グラフ"
    case "timeline":
    case "compare":
    case "code":
    case "assumptions":
      return "文章"
    case "diff":
      return "レビュー"
    case "list":
      return b.what === "api" || b.what === "data" ? "データ" : b.what === "stories" ? "図" : "レビュー"
    case "embed": {
      const g = embedGroups(spec, b.ids)[0]
      if (!g || g.kind !== "cards") return "図"
      const id = g.ids[0]
      if (spec.endpoints.some((e) => e.id === id) || spec.data.tables.some((t) => t.name === id) || spec.data.buckets.some((x) => x.name === id)) return "データ"
      if (spec.stories.some((s) => s.id === id) || spec.flows.some((f) => f.id === id)) return "図"
      return "レビュー"
    }
    default:
      // 構成図・ER図・状態遷移図・ファイルツリーと、まだ知らない新しい種類の図
      return "図"
  }
}
