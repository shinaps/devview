import { recipeHelp } from "./recipes/menu.js"
import { bunx, cli } from "./runtime.js"

const links = `DEVVIEW_PREVIEWS=1  preview のURLとOGP画像を取得（既定は取得しない。先頭12件まで）
--no-link-icons  リンク先のアイコンを取得しない（DEVVIEW_LINK_ICONS=0 でも可）
既定では HTTPS のリンク先からアイコンを取得し、~/.cache/devview/favicons に30日間保存します。`

// 説明を求めたときは、文書の読み込みやサーバーの起動、アイコン取得より先に終了する。
const commands: [name: string, purpose: string, usage: string][] = [
  [
    "pr",
    "GitHub PR の資料を計画・添付",
    `${cli} pr plan <PR-URL>
${cli} pr <PR-URL> report.html --base <SHA> --head <SHA> [--name <資料名>]

plan は変更ファイルとタイトルから資料の候補を JSON で返します。投稿しません。
plan は資料のまとめ方と変更範囲を返します。資料名の使えない記号は自動で整形します。
添付には分析時の完全な SHA を指定します。gh と github/gh-pr-artifact が必要です。
既定は文書タイトルです。同じ投稿者・同じ資料名なら更新、別名なら新規作成します。HTML の全内容が PR の閲覧者に共有されます。`,
  ],
  ["recipe", "開発時間・コードの構成・変更の集中を可視化", recipeHelp],
  [
    "catalog",
    "部品ガイドを HTML に保存",
    `${cli} catalog [-o out.html]

既定の保存先は devview-catalog.html です。既存のファイルは上書きしません。`,
  ],
  [
    "check",
    "文書とデータを検証",
    `${cli} check [dir|file...] [--strict]

フォルダまたは文書を指定します。省くと .devview を検証します。--strict は警告が残った場合も失敗します。`,
  ],
  [
    "serve",
    "文書をローカルでプレビュー",
    `${cli} serve [dir|file] [--port n] [--no-link-icons] [--hear]

--hear は利用者が送信した回答をローカルの標準出力にJSONで出します。出力の共有・保存に注意してください。

既定では .devview の文書を http://127.0.0.1:4173/ で表示します。
ファイルを指定するとその文書だけを開きます。--port 0 で空きポートを選べます。

${links}`,
  ],
  [
    "publish",
    "文書を単一の HTML に保存",
    `${cli} publish <file...> [-o out.html] [--no-link-icons] [--pr [--previous previous.html]]

--previous は前回のPR用HTMLと節ごとに比較し、追加・変更した節と削除した見出しを示します。
--pr は Chrome で1ページを描画し、PR向けに本文・表・図・画像比較・タブを保存します。select・deck・directory は本文直下に置いてください。操作デモは各状態の画像を用意してください。

文書とデータを埋め込みます。複数の文書は同じ HTML で切り替えられます。

${links}`,
  ],
  [
    "image",
    "図・節・ページを画像に保存",
    `${cli} image <file> <ID|題|見出し> [-o out.webp]
${cli} image <file> --list [--json]
${cli} image <file> --all [-o dir]
${cli} image <file> --page [<page>] [-o out.webp]
${cli} image <file> --section <見出し> [-o out.webp]

手元の Chrome で画像を書き出します。図は ID・題・直前の見出しで選べます。
--list     図の一覧を表示。一覧の target を ${cli} image <file> <target> に渡すとその図だけを保存
--all      すべての図をフォルダに保存
--page     ページ全体を保存。名前を省くと指定したファイルのページ
--section  見出し（# 〜 ###）の文字かリンク先を指定して節を保存

長いページや節は見出しの前で区切り、-01、-02… に分けます。
-o を省くと OS の一時フォルダの devview-images/<id>/ に保存します。
--format png|webp        既定は webp。出力先の拡張子でも指定できます
--orient auto|down|right 図の向き（自動・縦・横）
--dark                   ダークモード
--json                   図の一覧や保存結果を JSON 配列で出力
保存結果には path、bytes、contentType、width、height、title、alt、name が含まれます。

${links}`,
  ],
  [
    "outline",
    "見出し・部品・字数・検証結果を一覧表示",
    `${cli} outline <file> [--json]

節ごとの部品と行番号、地の文の字数、エラーや注意を表示します。`,
  ],
  [
    "icons",
    "図に使うアイコンを取得",
    `${cli} icons [--accept azure]

クラウドの公式アイコンと、Iconify のロゴ（npm）を取得します。
Azure の規約を読んで同意した場合だけ --accept azure を指定してください。`,
  ],
]
if (bunx) {
  commands.push(["setup", "従来の方法でスキルを登録（移行用）", `${cli} setup`])
  commands.push(["skill", "スキルの手順のパスを表示", `${cli} skill devview|devview-review|devview-pr`])
}

export const help = [
  `${cli} <command>`,
  "",
  ...commands.map(([name, description]) => "  " + name.padEnd(11) + description),
  "",
  "  -v, --version  版を表示",
  "  -h, --help     使い方を表示",
  "",
  `各コマンドの使い方は ${cli} <command> --help で確認できます。`,
].join("\n")

export const commandHelp = (name: string) => commands.find(([key]) => key === name)?.[2]
