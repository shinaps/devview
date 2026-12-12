import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { createInterface } from "node:readline/promises"
import { createHash } from "node:crypto"
import { gunzipSync, inflateRawSync } from "node:zlib"
import { parseInlineSpec, specBlocks, zoneService, type Spec } from "@shinaps/devview-schema"

/*
 * クラウドの公式アイコン。
 * 各社の規約は「図での利用」を認めるが、ツールに同梱して配ることは認めていない(書いていない)ので、devview には入れない。
 * 利用者が `devview icons` で各社の公式の配布元から自分のマシンに取得し、publish・serve はその文書で使ったものだけを埋め込む。
 * 公式アイコンのないサービス(Cloudflare・Kafka・Redis・Datadog など)は、Iconify のアイコン集(logos・simple-icons)のロゴで描く。
 * 集の利用条件は各集の license の欄(CC0)だが、ロゴの商標は各社のもの。利用者が非公式のアイコン集でよいと決めた。これも同梱せず、npm レジストリの配布物から取得する。
 * 使う順は 公式 → アイコン集 → devview の種類のアイコン。公式の対応表(ICONS)にあるキーはアイコン集の表(LIBRARY)に入れない
 * (公式を取れなかったとき、例えば Azure に同意していないときに、ロゴが黙って代わりに出ないように)。
 * 配布ページで規約への同意を求める提供元(Azure)は、利用者本人が同意を示したとき(--accept か、端末での y)だけ取得する。
 * 黙って取ると、実行したエージェントやインストールの手順が利用者に代わって同意したことになるため
 * 判断と根拠の URL は catalog/parts.md の「インフラ構成図(クラウドのサービス)」に書く
 */

/** 取得したアイコンの置き場所。DEVVIEW_ICONS で差し替えられる(smoke が、利用者のキャッシュに左右されずに確かめるため) */
export const iconCache = () => process.env.DEVVIEW_ICONS || join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "devview", "icons")

type Source = {
  provider: string
  /** 利用条件の載ったページ。取得の前に出す */
  terms: string
  /** 規約の要約(取得の前に出す) */
  summary: string
  /** 配布 zip の URL。日付やハッシュ入りで版ごとに変わるものは、規約のページから今のリンクを探し、見つからなければこれを使う */
  zip: string
  find?: RegExp
  /** 配布ページで規約への同意(チェックボックス)を求める。利用者が同意したときだけ取得する */
  consent?: boolean
}

