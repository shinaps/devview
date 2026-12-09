import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { createInterface } from "node:readline/promises"
import { inflateRawSync } from "node:zlib"
import { parseDoc, parseInlineArch, zoneService, type Spec } from "@shinaps/devview-schema"

/*
 * クラウドの公式アイコン。
 * 各社の規約は「図での利用」を認めるが、ツールに同梱して配ることは認めていない(書いていない)ので、devview には入れない。
 * 利用者が `devview icons` で各社の公式の配布元から自分のマシンに取得し、publish・serve はその文書で使ったものだけを埋め込む。
 * Cloudflare は図に使える製品アイコンを配っておらず、ロゴの利用には書面の許可が要るので取得しない(自前のアイコンと札で描く)。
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
 * service(部品のサービスとゾーンの種類)→ 配布 zip の中のファイル。ファイル名の末尾で探す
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
  "gcp/project": ["gcp-legacy", "/project.svg"],
  "gcp/vpc": ["gcp-legacy", "/virtual_private_cloud.svg"],
}

/** 1つのアイコンの大きさの上限。部品の icon と同じく、1つの HTML に入れて図のアイコンとして十分な大きさまで */
const ICON_MAX = 100 * 1024

/** キャッシュの中のファイル。名前は対応表のキーから作り、zip の中のパスは使わない(zip のパスでキャッシュの外に書かないため) */
const cached = (key: string) => join(iconCache(), `${key}.svg`)

/**
 * 文書で使っている service(データの部品・ゾーンと、文書の中にその場で書いた構成図の分)。
 * 自分の icon(埋め込み済みの data URL)で描く部品の分は入れない(HTML に使わない画像を入れない)
 */
function usedServices(spec: Spec): Set<string> {
  const specs = [spec, ...parseDoc(spec.doc ?? "").flatMap((b) => (b.type === "arch" && b.inline ? [parseInlineArch(b.inline)] : [])).flatMap((r) => ("spec" in r ? [r.spec] : []))]
  return new Set(specs.flatMap((s) => [...s.components.map((c) => (c.icon?.startsWith("data:") ? undefined : c.service)), ...s.zones.map(zoneService)]).filter((k): k is string => !!k))
}

/** 文書で使っていて、キャッシュにある公式アイコンを data URL で。HTML には使ったものだけを入れる */
export function iconsFor(specs: Spec[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of new Set(specs.flatMap((s) => [...usedServices(s)]))) {
    if (!ICONS[key]) continue
    const f = cached(key)
    if (existsSync(f) && statSync(f).size <= ICON_MAX) out[key] = `data:image/svg+xml;base64,${readFileSync(f).toString("base64")}`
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

/** 規約のページから今の配布 zip のリンクを探す。見つからなければ既知の URL */
async function zipUrl(s: Source): Promise<string> {
  if (!s.find) return s.zip
  try {
    const page = await fetch(s.terms).then((r) => (r.ok ? r.text() : ""))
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
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return { url, buf: Buffer.from(await res.arrayBuffer()) }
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
 * devview icons: 各社の公式の配布元からアイコンを取得し、対応表にあるものだけをキャッシュに置く。1つでも取得できれば成功。
 * 同意が要る提供元は、利用者が同意したときだけ取得し、そうでなければ同意の仕方を案内して飛ばす
 */
export async function downloadIcons(accept: string[], log: (s: string) => void, warn: (s: string) => void): Promise<number> {
  const unknown = accept.filter((a) => !CONSENT_IDS.includes(a))
  if (unknown.length) {
    warn(`--accept に書けるのは ${CONSENT_IDS.join(" / ")} です(${unknown.join(" ")} は同意なしで取得するか、取得しません)`)
    return 1
  }
  log("クラウドの公式アイコンを、各社の配布元から取得します。使えるのは各社の規約の範囲です(devview には同梱していません)。")
  for (const s of (Object.values(SOURCES) as Source[]).filter((s, i, all) => all.findIndex((x) => x.terms === s.terms) === i)) log(`  ${s.provider}: ${s.summary}。${s.terms}${s.consent ? "(取得には同意が要ります)" : ""}`)
  log("  Cloudflare: 図に使える製品アイコンを配っていないので取得しません(自前のアイコンと札で描きます)")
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
  if (missing.length) warn(`  見つからなかったもの(自前のアイコンで描きます): ${missing.join(" ")}`)
  log(`${saved} 個を ${iconCache()} に置きました。publish・serve で、文書で使ったものだけを埋め込みます。`)
  return saved ? 0 : 1
}