const SOURCES = {
  aws: {
    provider: "AWS",
    terms: "https://aws.amazon.com/architecture/icons/",
    summary: "顧客・パートナーがアーキテクチャ図を作るために使える",
    zip: "https://d1.awsstatic.com/onedam/marketing-channels/website/public/shared/architecture-icon-release/Icon-package_07312026.5846e92413caa21490223536cc97f1269e44fa92.zip",
    find: /https:\/\/d1\.awsstatic\.com\/[^"'\s]*Icon-package[^"'\s]*\.zip/,
  },
  azure: {
    provider: "Azure",
    terms: "https://learn.microsoft.com/en-us/azure/architecture/icons/",
    summary: "アーキテクチャ図・研修資料・ドキュメントに使える。複製・配布はその用途に限る",
    zip: "https://arch-center.azureedge.net/icons/Azure_Public_Service_Icons_V25.zip",
    find: /https:\/\/arch-center\.azureedge\.net\/icons\/[^"'\s]+\.zip/,
    consent: true,
  },
  gcp: {
    provider: "Google Cloud",
    terms: "https://cloud.google.com/icons",
    summary: "図や技術文書のための公式の製品アイコン",
    zip: "https://services.google.com/fh/files/misc/core-products-icons.zip",
  },
  // 2025年の新しいアイコンは主要な製品だけなので、それ以外は旧アイコン(同じページで配っている)を使う
  "gcp-legacy": {
    provider: "Google Cloud(旧アイコン)",
    terms: "https://cloud.google.com/icons",
    summary: "図や技術文書のための公式の製品アイコン",
    zip: "https://services.google.com/fh/files/misc/google-cloud-legacy-icons.zip",
  },
} satisfies Record<string, Source>

/**
 * service(コンポーネントのサービスとゾーンの種類)→ 配布 zip の中のファイル。ファイル名の末尾で探す
 * (zip のフォルダには日付が入り、Azure は名前の前に番号が付くので、版が変わっても変わらない部分で合わせる)
 */
const ICONS: Record<string, [keyof typeof SOURCES, string]> = {
  "aws/lambda": ["aws", "/Arch_AWS-Lambda_48.svg"],
  "aws/ecs": ["aws", "/Arch_Amazon-Elastic-Container-Service_48.svg"],
  "aws/fargate": ["aws", "/Arch_AWS-Fargate_48.svg"],
  "aws/eks": ["aws", "/Arch_Amazon-Elastic-Kubernetes-Service_48.svg"],
  "aws/ec2": ["aws", "/Arch_Amazon-EC2_48.svg"],
  "aws/step-functions": ["aws", "/Arch_AWS-Step-Functions_48.svg"],
  "aws/s3": ["aws", "/Arch_Amazon-Simple-Storage-Service_48.svg"],
  "aws/rds": ["aws", "/Arch_Amazon-RDS_48.svg"],
  "aws/aurora": ["aws", "/Arch_Amazon-Aurora_48.svg"],
  "aws/dynamodb": ["aws", "/Arch_Amazon-DynamoDB_48.svg"],
  "aws/elasticache": ["aws", "/Arch_Amazon-ElastiCache_48.svg"],
  "aws/sqs": ["aws", "/Arch_Amazon-Simple-Queue-Service_48.svg"],
  "aws/sns": ["aws", "/Arch_Amazon-Simple-Notification-Service_48.svg"],
  "aws/eventbridge": ["aws", "/Arch_Amazon-EventBridge_48.svg"],
  "aws/kinesis": ["aws", "/Arch_Amazon-Kinesis_48.svg"],
  "aws/redshift": ["aws", "/Arch_Amazon-Redshift_48.svg"],
  "aws/athena": ["aws", "/Arch_Amazon-Athena_48.svg"],
  "aws/bedrock": ["aws", "/Arch_Amazon-Bedrock_48.svg"],
  "aws/cloudfront": ["aws", "/Arch_Amazon-CloudFront_48.svg"],
  "aws/elb": ["aws", "/Arch_Elastic-Load-Balancing_48.svg"],
  "aws/api-gateway": ["aws", "/Arch_Amazon-API-Gateway_48.svg"],
  "aws/secrets-manager": ["aws", "/Arch_AWS-Secrets-Manager_48.svg"],
  "aws/msk": ["aws", "/Arch_Amazon-Managed-Streaming-for-Apache-Kafka_48.svg"],
  "aws/cognito": ["aws", "/Arch_Amazon-Cognito_48.svg"],
  "aws/cloudwatch": ["aws", "/Arch_Amazon-CloudWatch_48.svg"],
  "aws/account": ["aws", "/AWS-Account_32.svg"],
  "aws/region": ["aws", "/Region_32.svg"],
  "aws/vpc": ["aws", "/Virtual-private-cloud-VPC_32.svg"],
  "aws/subnet-public": ["aws", "/Public-subnet_32.svg"],
  "aws/subnet-private": ["aws", "/Private-subnet_32.svg"],
  "azure/functions": ["azure", "-icon-service-Function-Apps.svg"],
  "azure/app-service": ["azure", "-icon-service-App-Services.svg"],
  // Container Apps だけのアイコンはなく、Azure のガイドでも環境のアイコンで描く
  "azure/container-apps": ["azure", "-icon-service-Container-Apps-Environments.svg"],
  "azure/aks": ["azure", "-icon-service-Kubernetes-Services.svg"],
  // Blob Storage はストレージアカウントのアイコンで描く(Blob-Block などは中の BLOB の種類のアイコン)
  "azure/blob-storage": ["azure", "-icon-service-Storage-Accounts.svg"],
  "azure/sql-database": ["azure", "-icon-service-SQL-Database.svg"],
  "azure/cosmos-db": ["azure", "-icon-service-Azure-Cosmos-DB.svg"],
  "azure/cache-for-redis": ["azure", "-icon-service-Cache-Redis.svg"],
  "azure/service-bus": ["azure", "-icon-service-Azure-Service-Bus.svg"],
  "azure/event-hubs": ["azure", "-icon-service-Event-Hubs.svg"],
  "azure/synapse": ["azure", "-icon-service-Azure-Synapse-Analytics.svg"],
  "azure/openai": ["azure", "-icon-service-Azure-OpenAI.svg"],
  "azure/front-door": ["azure", "-icon-service-Front-Door-and-CDN-Profiles.svg"],
  "azure/application-gateway": ["azure", "-icon-service-Application-Gateways.svg"],
  "azure/key-vault": ["azure", "-icon-service-Key-Vaults.svg"],
  "azure/subscription": ["azure", "-icon-service-Subscriptions.svg"],
  "azure/resource-group": ["azure", "-icon-service-Resource-Groups.svg"],
  "azure/vnet": ["azure", "-icon-service-Virtual-Networks.svg"],
  "azure/subnet": ["azure", "-icon-service-Subnet.svg"],
  "gcp/cloud-run": ["gcp", "/CloudRun-512-color-rgb.svg"],
  "gcp/gke": ["gcp", "/GKE-512-color.svg"],
  "gcp/compute-engine": ["gcp", "/ComputeEngine-512-color-rgb.svg"],
  "gcp/cloud-storage": ["gcp", "/Cloud_Storage-512-color.svg"],
  "gcp/cloud-sql": ["gcp", "/CloudSQL-512-color.svg"],
  "gcp/alloydb": ["gcp", "/AlloyDB-512-color.svg"],
  "gcp/spanner": ["gcp", "/CloudSpanner-512-color.svg"],
  "gcp/bigquery": ["gcp", "/BigQuery-512-color.svg"],
  "gcp/vertex-ai": ["gcp", "/VertexAI-512-color.svg"],
  "gcp/cloud-functions": ["gcp-legacy", "/cloud_functions.svg"],
  "gcp/app-engine": ["gcp-legacy", "/app_engine.svg"],
  "gcp/firestore": ["gcp-legacy", "/firestore.svg"],
  "gcp/bigtable": ["gcp-legacy", "/bigtable.svg"],
  "gcp/memorystore": ["gcp-legacy", "/memorystore.svg"],
  "gcp/pubsub": ["gcp-legacy", "/pubsub.svg"],
  "gcp/cloud-tasks": ["gcp-legacy", "/cloud_tasks.svg"],
  "gcp/cloud-cdn": ["gcp-legacy", "/cloud_cdn.svg"],
  "gcp/load-balancing": ["gcp-legacy", "/cloud_load_balancing.svg"],
  "gcp/api-gateway": ["gcp-legacy", "/cloud_api_gateway.svg"],
  "gcp/secret-manager": ["gcp-legacy", "/secret_manager.svg"],
  "gcp/identity-platform": ["gcp-legacy", "/identity_platform.svg"],
  "gcp/cloud-monitoring": ["gcp-legacy", "/cloud_monitoring.svg"],
  "gcp/cloud-logging": ["gcp-legacy", "/cloud_logging.svg"],
  "gcp/project": ["gcp-legacy", "/project.svg"],
  "gcp/vpc": ["gcp-legacy", "/virtual_private_cloud.svg"],
}

/** Iconify のアイコン集。npm レジストリの @iconify-json/<名前> の配布物(tarball)から取得する */
const COLLECTIONS = ["logos", "simple-icons"] as const
type Collection = (typeof COLLECTIONS)[number]

/**
 * service → アイコン集のアイコン。公式の対応表(ICONS)にないキーだけを書く。
 * logos(カラー)は、色がダークモードの地でも見えるもの(どの色も暗い地と見分けられ、黒い部分がない)だけを使い、
 * 黒や暗い色のロゴ(GitHub・Vercel・Kafka など)は simple-icons(単色。ビューアが文字の色で描く)にする
 */
const LIBRARY: Record<string, [Collection, string]> = {
  "aws/quicksight": ["logos", "aws-quicksight"],
  "gcp/managed-kafka": ["simple-icons", "apachekafka"],
  "cloudflare/workers": ["logos", "cloudflare-workers-icon"],
  "cloudflare/pages": ["simple-icons", "cloudflarepages"],
  // Cloudflare のほかの製品(R2・D1・KV・Queues など)は、製品ごとのロゴがアイコン集にないので、ロゴを当てずに種類のアイコン(ストレージ・DB・キュー)で描く。
  // 会社の雲のロゴを当てると全部のコンポーネントが同じ絵になって種類を見分けられず、クラウドの名前はゾーンの札がすでに言っている
  kafka: ["simple-icons", "apachekafka"],
  redis: ["simple-icons", "redis"],
  postgresql: ["simple-icons", "postgresql"],
  mysql: ["simple-icons", "mysql"],
  mongodb: ["logos", "mongodb-icon"],
  elasticsearch: ["simple-icons", "elasticsearch"],
  rabbitmq: ["logos", "rabbitmq-icon"],
  nginx: ["logos", "nginx"],
  datadog: ["simple-icons", "datadog"],
  grafana: ["logos", "grafana"],
  prometheus: ["logos", "prometheus"],
  sentry: ["simple-icons", "sentry"],
  auth0: ["simple-icons", "auth0"],
  okta: ["simple-icons", "okta"],
  stripe: ["simple-icons", "stripe"],
  github: ["simple-icons", "github"],
  slack: ["logos", "slack-icon"],
  vercel: ["simple-icons", "vercel"],
  supabase: ["logos", "supabase-icon"],
  openai: ["simple-icons", "openai"],
}

/** 1つのアイコンの大きさの上限。コンポーネントの icon と同じく、1つの HTML に入れて図のアイコンとして十分な大きさまで */
const ICON_MAX = 100 * 1024

/** キャッシュの中のファイル。名前は対応表のキーから作り、zip の中のパスは使わない(zip のパスでキャッシュの外に書かないため) */
const cached = (key: string) => join(iconCache(), `${key}.svg`)
/** アイコン集から取ったものは別のフォルダに置く(公式のファイルを上書きしない) */
const cachedLibrary = (key: string) => join(iconCache(), "iconify", `${key}.svg`)

/**
 * データのコンポーネント(components と、段階に添付する図の views[].components。どちらも図として描く)と、その icon の欄の場所。
 * アイコンを埋め込む所(icon の画像・service のアイコン)はどれもこの並びを見る
 */
export const specComponents = (spec: Spec) => [
  ...spec.components.map((comp, i) => ({ comp, at: `components.${i}.icon` })),
  ...spec.views.flatMap((view, i) => (view.components ?? []).map((comp, j) => ({ comp, at: `views.${i}.components.${j}.icon` }))),
]

/**
 * 文書で使っている service(データのコンポーネント・ゾーン・段階に添付する図のコンポーネントと、文書の中にその場で書いた構成図の分)。
 * 自分の icon(埋め込み済みの data URL)で描くコンポーネントの分は入れない(HTML に使わない画像を入れない)
 */
function usedServices(spec: Spec): Set<string> {
  const specs = [
    spec,
    ...specBlocks(spec)
      .flatMap((b) => (b.type === "arch" && b.inline ? [parseInlineSpec(b.inline, spec)] : []))
      .flatMap((r) => ("spec" in r ? [r.spec] : [])),
  ]
  return new Set(
    specs
      .flatMap((s) => [...specComponents(s).map(({ comp: c }) => (c.icon?.startsWith("data:") ? undefined : c.service)), ...s.zones.map(zoneService)])
      .filter((k): k is string => !!k),
  )
}

/** 文書で使っていて、キャッシュにあるアイコン(公式、なければアイコン集)を data URL で。HTML には使ったものだけを入れる */
export function iconsFor(specs: Spec[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of new Set(specs.flatMap((s) => [...usedServices(s)]))) {
    const f = ICONS[key] ? cached(key) : LIBRARY[key] ? cachedLibrary(key) : undefined
    if (f && existsSync(f) && statSync(f).size <= ICON_MAX) out[key] = `data:image/svg+xml;base64,${readFileSync(f).toString("base64")}`
  }
  return out
}

/** zip の中のファイル名と中身。中央ディレクトリだけを読み、要るファイルだけを展開する(依存を足さないため) */
function readZip(buf: Buffer): { name: string; read: () => Buffer }[] {
  let end = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i
      break
    }
  if (end < 0) throw new Error("zip として読めません")
  const count = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  const out: { name: string; read: () => Buffer }[] = []
  for (let n = 0; n < count && buf.readUInt32LE(at) === 0x02014b50; n++) {
    const method = buf.readUInt16LE(at + 10)
    const size = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const local = buf.readUInt32LE(at + 42)
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen)
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
    out.push({
      name,
      read: () => {
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
        const data = buf.subarray(start, start + size)
        if (method === 0) return Buffer.from(data)
        if (method === 8) return inflateRawSync(data)
        throw new Error(`${name} の圧縮方式(${method})を読めません`)
      },
    })
  }
  return out
}

/**
 * 時間の上限を付けて取得する。配布元が応答しないまま止まると、devview icons(インストールの後に利用者が流す)が終わらないため。
 * 時間切れは、何をどうすればよいかの文にする
 */
async function fetchWithin<T>(url: string, ms: number, read: (r: Response) => Promise<T>): Promise<T> {
  try {
    // 上限は中身を読み終えるまでに掛かる(遅い配布元で本文の受け取りが止まっても終わる)
    const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await read(res)
  } catch (e) {
    if ((e as Error).name === "TimeoutError") throw new Error(`${url} が ${ms / 1000} 秒で応答しませんでした。ネットワークを確かめて devview icons をやり直してください`)
    throw e
  }
}

/** 規約などのページ・レジストリの情報と、配布物(zip・tarball。数十 MB になる)の上限 */
const PAGE_MS = 30_000
const FILE_MS = 180_000

/** 規約のページから今の配布 zip のリンクを探す。見つからなければ既知の URL */
async function zipUrl(s: Source): Promise<string> {
  if (!s.find) return s.zip
  try {
    const page = await fetchWithin(s.terms, PAGE_MS, (r) => r.text())
    return s.find.exec(page)?.[0] ?? s.zip
  } catch {
    return s.zip
  }
}

/**
 * 配布 zip の中身。DEVVIEW_ICON_ZIPS(フォルダ)があれば、ネットにつながず <id>.zip を読む
 * (smoke が fixtures の zip で取得の流れを確かめるため)
 */
async function zipOf(id: string, s: Source): Promise<{ url: string; buf: Buffer }> {
  const local = process.env.DEVVIEW_ICON_ZIPS
  if (local) return { url: join(local, `${id}.zip`), buf: readFileSync(join(local, `${id}.zip`)) }
  const url = await zipUrl(s)
  return { url, buf: Buffer.from(await fetchWithin(url, FILE_MS, (r) => r.arrayBuffer())) }
}

/** tar.gz の中の、名前の合うファイルの中身。ふつうのファイル(種類 0)だけを見る(依存を足さないため) */
function readTgz(buf: Buffer, want: string[]): Map<string, Buffer> {
  const tar = gunzipSync(buf)
  const out = new Map<string, Buffer>()
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const field = (from: number, len: number) => tar.toString("utf8", at + from, at + from + len).replace(/\0[\s\S]*$/, "")
    const prefix = field(345, 155)
    const name = prefix ? `${prefix}/${field(0, 100)}` : field(0, 100)
    const size = parseInt(field(124, 12).trim() || "0", 8)
    const type = field(156, 1)
    if ((type === "0" || type === "") && want.includes(name)) out.set(name, Buffer.from(tar.subarray(at + 512, at + 512 + size)))
    at += 512 + Math.ceil(size / 512) * 512
  }
  return out
}

/**
 * アイコン集の配布物。npm レジストリの最新版の tarball を取り、レジストリが示す integrity(sha512)と照らす。
 * DEVVIEW_ICON_ZIPS(フォルダ)があれば、ネットにつながず <名前>.tgz を読む(smoke のため)
 */
async function tarballOf(name: Collection): Promise<Buffer> {
  const local = process.env.DEVVIEW_ICON_ZIPS
  if (local) return readFileSync(join(local, `${name}.tgz`))
  const meta = await fetchWithin(`https://registry.npmjs.org/@iconify-json/${name}/latest`, PAGE_MS, (r) => r.json() as Promise<{ dist: { tarball: string; integrity: string } }>)
  const dist = meta.dist
  const buf = Buffer.from(await fetchWithin(dist.tarball, FILE_MS, (r) => r.arrayBuffer()))
  const [algo, digest] = dist.integrity.split("-")
  if (createHash(algo).update(buf).digest("base64") !== digest) throw new Error("配布物の integrity が合いません")
  return buf
}

type IconSet = { width?: number; height?: number; icons: Record<string, IconData>; aliases?: Record<string, { parent: string }> }
type IconData = { body: string; left?: number; top?: number; width?: number; height?: number }

/** Iconify のアイコンを1枚の SVG に。大きさは、アイコンに書いてなければ集の既定(なければ 16) */
function iconSvg(set: IconSet, name: string): string | undefined {
  const icon = set.icons[name] ?? set.icons[set.aliases?.[name]?.parent ?? ""]
  if (!icon) return undefined
  const w = icon.width ?? set.width ?? 16
  const h = icon.height ?? set.height ?? 16
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.left ?? 0} ${icon.top ?? 0} ${w} ${h}" width="${w}" height="${h}">${icon.body}</svg>`
}

/** アイコン集を取得し、対応表にあるものだけを置く。集の名前・版・利用条件を1行で出す。置いた数 */
async function downloadCollection(name: Collection, log: (s: string) => void, missing: string[]): Promise<number> {
  const keys = Object.keys(LIBRARY).filter((k) => LIBRARY[k][0] === name)
  const files = readTgz(await tarballOf(name), ["package/icons.json", "package/package.json", "package/info.json"])
  const read = <T>(f: string): T => JSON.parse(files.get(`package/${f}`)?.toString("utf8") ?? "null") ?? {}
  const pkg = read<{ name?: string; version?: string }>("package.json")
  const info = read<{ name?: string; version?: string; license?: { title?: string; spdx?: string; url?: string } }>("info.json")
  const set = read<IconSet>("icons.json")
  if (!set.icons) throw new Error("icons.json がありません")
  let saved = 0
  for (const key of keys) {
    const svg = iconSvg(set, LIBRARY[key][1])
    if (!svg || svg.length > ICON_MAX) {
      missing.push(key)
      continue
    }
    mkdirSync(dirname(cachedLibrary(key)), { recursive: true })
    writeFileSync(cachedLibrary(key), svg)
    saved++
  }
  const license = info.license ? `${info.license.spdx ?? info.license.title}(${info.license.url})` : "license の欄がありません"
  log(`  ✓ アイコン集 ${info.name ?? name}: ${pkg.name} ${pkg.version}${info.version ? `(${info.name} ${info.version})` : ""}・利用条件 ${license}`)
  return saved
}

/** 同意が要る提供元の id(--accept に書ける値) */
export const CONSENT_IDS = (Object.entries(SOURCES) as [string, Source][]).filter(([, s]) => s.consent).map(([id]) => id)

/** 同意が要る提供元を取得してよいか。--accept で示したか、端末で規約を見せて y と答えたときだけ。端末でなければ聞かない(エージェントやインストールが代わりに答えないため) */
async function consented(id: string, s: Source, accept: string[], log: (s: string) => void): Promise<boolean> {
  if (accept.includes(id)) return true
  if (!process.stdin.isTTY || !process.stdout.isTTY) return false
  log(`  ${s.provider} は、配布ページで次の規約への同意を求めています: ${s.summary}。${s.terms}`)
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return /^y(es)?$/i.test((await rl.question(`  規約を読み、同意して ${s.provider} のアイコンを取得しますか? [y/N] `)).trim())
  } finally {
    rl.close()
  }
}

/**
 * devview icons: 各社の公式の配布元とアイコン集の配布物からアイコンを取得し、対応表にあるものだけをキャッシュに置く。1つでも取得できれば成功。
 * 同意が要る提供元は、利用者が同意したときだけ取得し、そうでなければ同意の仕方を案内して飛ばす
 */
export async function downloadIcons(accept: string[], log: (s: string) => void, warn: (s: string) => void): Promise<number> {
  const unknown = accept.filter((a) => !CONSENT_IDS.includes(a))
  if (unknown.length) {
    warn(`--accept に書けるのは ${CONSENT_IDS.join(" / ")} です(${unknown.join(" ")} は同意なしで取得するか、取得しません)`)
    return 1
  }
  log("クラウドの公式アイコンを、各社の配布元から取得します。使えるのは各社の規約の範囲です(devview には同梱していません)。")
  for (const s of (Object.values(SOURCES) as Source[]).filter((s, i, all) => all.findIndex((x) => x.terms === s.terms) === i))
    log(`  ${s.provider}: ${s.summary}。${s.terms}${s.consent ? "(取得には同意が要ります)" : ""}`)
  log(
    "  公式アイコンのないサービス(Cloudflare・Kafka・Redis など)は、Iconify のアイコン集(logos・simple-icons)のロゴを npm レジストリから取得します。利用条件は各集の license の欄、ロゴの商標は各社のものです。",
  )
  let saved = 0
  const missing: string[] = []
  for (const [id, s] of Object.entries(SOURCES) as [keyof typeof SOURCES, Source][]) {
    const keys = Object.keys(ICONS).filter((k) => ICONS[k][0] === id)
    if (s.consent && !(await consented(id, s, accept, log))) {
      warn(`  ${s.provider} は同意がないので取得しません。規約(${s.terms})を読んで同意するなら devview icons --accept ${id}`)
      continue
    }
    try {
      const { url, buf } = await zipOf(id, s)
      const entries = readZip(buf).filter((e) => !e.name.startsWith("__MACOSX/"))
      for (const key of keys) {
        const hit = entries.find((e) => e.name.endsWith(ICONS[key][1]))
        const svg = hit?.read()
        if (!svg || svg.length > ICON_MAX) {
          missing.push(key)
          continue
        }
        mkdirSync(dirname(cached(key)), { recursive: true })
        writeFileSync(cached(key), svg)
        saved++
      }
      log(`  ✓ ${s.provider}(${url})`)
    } catch (e) {
      warn(`  ${s.provider} を取得できませんでした: ${(e as Error).message}`)
      missing.push(...keys)
    }
  }
  for (const name of COLLECTIONS)
    try {
      saved += await downloadCollection(name, log, missing)
    } catch (e) {
      warn(`  アイコン集 ${name} を取得できませんでした: ${(e as Error).message}`)
      missing.push(...Object.keys(LIBRARY).filter((k) => LIBRARY[k][0] === name))
    }
  if (missing.length) warn(`  見つからなかったもの(自前のアイコンで描きます): ${missing.join(" ")}`)
  log(`${saved} 個を ${iconCache()} に置きました。publish・serve で、文書で使ったものだけを埋め込みます。`)
  return saved ? 0 : 1
}
