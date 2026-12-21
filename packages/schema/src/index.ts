import { ResponseUnion, unionType } from "./responseUnion.ts"
export * from "./responseUnion.ts"
export * from "./site.js"
import { layout, parseSite } from "./site.js"
import { z } from "zod"
import {
  SERIES_FORECAST,
  seriesPlain,
  hasSeriesUnit,
  SERIES_COLORS,
  takeBarColor,
  type BarColor,
  BARE_ID,
  hasKey,
  maskInlineCode,
  PLAIN_NUMBER,
  SERIES_UNIT,
  stripInlineCode,
} from "./basics.ts"
export * from "./basics.ts"
export type * from "./viewer.js"
export * from "./commands.ts"
import { checkDiagrams, ClassModel, diagramAttachables } from "./diagrams.ts"
export * from "./diagrams.ts"
import { issueText, PLACEHOLDER, repairData } from "./schemaIssues.js"
import { longCellMessage, longCells, proseFigureMessage, proseFigures } from "./proseFigures.ts"
import { conclusionIssues } from "./conclusion.ts"
import { parseFlowchart } from "./flowchart.js"
export * from "./flowchart.js"
import { parseProgress } from "./progress.js"
export * from "./progress.js"
import { parseCalendar } from "./calendar.js"
export * from "./calendar.js"
import { isLane, isLaneLang, laneAttachments, laneWarnings, parseLane, type LaneBlock } from "./lanes.js"
export * from "./lanes.js"
import { isFigureLang, parseFigure, type Figure, type FigureIssue } from "./figures.ts"
import { inlineMaths, renderMath } from "./math.ts"

export * from "./figures.ts"
export * from "./calc.ts"
export * from "./math.ts"

/**
 * 文書(.md)とデータ(.json)のスキーマ。ビューアと CLI の両方がこれを使う。
 * 文書とデータは依頼ごとに作ってレビュー後に捨てるもので、保守や版管理はしない。
 */

export const Change = z.enum(["new", "modified", "removed"])
export const Kind = z.enum([
  "client",
  "worker",
  "storage",
  "db",
  "cache",
  "queue",
  "durable-object",
  "postgres",
  "ai",
  "file",
  "cli",
  "browser",
  "agent",
  "external",
  "cdn",
  "gateway",
  "warehouse",
  "secret",
  "stream",
  "idp",
  "monitor",
])

/**
 * 以前の種類の名前(Cloudflare のサービス名だった)。どのクラウドでも同じ書き方にするため一般の名前に改めた。
 * 前の名前で書いたデータもそのまま通るよう、読むときに今の名前へ置き換える
 */
const KIND_ALIAS = new Map<unknown, z.infer<typeof Kind>>([
  ["r2", "storage"],
  ["d1", "db"],
  ["kv", "cache"],
])
const KindIn = z.preprocess((v) => KIND_ALIAS.get(v) ?? v, Kind)

/** コンポーネントの種類ごとの役割。スキルの早見表に出す(アイコンと色はビューアが種類から決める) */
export const KIND_ROLE: Record<z.infer<typeof Kind>, string> = {
  browser: "Web",
  client: "アプリ",
  worker: "サーバー・関数・コンテナ",
  cli: "CLI",
  agent: "AI エージェント",
  ai: "モデルの API",
  storage: "オブジェクトストレージ",
  cache: "キーバリュー・キャッシュ",
  db: "DB",
  postgres: "DB",
  "durable-object": "状態を持つ実行単位",
  queue: "キュー",
  file: "リポジトリ内のファイル",
  external: "外部サービス",
  cdn: "CDN・配信",
  gateway: "ロードバランサー・API ゲートウェイ",
  warehouse: "分析・データウェアハウス",
  secret: "秘密の値の保管",
  stream: "イベントストリーム(Kafka など)",
  idp: "認証・ID プロバイダ",
  monitor: "監視・ログ・ダッシュボード",
}

/** クラウド。コンポーネントの service とゾーンの provider で使う。図には名前の札で出す */
export const PROVIDERS = { gcp: "Google Cloud", aws: "AWS", azure: "Azure", cloudflare: "Cloudflare" } as const
export type Provider = keyof typeof PROVIDERS

/**
 * サービス(service に書く「クラウド/サービス」、クラウドに属さないものは名前だけ)。名前は図の技術の行に出し(tech を書かなければ)、クラウドのものにはクラウドの札を付ける。
 * kind は、そのサービスを使うコンポーネントに選ぶとよい種類(check の提案と早見表に使う)。どのクラウドも同じ書き方で、特定のクラウドに寄せない
 */
export const SERVICES: Record<string, { name: string; kind: z.infer<typeof Kind> }> = {
  "gcp/cloud-run": { name: "Cloud Run", kind: "worker" },
  "gcp/cloud-functions": { name: "Cloud Functions", kind: "worker" },
  "gcp/gke": { name: "GKE", kind: "worker" },
  "gcp/compute-engine": { name: "Compute Engine", kind: "worker" },
  "gcp/app-engine": { name: "App Engine", kind: "worker" },
  "gcp/cloud-storage": { name: "Cloud Storage", kind: "storage" },
  "gcp/cloud-sql": { name: "Cloud SQL", kind: "postgres" },
  "gcp/alloydb": { name: "AlloyDB", kind: "postgres" },
  "gcp/spanner": { name: "Spanner", kind: "db" },
  "gcp/firestore": { name: "Firestore", kind: "db" },
  "gcp/bigtable": { name: "Bigtable", kind: "cache" },
  "gcp/memorystore": { name: "Memorystore", kind: "cache" },
  "gcp/pubsub": { name: "Pub/Sub", kind: "queue" },
  "gcp/cloud-tasks": { name: "Cloud Tasks", kind: "queue" },
  "gcp/bigquery": { name: "BigQuery", kind: "warehouse" },
  "gcp/vertex-ai": { name: "Vertex AI", kind: "ai" },
  "gcp/cloud-cdn": { name: "Cloud CDN", kind: "cdn" },
  "gcp/load-balancing": { name: "Cloud Load Balancing", kind: "gateway" },
  "gcp/api-gateway": { name: "API Gateway", kind: "gateway" },
  "gcp/secret-manager": { name: "Secret Manager", kind: "secret" },
  "gcp/managed-kafka": { name: "Managed Service for Apache Kafka", kind: "stream" },
  "gcp/identity-platform": { name: "Identity Platform", kind: "idp" },
  "gcp/cloud-monitoring": { name: "Cloud Monitoring", kind: "monitor" },
  "gcp/cloud-logging": { name: "Cloud Logging", kind: "monitor" },
  "gcp/looker-studio": { name: "Looker Studio", kind: "monitor" },
  "aws/lambda": { name: "Lambda", kind: "worker" },
  "aws/ecs": { name: "ECS", kind: "worker" },
  "aws/fargate": { name: "Fargate", kind: "worker" },
  "aws/eks": { name: "EKS", kind: "worker" },
  "aws/ec2": { name: "EC2", kind: "worker" },
  "aws/step-functions": { name: "Step Functions", kind: "worker" },
  "aws/s3": { name: "S3", kind: "storage" },
  "aws/rds": { name: "RDS", kind: "postgres" },
  "aws/aurora": { name: "Aurora", kind: "postgres" },
  "aws/dynamodb": { name: "DynamoDB", kind: "db" },
  "aws/elasticache": { name: "ElastiCache", kind: "cache" },
  "aws/sqs": { name: "SQS", kind: "queue" },
  "aws/sns": { name: "SNS", kind: "queue" },
  "aws/eventbridge": { name: "EventBridge", kind: "queue" },
  "aws/kinesis": { name: "Kinesis", kind: "queue" },
  "aws/redshift": { name: "Redshift", kind: "warehouse" },
  "aws/athena": { name: "Athena", kind: "warehouse" },
  "aws/bedrock": { name: "Bedrock", kind: "ai" },
  "aws/cloudfront": { name: "CloudFront", kind: "cdn" },
  "aws/elb": { name: "Elastic Load Balancing", kind: "gateway" },
  "aws/api-gateway": { name: "API Gateway", kind: "gateway" },
  "aws/secrets-manager": { name: "Secrets Manager", kind: "secret" },
  "aws/msk": { name: "MSK", kind: "stream" },
  "aws/cognito": { name: "Cognito", kind: "idp" },
  "aws/cloudwatch": { name: "CloudWatch", kind: "monitor" },
  "aws/quicksight": { name: "QuickSight", kind: "monitor" },
  "azure/functions": { name: "Azure Functions", kind: "worker" },
  "azure/app-service": { name: "App Service", kind: "worker" },
  "azure/container-apps": { name: "Container Apps", kind: "worker" },
  "azure/aks": { name: "AKS", kind: "worker" },
  "azure/blob-storage": { name: "Blob Storage", kind: "storage" },
  "azure/sql-database": { name: "SQL Database", kind: "postgres" },
  "azure/cosmos-db": { name: "Cosmos DB", kind: "db" },
  "azure/cache-for-redis": { name: "Cache for Redis", kind: "cache" },
  "azure/service-bus": { name: "Service Bus", kind: "queue" },
  "azure/event-hubs": { name: "Event Hubs", kind: "queue" },
  "azure/synapse": { name: "Synapse Analytics", kind: "warehouse" },
  "azure/openai": { name: "Azure OpenAI", kind: "ai" },
  "azure/front-door": { name: "Front Door", kind: "cdn" },
  "azure/application-gateway": { name: "Application Gateway", kind: "gateway" },
  "azure/key-vault": { name: "Key Vault", kind: "secret" },
  "azure/entra-id": { name: "Entra ID", kind: "idp" },
  "azure/monitor": { name: "Azure Monitor", kind: "monitor" },
  "cloudflare/workers": { name: "Workers", kind: "worker" },
  "cloudflare/pages": { name: "Pages", kind: "worker" },
  "cloudflare/containers": { name: "Containers", kind: "worker" },
  "cloudflare/workflows": { name: "Workflows", kind: "worker" },
  "cloudflare/r2": { name: "R2", kind: "storage" },
  "cloudflare/d1": { name: "D1", kind: "db" },
  "cloudflare/kv": { name: "Workers KV", kind: "cache" },
  "cloudflare/durable-objects": { name: "Durable Objects", kind: "durable-object" },
  "cloudflare/queues": { name: "Queues", kind: "queue" },
  "cloudflare/hyperdrive": { name: "Hyperdrive", kind: "gateway" },
  "cloudflare/vectorize": { name: "Vectorize", kind: "db" },
  "cloudflare/workers-ai": { name: "Workers AI", kind: "ai" },
  "cloudflare/ai-gateway": { name: "AI Gateway", kind: "gateway" },
  "cloudflare/analytics-engine": { name: "Analytics Engine", kind: "warehouse" },
  "cloudflare/cdn": { name: "CDN", kind: "cdn" },
  "cloudflare/secrets-store": { name: "Secrets Store", kind: "secret" },
  // クラウドに属さないサービス・自前で動かすソフトウェア。「クラウド/」を付けずに名前だけで書き、クラウドの札は付けない
  kafka: { name: "Apache Kafka", kind: "stream" },
  redis: { name: "Redis", kind: "cache" },
  postgresql: { name: "PostgreSQL", kind: "postgres" },
  mysql: { name: "MySQL", kind: "db" },
  mongodb: { name: "MongoDB", kind: "db" },
  elasticsearch: { name: "Elasticsearch", kind: "db" },
  rabbitmq: { name: "RabbitMQ", kind: "queue" },
  nginx: { name: "NGINX", kind: "gateway" },
  datadog: { name: "Datadog", kind: "monitor" },
  grafana: { name: "Grafana", kind: "monitor" },
  prometheus: { name: "Prometheus", kind: "monitor" },
  sentry: { name: "Sentry", kind: "monitor" },
  auth0: { name: "Auth0", kind: "idp" },
  okta: { name: "Okta", kind: "idp" },
  stripe: { name: "Stripe", kind: "external" },
  github: { name: "GitHub", kind: "external" },
  slack: { name: "Slack", kind: "external" },
  vercel: { name: "Vercel", kind: "worker" },
  supabase: { name: "Supabase", kind: "postgres" },
  openai: { name: "OpenAI", kind: "ai" },
}
/**
 * ゾーンの種類(ゾーンの service に書く「クラウド/種類」)。公式アイコンがあれば、ゾーンの見出しに出す(devview icons で取得したとき)。
 * コンポーネントのサービスとは別に持つ。VPC やアカウントはコンポーネントではなく、コンポーネントを入れる境界なので
 */
export const ZONE_SERVICES: Record<string, string> = {
  "aws/account": "AWS アカウント",
  "aws/region": "リージョン",
  "aws/availability-zone": "アベイラビリティゾーン",
  "aws/vpc": "VPC",
  "aws/subnet-public": "パブリックサブネット",
  "aws/subnet-private": "プライベートサブネット",
  "gcp/project": "プロジェクト",
  "gcp/region": "リージョン",
  "gcp/zone": "ゾーン",
  "gcp/vpc": "VPC",
  "gcp/subnet": "サブネット",
  "azure/subscription": "サブスクリプション",
  "azure/region": "リージョン",
  "azure/resource-group": "リソースグループ",
  "azure/vnet": "仮想ネットワーク",
  "azure/subnet": "サブネット",
}
/** provider だけを書いたゾーンは、そのクラウドのアカウント(プロジェクト・サブスクリプション)とみなす。schema の provider の説明と同じ意味 */
const PROVIDER_ZONE: Partial<Record<Provider, string>> = { aws: "aws/account", gcp: "gcp/project", azure: "azure/subscription" }
/** ゾーンの種類。service を書いていなければ、provider からアカウントの種類を選ぶ */
export const zoneService = (z: { service?: string; provider?: Provider }): string | undefined => z.service ?? (z.provider && PROVIDER_ZONE[z.provider])

/** コンポーネントが入っているゾーンを、内側から外側へ順に(入れ子をたどる。ないゾーンや輪になった所で止める) */
export function zonesOf(spec: { zones: { id: string; in?: string }[] }, zone: string | undefined): string[] {
  const byId = new Map(spec.zones.map((z) => [z.id, z]))
  const out: string[] = []
  for (let cur = zone ? byId.get(zone) : undefined; cur && !out.includes(cur.id); cur = cur.in ? byId.get(cur.in) : undefined) out.push(cur.id)
  return out
}

/** service のクラウド(「クラウド/サービス」の前半)。知らないクラウドなら undefined */
export const serviceProvider = (service: string | undefined): Provider | undefined => {
  const p = service?.split("/")[0]
  return p && hasKey(PROVIDERS, p) ? p : undefined
}

const Id = z.string().min(1)
const Text = z.string()
/** 早見表(スキル)に出す説明。スキーマと早見表を一か所で保つ */
const doc = <T extends z.ZodType>(s: T, text: string) => s.meta({ doc: text })
/** 早見表に出さない、ビューアや CLI のための項目 */
const internal = <T extends z.ZodType>(s: T) => s.meta({ internal: true })
const CompId = doc(Id, "コンポーネント id")
/**
 * 段階に添付する図(view)の ID。1つなら文字列、複数なら配列で書ける。手順・コンポーネント・ガントのタスクなど、添付できる所はどれもこの1つを使う
 * (書き方と check を揃えるため。添付できる所は ATTACHABLE に並べる)
 */
export const Attach = doc(
  z.preprocess((v) => (typeof v === "string" ? [v] : v), z.array(Id)).optional(),
  "この段階に添付する図(`V-n`。複数なら配列)。小さな印が付き、押すと全画面でその図が出る",
)
/** 添付の書き方(文字列か配列)を、ID の並びにする */
export const attachIds = (x: { attach?: string | string[] } | undefined): string[] => (x?.attach === undefined ? [] : typeof x.attach === "string" ? [x.attach] : x.attach)

const Zone = doc(
  z.object({
    id: Id,
    name: Text,
    in: doc(Id.optional(), "外側のゾーンの id。入れ子にする(例: クラウド > リージョン > VPC)"),
    provider: doc(z.enum(Object.keys(PROVIDERS) as [Provider, ...Provider[]]).optional(), "そのクラウドのアカウントやプロジェクトなら、クラウドの名前の札を付ける"),
    service: doc(
      Text.optional(),
      `ゾーンの種類。「クラウド/種類」で書く(${Object.keys(ZONE_SERVICES)
        .map((k) => `\`${k}\``)
        .join("・")})。公式アイコンを取得していれば見出しに出す`,
    ),
  }),
  "配置の境界(利用者の端末 / クラウドのアカウントやプロジェクト / リージョン / VPC / 外部 SaaS など)。コンポーネントの `zone` で所属させる",
)

/** 量の良い向き。`lower` は小さいほど良い(費用・遅延・工数)、`higher` は大きいほど良い(処理量・成功率) */
export const Better = z.enum(["lower", "higher"])
export type Better = z.infer<typeof Better>

/** 量の文字の形: 前の記号(¥・$)・数・桁の単位(k・万)・後ろの単位(円・ms) */
const QTY = /^([^\d+\-.]*)([-+]?(?:\d[\d,_]*)?\.?\d+)\s*([kKMBG千万億])?\s*(.*)$/
/**
 * 「¥320k」「1,200万円」「120ms」のような量の文字を、比べるための数にする(読めなければ null)。
 * 書いたままの文字を出しつつ、増えたか減ったかだけを決めるのに使う。単位(円・ms など)は読み飛ばすので、比べる2つは同じ単位で書く
 */
const QTY_SCALE: Record<string, number> = { k: 1e3, K: 1e3, 千: 1e3, M: 1e6, 万: 1e4, B: 1e9, G: 1e9, 億: 1e8 }
export function quantity(v: string | number | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  const m = QTY.exec(v?.trim() ?? "")
  if (!m) return null
  const n = Number(m[2].replace(/[,_]/g, ""))
  return Number.isNaN(n) ? null : n * (m[3] ? QTY_SCALE[m[3]] : 1)
}

/**
 * 前後の量の単位が明らかに違うか(「120ms」と「1.2s」、「¥」と「$」)。数の前の記号どうし・後ろの単位どうしを、両方に書いてあるときだけ比べる。
 * 量は単位を読み飛ばして比べるので、違う単位だと良し悪しの向きを取り違える
 */
export function unitMismatch(a: string | number | undefined, b: string | number | undefined): boolean {
  const pa = typeof a === "string" ? QTY.exec(a.trim()) : null
  const pb = typeof b === "string" ? QTY.exec(b.trim()) : null
  if (!pa || !pb) return false
  const differ = (x: string, y: string) => !!x.trim() && !!y.trim() && x.trim() !== y.trim()
  return differ(pa[1], pb[1]) || differ(pa[4], pb[4])
}

/**
 * 変更前と変更後の量の、良くなったか悪くなったか(1 良くなった / -1 悪くなった / 0 同じか比べられない)。
 * 向きを書かなければ小さいほど良い(費用・遅延など、構成図で比べたい量の多くがそうなので)
 */
export function metricTrend(m: { before?: string | number; after?: string | number; better?: Better }): 1 | -1 | 0 {
  const a = quantity(m.before)
  const b = quantity(m.after)
  if (a === null || b === null || a === b) return 0
  return b < a === ((m.better ?? "lower") === "lower") ? 1 : -1
}

const Qty = z.union([Text, z.number()])
/**
 * コンポーネントの1つの量の変更前後(費用・遅延・処理量など)。費用に限らず、改善で何が変わるかをコンポーネントごとに見せる。
 * 1つのコンポーネントに1つだけ(箱に何行も数字を詰めると、図の線と箱が読めなくなる)
 */
const Metric = z.object({
  label: doc(Text.optional(), "量の名前(例: `月額`・`p95`)。箱で値の前に出す"),
  before: doc(Qty.optional(), "変更前(例: `¥320k`)。新しく足すコンポーネントなら書かない"),
  after: doc(Qty.optional(), "変更後(例: `¥120k`)。なくすコンポーネントなら書かない"),
  better: doc(Better.optional(), "`lower` 小さいほど良い(既定) / `higher` 大きいほど良い。良くなったら緑、悪くなったら赤で後の値を出す"),
})

export const Component = z.object({
  id: doc(Id, "英小文字"),
  name: Text,
  kind: KindIn,
  tech: Text.default(""),
  service: doc(
    Text.optional(),
    "使っているサービス。クラウドのサービスは「クラウド/サービス」で書き(例: `gcp/cloud-run`・`aws/s3`・`cloudflare/r2`)、図にクラウドの札を付ける。クラウドに属さないものは名前だけ(例: `kafka`・`datadog`)。tech がなければサービス名を出す",
  ),
  icon: doc(
    Text.optional(),
    "アイコンにする画像(SVG / PNG)のパス。データの JSON からの相対パス。クラウドの公式アイコンとアイコン集のロゴは `devview icons` で取得すれば service から出るので書かない。それ以外の画像を使うとき、またはそれらの代わりに使うときに書く",
  ),
  zone: Id.optional(),
  parent: doc(
    Id.optional(),
    "中に入っている親のコンポーネントの id(決済の中の API・DB など)。全体の構成図(`devview components`)と段階の図(`views[]`)では子を親の箱に畳み、子のつながりを親の線にまとめる(本数を札に出す)。`devview <親の id>` を置いた図では親の中身(子と、子とつながる外の相手)を描き、全体の図・段階の図の親の箱に「降りる」の印が付く。その場の構成図では畳まない",
  ),
  change: Change.optional(),
  status: doc(
    z.enum(["down", "degraded"]).optional(),
    "障害の振り返りで、そのコンポーネントの状態。`down` 障害(止まった・失敗した) / `degraded` 劣化(遅い・一部失敗)。構成図の箱に赤(障害)・黄(劣化)の縁と札を付け、正常なコンポーネントと見分けられるようにする。change とは別に付けられる",
  ),
  count: doc(
    z.number().int().min(2).optional(),
    "同じ形のコンポーネントがいくつもあるときの数(例: 5つの業務システムなら 5)。1つの箱で描き、名前の後ろに「×5」と出す(箱を N 個並べると図が読めなくなるため)",
  ),
  metric: doc(
    Metric.optional(),
    '費用など1つの量の変更前後(例: `{ "label": "月額", "before": "¥320k", "after": "¥120k" }`)。箱に「月額 ¥320k → ¥120k 改善」と小さく出し、良くなったか悪くなったかを後ろの語(改善・悪化)で示す。前後は同じ単位で書く',
  ),
  hub: doc(
    z.boolean().optional(),
    "false で、5つ以上のコンポーネントから線が入ってもハブ(入る線を引かず、出る側のコンポーネントに「→ 名前」、このコンポーネントに「← 入ってくるコンポーネント」の札を出す)にせず線で描く(図の主役のイベントのバスなど)。ハブにするかは devview が数で決めるので、true は効かない(何から使われているかが図から読めなくなるため)。手順図では線を全部引く",
  ),
  desc: Text.default(""),
  /** 削除(removed)したとき、役目を引き継ぐ要素のID */
  replacedBy: Id.optional(),
  attach: Attach,
})

const Connection = z.object({
  from: CompId,
  to: CompId,
  label: doc(Text.default(""), "短い動詞"),
  async: z.boolean().optional(),
  both: doc(z.boolean().optional(), "双方向"),
  change: Change.optional(),
})

export const Story = z.object({
  id: doc(Id, "US-n"),
  who: Text,
  want: Text,
  why: Text.default(""),
  acceptance: z.array(Text).default([]),
  refs: doc(z.array(Id).default([]), "実現する `F-n` / `E-n` / コンポーネント id"),
})

const Step = z.object({
  from: doc(Id, "participants のどれか"),
  to: doc(Id, "participants のどれか"),
  label: doc(Text, "何をするかを短く(例: 写真の URL をもらう)。図では「from → to: label」と1行で読む"),
  type: doc(z.enum(["call", "return", "async"]).optional(), "`call` 既定 / `return` / `async`"),
  must: doc(z.boolean().optional(), "見落とすと困る要点なら true。再生しなくても分かるよう、手順図のその手順のラベルを太字にして注意の色の地を敷く(say は指を置くと出る)"),
  say: doc(Text, "手順の説明(1〜2文)。何が起きて、なぜそうするかを語るように書く。再生のときに図と一緒に出す"),
  when: doc(
    Text.optional(),
    "分岐の枝の条件(例: 上限内なら)。続けて書いた when のある手順は、どれか1つだけが起きる1つの分岐になり、図では 5a・5b と同じ番号の枝で描かれる。枝は2つ以上、同じ from から。同じ when をもう一度書いた手順はその枝の続き(5a → 6a)。when のない手順に戻ると、終わっていない枝の合流",
  ),
  end: doc(z.boolean().optional(), "その枝の流れがこの手順で終わるなら true(when のある手順の、その枝の最後に付ける)。図のラベルに「終わり」の札が付く"),
  // 「5分たったら」をラベルや when の文に埋めると、何かを待つ・時刻で起動する手順なのか、ほかの手順と見分けられない
  timer: doc(
    Text.optional(),
    "時刻・時間の条件(例: `5分たったら`・`毎日 03:00`・`30秒ごと`)。その時間を待つ・その時刻に起動する手順に書く。図のラベルの番号の後ろに太字で出る(分岐の枝なら when と一緒に書ける)",
  ),
  // 分岐(when)は「どれか1つ」、並列は「全部が同時に」。書き方をそろえ、続けて書いた手順をまとまりにする
  parallel: doc(
    z.boolean().optional(),
    "同時に走る手順なら true(例: 3つのストアの削除を並列に始める)。続けて parallel を付けた手順(2つ以上、when なし)が1つの並列のまとまりになり、再生では同時に光り、図では 5-1・5-2 と同じ番号に「並列」の札で描かれる。まとまりの次の parallel のない手順が合流(全部が済むのを待つ)",
  ),
  /** 図では連続する同じストーリーの手順を帯でまとめる */
  story: doc(Id.optional(), "US-n"),
  change: Change.optional(),
  attach: Attach,
})

/**
 * 手順図の場面(再生の1こま)ごとの手順の番号(steps の位置)と、図に出す手順の番号(「⑤」「⑤a」「⑤-1」)。
 * 続けて書いた when のある手順(分岐のまとまり)は、どれか1つだけが起きる分岐なので、枝の頭(when ごとの最初の手順)を1つの場面にまとめ、同じ番号に a・b… を付けた枝にする。
 * 順に並べると、再生で両方が起きるように見え、いちばん大事な分かれ目が誤読されるため。
 * まとまりの中で同じ when をもう一度書いた手順はその枝の続きで、枝ごとに何番目の手順かで場面にする(⑤a・⑤b → ⑥a・⑥b、続きが1つの枝だけなら ⑥a だけ)。
 * 枝の文字は when の順に振るので、続きでも同じ枝は同じ文字になる。
 * 続けて書いた parallel の手順(並列のまとまり)は、全部が同時に走るので1つの場面にし、同じ番号に -1・-2… を付ける。
 * 枝の a・b と別の印にするのは、「どれか1つ」と「全部が同時に」を番号で取り違えないため。
 * tied は、その場面が前の場面と同じ分岐のまとまりか(続きの図に区切るとき、分岐のまとまりを2枚に分けない。枝の続きが別の図に飛ぶと、どの枝の続きか追えない)。
 * cont は手順ごとの、枝の続き(枝の頭でない when のある手順)か。条件の札は枝の頭にだけ付ける(続きの全部に同じ札が並ぶと、分岐でない手順まで分かれ目に読める)。
 * par は手順ごとの、並列のまとまりの手順か
 */
export function flowScenes(steps: { when?: string; parallel?: boolean }[]): { scenes: number[][]; nums: string[]; tied: boolean[]; cont: boolean[]; par: boolean[] } {
  const scenes: number[][] = []
  const tied: boolean[] = []
  const letter: string[] = steps.map(() => "")
  const cont: boolean[] = steps.map(() => false)
  for (const [a, b] of whenRuns(steps)) {
    const keys: string[] = []
    const depth = new Map<number, number>()
    const count = new Map<string, number>()
    for (let k = a; k < b; k++) {
      const w = steps[k].when ?? ""
      if (!count.has(w)) keys.push(w)
      depth.set(k, count.get(w) ?? 0)
      count.set(w, (count.get(w) ?? 0) + 1)
      cont[k] = depth.get(k)! > 0
    }
    const deepest = Math.max(...depth.values())
    for (let d = 0; d <= deepest; d++) {
      const sc = [...depth].filter(([, x]) => x === d).map(([k]) => k)
      sc.sort((x, y) => keys.indexOf(steps[x].when ?? "") - keys.indexOf(steps[y].when ?? "") || x - y)
      scenes.push(sc)
      tied.push(d > 0)
    }
    if (keys.length > 1) for (let k = a; k < b; k++) letter[k] = String.fromCharCode(97 + keys.indexOf(steps[k].when ?? ""))
  }
  const par: boolean[] = steps.map(() => false)
  for (const [a, b] of parallelRuns(steps)) {
    scenes.push(Array.from({ length: b - a }, (_, k) => a + k))
    tied.push(false)
    for (let k = a; k < b; k++) {
      letter[k] = `-${k - a + 1}`
      par[k] = true
    }
  }
  // 分岐・並列のまとまりは場面にしたので、残りの手順を1つずつの場面として順に差し込む
  const order: { at: number; sc: number[]; tie: boolean }[] = scenes.map((sc, n) => ({ at: Math.min(...sc), sc, tie: tied[n] }))
  steps.forEach((s, i) => !s.when && !par[i] && order.push({ at: i, sc: [i], tie: false }))
  order.sort((x, y) => x.at - y.at)
  const nums: string[] = steps.map(() => "")
  order.forEach(({ sc }, n) => sc.forEach((i) => (nums[i] = `${stepMark(n + 1)}${letter[i]}`)))
  return { scenes: order.map((o) => o.sc), nums, tied: order.map((o) => o.tie), cont, par }
}
/** parallel を付けた手順(when のないもの)が2つ以上続く範囲([始まり, 終わり) の組)。1つの範囲が1つの並列のまとまり */
export function parallelRuns(steps: { when?: string; parallel?: boolean }[]): [number, number][] {
  const out: [number, number][] = []
  steps.forEach((s, i) => {
    if (!s.parallel || s.when) return
    const last = out[out.length - 1]
    if (last && last[1] === i) last[1] = i + 1
    else out.push([i, i + 1])
  })
  return out.filter(([a, b]) => b - a > 1)
}
/** when のある手順が続く範囲([始まり, 終わり) の組)。1つの範囲が1つの分岐のまとまり */
export function whenRuns(steps: { when?: string }[]): [number, number][] {
  const out: [number, number][] = []
  steps.forEach((s, i) => {
    if (!s.when) return
    const last = out[out.length - 1]
    if (last && last[1] === i) last[1] = i + 1
    else out.push([i, i + 1])
  })
  return out
}
/** 手順の番号の丸数字(⑳ を超えたら (21)) */
export const stepMark = (n: number) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : `(${n})`)
/**
 * 画面に出す手順の番号(「①」→「1」・「⑤a」→「5a」・「(21)」→「21」)。データ・ラベルの文字・読み上げは丸数字のまま持ち、描くときだけ数字にする。
 * 丸数字はフォントの字形が小さく低く、同じ大きさの字の並びの中で番号だけ高さが違って見えるため(見分けは太字で付ける)
 */
export const stepNumber = (mark: string) => mark.replace(/^[\u2460-\u2473]/, (c) => String(c.codePointAt(0)! - 0x2460 + 1)).replace(/^\((\d+)\)/, "$1")

export const Flow = z.object({
  id: doc(Id, "F-n"),
  title: Text,
  participants: doc(z.array(Id).min(1), "手順図に出てくるコンポーネント id"),
  steps: z.array(Step).min(1),
})

const FieldIn = z.enum(["path", "query", "body", "header"])
// 説明欄には単独で読める部品だけを許可する。カードの再帰参照やコードの実行は本文に限る。
const FieldDetails = doc(
  Text.superRefine((source, ctx) => {
    const blocks = parseDoc(source)
    const error = (message: string) => ctx.addIssue({ code: "custom", message })
    if (!blocks.length) error("補足を記入するか details を省いてください")
    for (const b of blocks) {
      if (b.unclosed) error("補足のコードまたは部品の囲みを閉じてください")
      else if (b.type === "md") {
        if (docImages([b]).length || chipRefs(b).length) error("補足の画像や [[ID]] 参照は本文に移してください")
      } else if (b.type === "code" && !liveFence(b.lang)) {
        if (!b.text.trim()) error("補足のコードを記入してください")
      } else if (b.type === "tree" || b.type === "stats") {
        if (!b.items.length) error(`${b.type} の中に表示する項目を書いてください`)
        if (b.type === "stats" && b.items.some((x) => !x.value || !x.label || x.badTone)) error("指標には値と説明を書き、色は good・bad・warn から選んでください")
      } else error("補足には Markdown、コード例、tree、stats を使い、その他の部品は本文に置いてください")
    }
  }).optional(),
  "説明欄に添える Markdown。コード例・ファイルツリー・指標のカードも置ける",
)

/**
 * API の入出力の項目。オブジェクトや配列の要素の中身は fields に入れ子で書く
 * (名前に [] や「a / b」を付けて1行にまとめない)。配列であることは type(例: Story[])で示す。
 */
export const Field = z.object({
  name: Text,
  in: doc(FieldIn.optional(), "`path` / `query` / `header` / `body` 既定"),
  type: Text,
  required: doc(z.boolean(), "項目の省略可否。必ず含めるなら true (Required)、省略できるなら false (Optional)。null の許可とは別に指定する"),
  null: doc(z.boolean().optional(), "null を返す・受けるなら true"),
  desc: Text.default(""),
  details: FieldDetails,
  change: Change.optional(),
  // 列(Column)の before・renamedFrom と同じ書き方にする。型の変更や改名を、説明文や「削除」と「新規」の2行に分けずに書けるように
  before: doc(
    z.object({ type: Text, required: z.boolean(), in: FieldIn, null: z.boolean() }).partial().optional(),
    '変更(modified)の項目の、変更前の値。変わった属性だけを書く(例: `{ type: "string" }`)。API の表で、前の値を取り消し線で今の値と並べる。名前を変えたときは renamedFrom に書く',
  ),
  renamedFrom: doc(
    Text.optional(),
    "名前を変えた項目の、変更前の名前(例: `source` を `payment_method` にしたなら、name は `payment_method`、renamedFrom は `source`)。change は `modified` にする。削除と新規の2行に分けず、1行で「source → payment_method」と出す",
  ),
  get fields() {
    return z.array(Field).optional().meta({ doc: "中身を入れ子で" })
  },
})

const MethodName = z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "ANY", "query", "mutation", "subscription", "rpc", "event"])
// 「すべてのメソッド」は ANY。ルーターの書き方(`*`・`all`)で書いても同じに読む
const Method = z.preprocess((v) => (v === "*" || v === "all" || v === "ALL" ? "ANY" : v), MethodName)

export const Endpoint = z.object({
  id: doc(Id, "E-n"),
  // REST の動詞だけだと、tRPC・GraphQL・gRPC のような手続き名の API を「POST /api/trpc/x」と無理に書くことになるので、手続き型の種類も受ける
  method: doc(
    Method,
    "REST は `GET` / `POST` / `PUT` / `PATCH` / `DELETE`。すべてのメソッドを受けるなら `ANY`(`*` も可)。手続き名で呼ぶ API(tRPC・GraphQL・gRPC など)は `query`(読む)/ `mutation`(変える)/ `subscription`(購読)/ `rpc`(そのほか)。サービスが発行し、ほかのサービスが受けるイベント(Kafka・SNS・Pub/Sub など)は `event`(path にトピック、component に発行するサービス、consumers に受けるサービス、fields にペイロード)",
  ),
  path: doc(Text, "REST はパス(例: `/photos/:id`)。手続き型(query など)は手続き名(例: `expense.create`)。`event` はトピック(例: `order.created`)"),
  component: doc(Id, "API を持つコンポーネント。`event` は発行するコンポーネント"),
  // イベントは「受ける」側がいて初めて読める(subscription で書くと、発行する側が購読しているように読める)
  consumers: doc(z.array(CompId).default([]), "`event` だけ: 受けるコンポーネント id の並び"),
  key: doc(Text.optional(), "`event` だけ: 順序や振り分けのキー(Kafka のキーなど。例: `order_id`)"),
  payloadExample: doc(z.json().optional(), "`event` だけ: 発行するペイロードの JSON 例。必須項目を含める"),
  fields: doc(z.array(Field).default([]), "`event` だけ: ペイロードの項目。書き方は request と同じ"),
  summary: Text.default(""),
  auth: Text.default(""),
  /** 特定の CDN やクラウドに寄せないよう自由記述にする。空なら未記入 */
  cache: doc(Text.default(""), "どこで・どれだけ・何で破棄するか。しないなら「しない」"),
  /** 処理がたどるコンポーネントの順。API のコピーに含める */
  calls: doc(
    z.array(Connection.extend({ from: doc(CompId.optional(), "省くとこの API のコンポーネント") })).default([]),
    "API をコピーしたときに含める経路(任意)。読み手に必要な流れは、API 一覧の前で文か手順図にする",
  ),
  change: Change.optional(),
  // 版を上げた API(POST /v1/charges → POST /v2/payments など)を、削除と新規の2枚に分けずに1枚で読めるように
  before: doc(
    z.object({ method: Method, path: Text }).partial().optional(),
    '変更(modified)の API の、変更前のメソッドとパス。変わった方だけを書く(例: `{ path: "/v1/charges" }`)。カードの見出しに、前の方を取り消し線で「POST /v1/charges → POST /v2/payments」と出す',
  ),
  replacedBy: Id.optional(),
  request: z.array(Field).default([]),
  requestNoBody: doc(z.literal(true).optional(), "リクエスト本文がないときだけ true。本文があれば requestExample を書く"),
  requestExample: doc(z.json().optional(), "リクエスト本文の JSON 例。実データや認証情報は入れない"),
  // event には返すものがないので省ける。それ以外で省いたものは check が知らせる
  response: doc(
    z
      .object({
        status: Text,
        union: doc(ResponseUnion.optional(), "判別キーで形が変わる本文。分岐ごとに項目と例を指定"),
        noBody: z.literal(true).optional(),
        example: z.json().optional(),
        fields: z.array(Field).default([]),
      })
      .optional(),
    "返すもの。`event` 以外は status と example（分岐があれば union）を書く。本文なしなら example の代わりに noBody: true",
  ),
  // HTTP の数字を持たない API(tRPC のエラーコードなど)もあるので、status と code はどちらか一方でよい(両方ないものは check が知らせる)
  errors: doc(
    z
      .array(
        z.object({
          status: doc(Text.optional(), "HTTP の状態(例: `404`)"),
          example: z.json().optional(),
          code: doc(Text.optional(), "エラーの名前(例: `UNAUTHORIZED`)"),
          desc: Text.default(""),
          change: Change.optional(),
          // 429 の Retry-After のように、エラーのときだけ返すヘッダがある。説明の文に埋めると、型も必須かも表に出ない
          headers: doc(z.array(Field).default([]), "そのエラーのときに返すヘッダ(例: 429 の `Retry-After`)。書き方は項目と同じ"),
        }),
      )
      .default([]),
    "`status` と `code` のどちらかは書く。HTTP の数字がない API は `code` だけ",
  ),
})

/** データの列。書き方は Field と同じ */
export const Column = z.object({
  name: Text,
  type: Text,
  key: doc(
    Text.default(""),
    "`PK`(主キー) / `UQ`(一意) / `IDX`(1列だけの索引。複合索引はテーブルの indexes に) / `PART`(パーティションのキー) / `CLUSTER`(クラスタのキー)を空白で区切って(例: `PK`、`UQ IDX`、`PART`)。複合主キーは、組になる列それぞれに `PK` を付ける(札に「複合」と出る)。外部キーは `ref` に書く",
  ),
  ref: doc(Text.optional(), "外部キーの参照先。`テーブル名.列名` か `テーブル名`(主キーを指す)。ER図に線を引き、`UQ`(またはその列だけの一意の索引)なら1対1、なければ1対多で描く"),
  null: doc(z.boolean().optional(), "NULL を許すなら true。外部キーなら「相手がいなくてもよい」(0か1)として描く"),
  desc: Text.default(""),
  details: FieldDetails,
  // 状態の列(status など)の値を説明文に埋めると、状態遷移図の状態と食い違っても誰も気づけない。値を並べて書かせ、check が図と照らす
  values: doc(
    z.array(Text).optional(),
    '取りうる値(例: `["pending", "paid", "cancelled"]`)。テーブルのカードの列に並べて出す。状態遷移図に `column: テーブル名.列名` と書くと、check が図の状態と照らし、カードとER図の列から図へ札で移れる',
  ),
  change: Change.optional(),
  before: doc(
    z.object({ name: Text, type: Text, key: Text, ref: Text, null: z.boolean() }).partial().optional(),
    '変更(modified)の列の、変更前の値。変わった属性だけを書く(例: `{ type: "INTEGER" }`)。ER図で、変わった所を強調する。列の名前を変えたときは renamedFrom に書く',
  ),
  renamedFrom: doc(
    Text.optional(),
    "名前を変えた列の、変更前の列名(例: `is_admin` を `role` にしたなら、name は `role`、renamedFrom は `is_admin`)。change は `modified` にする。ER図の変更前の側に前の名前で出す。型などほかの属性の変更は before に書く",
  ),
  get fields() {
    return z.array(Column).optional().meta({ doc: "中身を入れ子で" })
  },
})

/**
 * テーブルの索引。列ごとの IDX の札では、複合索引が単独の索引の並びに見えるので、1つの索引を1つの定義に書く。
 * 列の順と降順(DESC)は索引の使われ方を決めるので、書いた順に並べる
 */
const IndexDef = z.object({
  name: doc(Text.optional(), "索引の名前"),
  columns: doc(z.array(Text).min(1), "列名を索引の順に。降順は `created_at DESC`"),
  unique: doc(z.boolean().optional(), "一意の索引なら true"),
  desc: Text.default(""),
  change: Change.optional(),
  before: doc(
    z
      .object({ columns: z.array(Text).min(1), unique: z.boolean() })
      .partial()
      .optional(),
    "変更(modified)の索引の、変更前の値。変わった属性だけを書く",
  ),
})

export const Table = z.object({
  store: CompId,
  name: Text,
  file: Text.optional(),
  change: Change.optional(),
  replacedBy: Id.optional(),
  desc: doc(Text.optional(), "テーブルの説明(何が1行か・何に使うか)。カードとER図の箱の見出しの下に出す"),
  retention: doc(Text.optional(), "保持期限(例: `400日`、`無期限`、`パーティションごとに90日`)。カードとER図の箱に出す"),
  accessedBy: doc(z.array(Id).default([]), "コンポーネント id"),
  columns: z.array(Column).default([]),
  indexes: doc(z.array(IndexDef).default([]), "索引(複合索引も1つで)。カードと ER図の箱に1つの索引として出す。複合索引の列に key の IDX を付けない(単独の索引があるように見える)"),
})

export const Bucket = z.object({
  store: CompId,
  name: Text,
  key: doc(Text.default(""), "例: `{user_id}/{uuid}`"),
  change: Change.optional(),
  replacedBy: Id.optional(),
  rules: z.array(Text).default([]),
})

/**
 * 名前を付けて定義する、見せる図。段階(手順・コンポーネントなど)に attach で添付し、押すと全画面で出る。
 * 中身は ID の並び(ids。```devview と同じく、ID の種類で描く部品が決まる)か、その段階のスナップショット(tables・構成)のどちらか。
 * スナップショットは、その時点のテーブル定義や構成を直接書く(データの tables・components とは別に描く)。
 * デプロイの段階ごとに ER図が変わっていく、のような移り変わりを、段階ごとの view に change 付きのテーブルで書く
 */
/**
 * 図のテーブルの列。base を書いた図では差だけを書くので、型・キー・説明は省ける(元の図の同じ列から引き継ぐ)。
 * base のない図で型を省くと check が知らせる
 */
const ViewColumn = Column.extend({ type: Text.optional(), key: Text.optional(), desc: Text.optional() })
const ViewTable = Table.extend({ store: CompId.optional(), columns: z.array(ViewColumn).default([]) }).meta({
  like: "data.tables[]",
  doc: "`data.tables[]` と同じ書き方。`base` を書いた図では差だけを書き、元の図にあるテーブル・列の `store`・`type` は省ける",
})
export type ViewTable = z.infer<typeof ViewTable>

export const View = z.object({
  id: doc(Id, "V-n"),
  title: doc(Text, "印とモーダルに出す題(例: 段階1 列を足す)"),
  ids: doc(z.array(Id).optional(), "見せる要素の ID(文書の devview の囲みに並べるものと同じ)"),
  base: doc(
    Id.optional(),
    '元にする前の図(`V-n`)。元の図の段階を終えた後のテーブル(削除した列・テーブルを除き、change を外したもの)に、この図の tables を差として重ねる。差には足す列(元にない名前)・変える列(同じ名前か renamedFrom。書いた属性だけ差し替え、before は元との違いから作る)・消す列(`change: "removed"`)だけを書く。列の説明(desc)はその段階のものなので引き継がない',
  ),
  tables: doc(z.array(ViewTable).optional(), "その段階のテーブル定義のスナップショット(base を書いたら差だけ)。ER図で描く(change・before で変わった所を強調)"),
  zones: doc(z.array(Zone).optional(), "その段階の構成のスナップショット(インラインの構成図と同じ書き方)"),
  components: z.array(Component).optional(),
  connections: z.array(Connection).optional(),
})
export type View = z.infer<typeof View>

export const Decision = z.object({
  id: doc(Id, "D-n"),
  title: Text,
  why: Text.default(""),
  alt: doc(Text.default(""), "採らなかった案"),
  targets: doc(z.array(Id).default([]), "任意の ID か「テーブル名.列名」"),
})

/** 未決事項の案。決めてほしい人が案を比べられるよう、長所と短所を1文ずつ */
const QuestionOption = z.object({
  title: Text,
  pros: doc(Text.optional(), "長所(1文)"),
  cons: doc(Text.optional(), "短所(1文)"),
  values: doc(
    z.record(Text, z.number()).optional(),
    '比べる数(例: `{ "月額": 320000, "工数": 5 }`)。名前は未決事項の metrics に書いたもの。数のまま書く(桁区切りと単位は表が付ける)',
  ),
})
/** 案を比べる数の項目。表では案ごとに行を、項目ごとに列を作る */
const QuestionMetric = z.object({
  name: doc(Text, "項目の名前(案の values の名前)"),
  unit: doc(Text.optional(), "単位(例: `円`・`人日`・`ms`)。表の項目名の下に出す"),
  better: doc(Better.optional(), "`lower` 小さいほど良い(既定) / `higher` 大きいほど良い。表で列ごとにいちばん良い値を太字にする(`higher` の列だけ見出しに「多いほど良い」と出す)"),
})
export const Question = z.object({
  id: doc(Id, "Q-n"),
  survey: doc(z.boolean().optional(), "希望や事実を尋ね、推奨を示さない質問"),
  when: doc(z.object({ question: Id, option: z.number().int().positive() }).optional(), "先に置いた問いの案を選んだときだけ表示。question は Q-n、option は1から数える"),
  target: doc(Id.optional(), "関係する要素の ID か「テーブル名.列名」(事業の判断など、合う要素がなければ書かない)"),
  text: Text,
  options: doc(z.array(QuestionOption), "比べてほしい案と、それぞれの長所・短所").default([]),
  metrics: doc(
    z.array(QuestionMetric).default([]),
    "案を数で比べる項目(月額・工数・遅延など)。案の values と合わせて書くと、行が案・列が項目の表を出す(どの案にも値のない項目は出ない)",
  ),
  recommend: doc(z.number().int().min(1).optional(), "推す案の番号(options の1から)。案の下に「案n を推す。」と出す(推す案を示すのはこの1文だけ)"),
  reason: doc(Text.optional(), "推す理由(1〜2文)。recommend と一緒に書く。「案n を推す。」に続けて出す"),
  owner: doc(Text.optional(), "決める人か役割(依頼・材料から読み取れる人。依頼者なら `依頼者`、仕様の未定ならその作者。例: `PM`・`山田`。手掛かりがなければ `未定`)"),
  due: doc(Text.optional(), "いつまでに決めてほしいか(依頼・材料の言葉のまま。例: `2026-12-20`・`木曜の定例`。なければ `未定`)"),
})

/**
 * 影響(波及・副作用)。ある操作やデータの変更が、別のデータ・処理・費用に波及すること
 * (例: 列を更新すると AI で作った内容が消え、次のアクセスで作り直される)。細部を読まないと見落とすので、概要の先頭と対象の要素に出す。
 * 元に戻せないもの・一部しか戻せないものは、ビューアが強い色で出す。cost は札で知らせるが、戻せるなら強い色にはしない(危険度は戻せるかで決まる)
 */
export const Impact = z.object({
  id: doc(Id, "I-n"),
  when: doc(Text, "きっかけ"),
  then: doc(Text, "起きること"),
  why: Text.default(""),
  scope: doc(Text.default(""), "範囲: どのデータの何件に効くか"),
  // 以前の true / false もそのまま読む(true は yes、false は no)
  reversible: doc(
    z
      .union([z.enum(["yes", "partial", "no"]), z.boolean()])
      .transform((v) => (v === true ? "yes" : v === false ? "no" : v))
      .optional(),
    "元に戻せるか: `yes` / `partial`(一部だけ) / `no`。わからなければ書かない",
  ),
  reversibleWhy: doc(Text.default(""), "戻せる・戻せない理由や、戻すときの手順(1文)"),
  cost: doc(Text.default(""), "費用・負荷の増減(例: `月額 +12万円`・`月額 -38万円(試算)`)。増減が分かるように書く"),
  targets: doc(z.array(Id).default([]), "任意の ID か「テーブル名.列名」。きっかけ側と受ける側の両方"),
})

/**
 * 実装レビュー。承認した設計で実装したあと、エージェントが要素ごとに設計どおりかを書き足す。
 * 照合はコードの解析ではなくエージェント(LLM)の読みで行う。特定の言語やクラウドに寄せないため。
 */
export const ReviewStatus = z.enum(["ok", "diff", "missing"])
/** コードの場所。diff は差分の一部(unified 形式の行: 先頭が + - 空白、@@ の見出しも可)で、ビューアがそのまま色付きで出す */
export const CodeRef = z.object({
  path: doc(Text, "リポジトリのルートからの相対パス"),
  line: z.number().int().positive().optional(),
  diff: doc(Text.optional(), "unified 形式の、判断に要る部分"),
})
export const ReviewItem = z.object({
  target: doc(Id, "要素の ID"),
  status: ReviewStatus,
  note: doc(Text.default(""), "ok なら確かめた根拠(測った値など)、diff なら設計とどう違うか、missing なら何が残っているか"),
  code: z.array(CodeRef).default([]),
})
/** 人が重点的に見るべき観点。impact は、設計の impacts に書いていない影響(波及・副作用)がコードにあったもの */
export const FocusAspect = z.enum(["ux", "design", "extensibility", "performance", "security", "data", "reliability", "cleanup", "impact"])
/**
 * 差分全体から、人が重点的に見る所(レビューの注目点)だけを抜き出したもの。
 * コメントや整形のような判断の要らない変更は入れず、体験・設計・拡張性・性能などに効く所だけを選ぶ。
 */
export const Focus = z.object({
  id: doc(Id, "R-n"),
  title: Text,
  aspect: FocusAspect,
  why: doc(Text.default(""), "なぜ見るべきか、何に効くか"),
  ask: doc(Text.optional(), "人に決めてほしいこと。書くとカードの ID がオレンジになり、題のすぐ下に出る。title・why と同じことを書かない"),
  targets: doc(z.array(Id).default([]), "関係する設計の要素の ID か「テーブル名.列名」"),
  code: doc(z.array(CodeRef).default([]), "照らし合わせる箇所を読む順に"),
})
const Review = doc(
  z.object({
    updated: Text.default(""),
    source: doc(Text.optional(), "ブランチ・コミット・PR"),
    summary: doc(Text.optional(), "実装の全体像を1〜2文"),
    focus: doc(z.array(Focus).default([]), "既存の指摘への参照用。新しい指摘は本文に箇条書き"),
    omitted: doc(Text.optional(), "判断の要らない変更の要約"),
    items: doc(z.array(ReviewItem).default([]), "設計との照合"),
  }),
  "実装後に足す",
)

export const Spec = z.object({
  specVersion: internal(z.string().optional()),
  feature: doc(
    z.object({
      id: Id,
      title: Text,
      summary: Text.default(""),
      updated: doc(Text.default(""), "YYYY-MM-DD"),
      source: internal(Text.optional()),
      ticket: doc(z.object({ id: Text, url: Text.optional() }).optional(), "イシュー(url は材料にあるときだけ。仮の URL を作らない)"),
    }),
    "文書の題 title と、イシューIDか英小文字のスラッグの id",
  ),
  zones: z.array(Zone).default([]),
  components: z.array(Component).default([]),
  connections: z.array(Connection).default([]),
  stories: z.array(Story).default([]),
  flows: z.array(Flow).default([]),
  endpoints: z.array(Endpoint).default([]),
  data: z.object({ tables: z.array(Table).default([]), buckets: z.array(Bucket).default([]) }).default({ tables: [], buckets: [] }),
  decisions: doc(z.array(Decision), "既存の決定への参照用。新規の結論と理由は本文へ").default([]),
  impacts: doc(z.array(Impact), "既存の図や表からの参照用。影響範囲と復旧可否は本文へ").default([]),
  questions: z.array(Question).default([]),
  assumptions: doc(
    z.array(Text),
    "新規の前提は本文に箇条書き。既存の前提は文書に `` ```devview assumptions `` を置けばその所に、置かなければ文書の終わりに「前提」として必ず出るので、本文に書き写さない",
  ).default([]),
  review: Review.optional(),
  // 箱と線の図(diagrams.ts)。どれも1つの図が1つの要素で、文書に ```devview <id> で置く
  models: doc(z.array(ClassModel), "クラス図・ドメインモデル").default([]),
  views: doc(z.array(View), "段階に添付する図。手順(steps)・コンポーネント(components)の attach で添付し、本文では [[V-n]] でも押せる").default([]),
  // 文書(Markdown)。エージェントは JSON の中ではなく、同じ名前の .md(<id>.md)に書き、CLI が読み込んでここに入れる。
  // 長い Markdown を JSON の文字列に入れると、改行や引用符の書き方で崩れやすいため
  layout: internal(layout.optional()),
  doc: internal(Text.optional()),
  // 最初のページ(doc)のほかのページ。<id>.<page>.md に書き、CLI が読み込んでここに入れる(id は <page>、title は「# 題」、なければ <page>)
  pages: internal(z.array(z.object({ id: Id, title: Text, doc: Text })).optional()),
})

export type Spec = z.infer<typeof Spec>
export type Component = z.infer<typeof Component>
type Connection = z.infer<typeof Connection>
export type Story = z.infer<typeof Story>
export type Flow = z.infer<typeof Flow>
type Step = z.infer<typeof Step>
export type Endpoint = z.infer<typeof Endpoint>
export type Field = z.infer<typeof Field>
export type Column = z.infer<typeof Column>
export type IndexDef = z.infer<typeof IndexDef>

/** 索引の列の書き方「created_at DESC」を、列名と降順に分ける */
export function indexColumn(text: string): { name: string; desc: boolean } {
  const m = /^(.*?)\s+(ASC|DESC)$/i.exec(text.trim())
  return m ? { name: m[1], desc: m[2].toUpperCase() === "DESC" } : { name: text.trim(), desc: false }
}

/** 図(view)の書き方の誤り(viewTables が集める)。path は check の path */
export type ViewIssue = { path: string; message: string }

/**
 * 図(view)のテーブル。base のない図は書いたまま(省いた型・キー・説明は空)、base を書いた図は元の図の段階を終えた後の状態に、
 * この図の tables を差として重ねたもの。差の列は名前(名前を変えた列は renamedFrom)で元の列に当て、書いた属性だけを差し替える。
 * 当たらない列・テーブルは新規として足す。変更の列の before は、書かなければ元の列との違いから作る。
 * issues を渡すと、書き方の誤り(元の図がない・元にない列を変える・型がないなど)を入れる
 */
export function viewTables(spec: Spec, view: View, issues?: ViewIssue[]): Table[] {
  const p = `views.${spec.views.indexOf(view)}`
  const err = (path: string, message: string) => issues?.push({ path, message })
  // at が空なら知らせない(元の図のさらに元をたどる途中。その図の誤りはその図の確かめで知らせる)
  const plain = (ts: ViewTable[], at: string): Table[] =>
    ts.map((t, j) => {
      if (at && !t.store) err(`${at}.${j}.store`, `テーブル "${t.name}" にストア(store)がありません`)
      return {
        ...t,
        store: t.store ?? "",
        columns: t.columns.map((c, k) => {
          if (at && !c.type) err(`${at}.${j}.columns.${k}.type`, `${t.name}.${c.name} に型(type)がありません`)
          return { ...c, type: c.type ?? "", key: c.key ?? "", desc: c.desc ?? "" }
        }),
      }
    })
  if (!view.base) return plain(view.tables ?? [], `${p}.tables`)
  const b = spec.views.find((x) => x.id === view.base)
  if (!b) err(`${p}.base`, `元にする図 "${view.base}" が views にありません`)
  else if (b.ids) err(`${p}.base`, `元にする図 "${b.id}" は ID の並びの図です。base にはテーブル(tables)を書いた図を書いてください`)
  // 元の図をたどる。ない・輪になる・ID の並びの図に当たったら、そこから先は元なしとして扱う
  const chain = new Set<string>()
  const resolve = (v: View, at: string): Table[] => {
    chain.add(v.id)
    const from = v.base ? spec.views.find((x) => x.id === v.base) : undefined
    if (!from || from.ids) return plain(v.tables ?? [], at)
    if (chain.has(from.id)) {
      err(`${p}.base`, `${view.id} の base が輪になっています(${[...chain, from.id].join(" → ")})`)
      return plain(v.tables ?? [], at)
    }
    return overlay(settle(resolve(from, "")), v, from.id, at)
  }
  return resolve(view, `${p}.tables`)

  /** 段階を終えた後の状態: 削除した列・テーブル・索引を除き、変更の印と段階ごとの列の説明を外す */
  function settle(ts: Table[]): Table[] {
    return ts
      .filter((t) => t.change !== "removed")
      .map(({ change: _c, replacedBy: _r, ...t }) => ({
        ...t,
        columns: t.columns.filter((c) => c.change !== "removed").map(({ change: _a, before: _b, renamedFrom: _n, details: _d, ...c }) => ({ ...c, desc: "" })),
        indexes: t.indexes.filter((x) => x.change !== "removed").map(({ change: _a, before: _b, ...x }) => x),
      }))
  }

  /** 差を重ねる。at は差の書いてある所(check の path)。空なら知らせない */
  function overlay(base: Table[], v: View, baseId: string, at: string): Table[] {
    const out = base.map((t) => ({ ...t, columns: [...t.columns], indexes: [...t.indexes] }))
    const report = (path: string, message: string) => at && err(path, message)
    ;(v.tables ?? []).forEach((d, j) => {
      const here = `${at}.${j}`
      const ti = out.findIndex((t) => t.name === d.name)
      if (ti < 0) {
        if (d.change === "removed" || d.change === "modified") report(`${here}.name`, `テーブル "${d.name}" が元の図 ${baseId} にありません`)
        if (!d.store) report(`${here}.store`, `テーブル "${d.name}" は元の図 ${baseId} にない新しいテーブルです。ストア(store)を書いてください`)
        d.columns.forEach((c, k) => !c.type && report(`${here}.columns.${k}.type`, `${d.name}.${c.name} に型(type)がありません`))
        const [t] = plain([d], "")
        out.push({ ...t, change: t.change ?? "new" })
        return
      }
      const t = out[ti]
      if (d.change === "new") report(`${here}.change`, `テーブル "${d.name}" は元の図 ${baseId} にもあります。テーブルには change を書かず、変わる列にだけ書いてください`)
      const next: Table = {
        ...t,
        store: d.store ?? t.store,
        file: d.file ?? t.file,
        change: d.change,
        replacedBy: d.replacedBy,
        desc: d.desc ?? t.desc,
        retention: d.retention ?? t.retention,
        accessedBy: d.accessedBy.length ? d.accessedBy : t.accessedBy,
      }
      d.columns.forEach((dc, k) => {
        const cp = `${here}.columns.${k}`
        const from = dc.renamedFrom ?? dc.name
        const i = next.columns.findIndex((c) => c.name === from)
        if (i < 0) {
          if (dc.change === "modified" || dc.change === "removed" || dc.renamedFrom) report(`${cp}.name`, `${d.name}.${from} が元の図 ${baseId} にありません`)
          else if (!dc.type) report(`${cp}.type`, `${d.name}.${dc.name} は元の図 ${baseId} にない列です。型(type)を書いてください`)
          next.columns.push({ ...dc, type: dc.type ?? "", key: dc.key ?? "", desc: dc.desc ?? "", change: dc.change ?? "new" })
          return
        }
        const was = next.columns[i]
        if (dc.change === "new") report(`${cp}.change`, `${d.name}.${dc.name} は元の図 ${baseId} にもあります。変えるなら modified、消すなら removed にしてください`)
        if (dc.change === "removed") {
          next.columns[i] = { ...was, change: "removed", desc: dc.desc ?? "", details: dc.details }
          return
        }
        // ref に空の文字を書けば、外部キーを外す
        const now = { type: dc.type ?? was.type, key: dc.key ?? was.key, ref: dc.ref !== undefined ? dc.ref || undefined : was.ref, null: dc.null ?? was.null }
        // 元との違い(変わった属性の、変更前の値)
        const before: NonNullable<Column["before"]> = {}
        if (now.type !== was.type) before.type = was.type
        if (now.key !== was.key) before.key = was.key
        if ((now.ref ?? "") !== (was.ref ?? "")) before.ref = was.ref ?? ""
        if (!!now.null !== !!was.null) before.null = !!was.null
        const renamed = from !== dc.name
        const change = dc.change ?? (renamed || Object.keys(before).length ? "modified" : undefined)
        next.columns[i] = {
          ...was,
          ...now,
          name: dc.name,
          desc: dc.desc ?? "",
          details: dc.details,
          change,
          before: dc.before ?? (change === "modified" && Object.keys(before).length ? before : undefined),
          renamedFrom: renamed ? from : undefined,
          fields: dc.fields ?? was.fields,
        }
      })
      // 索引は名前(なければ列の並び)で当てる
      const idxKey = (x: { name?: string; columns: string[] }) => x.name ?? x.columns.join(",")
      for (const x of d.indexes) {
        const i = next.indexes.findIndex((y) => idxKey(y) === idxKey(x))
        if (i < 0) next.indexes.push({ ...x, change: x.change ?? "new" })
        else next.indexes[i] = { ...next.indexes[i], ...x }
      }
      out[ti] = next
    })
    return out
  }
}

/** 列の外部キーの参照先。以前の書き方(key に「→ 参照先」)も読む */
export function columnRef(c: Pick<Column, "key" | "ref">): string | undefined {
  if (c.ref) return c.ref
  const m = c.key.match(/→\s*(\S+)/)
  return m?.[1]
}

/** 列の印(PK / UQ / IDX / PART / CLUSTER)。参照の書き方は除く */
export function columnKeys(c: Pick<Column, "key">): string[] {
  return c.key
    .replace(/→\s*\S+/, "")
    .toUpperCase()
    .split(/[\s,/]+/)
    .filter((k) => k && k !== "FK")
}
/**
 * テーブルの主キーの列名(今の定義。削除する列は除く)。2列以上なら複合主キー。
 * 複合主キーの1列は単独では一意でないので、外部キーでも1対1ではなく1対多として描く
 */
export function primaryKey(t: { columns: Pick<Column, "name" | "key" | "change">[] }): string[] {
  return t.columns.filter((c) => c.change !== "removed" && columnKeys(c).includes("PK")).map((c) => c.name)
}
export type Table = z.infer<typeof Table>
export type Bucket = z.infer<typeof Bucket>
export type Decision = z.infer<typeof Decision>
export type Impact = z.infer<typeof Impact>
export type Question = z.infer<typeof Question>
export type ReviewItem = z.infer<typeof ReviewItem>
// 名前だけの「設計どおり」は冒頭の件数に含め、一覧とジャンプ先は判断材料のある行に限る。
export function hasReviewRow(item: ReviewItem) {
  return item.status !== "ok" || item.note.trim().length > 0
}

export function visibleMetrics(q: Question) {
  // どの案にも値のない項目は列ごと出さない(「—」だけの列は比べる材料にならない。check が知らせる)。
  // 値のある項目が1つもなければ、表ではなく案の一覧で出す
  return q.metrics.filter((m) => q.options.some((o) => o.values?.[m.name] !== undefined))
}

export type ReviewStatusKind = z.infer<typeof ReviewStatus>
export type Focus = z.infer<typeof Focus>
export type CodeRef = z.infer<typeof CodeRef>
export type ChangeKind = z.infer<typeof Change>
export type ComponentKind = z.infer<typeof Kind>
export type ComponentStatus = NonNullable<z.infer<typeof Component>["status"]>

/** 項目の説明で、名前を変えたことを表す言葉 */
const RENAME_WORDS = /改名|名前を変え|名前が変わ|名称を?変更|名前の変更|rename/i

interface Issue {
  path: string
  message: string
}

export interface Validation {
  ok: boolean
  spec?: Spec
  errors: Issue[]
  warnings: Issue[]
}

export const CHANGE_LABEL: Record<z.infer<typeof Change>, string> = { new: "新規", modified: "変更", removed: "削除" }
/** 障害の振り返りでのコンポーネントの状態の呼び名(箱の札・凡例・札の幅の見積もりで同じ言葉を使う) */
export const STATUS_LABEL: Record<ComponentStatus, string> = { down: "障害", degraded: "劣化" }
/** 注目点の観点の呼び名。ビューアの見出しとスキルで同じ言葉を使う */
export const ASPECT_LABEL: Record<z.infer<typeof FocusAspect>, string> = {
  ux: "体験",
  design: "設計",
  extensibility: "拡張性",
  performance: "性能",
  security: "セキュリティ",
  data: "データ",
  reliability: "信頼性",
  cleanup: "削除・整理",
  impact: "設計にない影響",
}

/**
 * ID を持つ要素の種類と、データのどこにあるか。参照は名前空間を分けずに1つの ID で引くので、
 * ID の集め方・重複の検査・ビューアの参照表は、すべてこの一覧から作る(種類を足すときはここだけ直す)
 */
const ELEMENTS = [
  { section: "zones", kind: "zone", key: "id", list: (s: Spec) => s.zones },
  { section: "components", kind: "component", key: "id", changeable: true, list: (s: Spec) => s.components },
  { section: "stories", kind: "story", key: "id", list: (s: Spec) => s.stories },
  { section: "flows", kind: "flow", key: "id", list: (s: Spec) => s.flows },
  { section: "endpoints", kind: "endpoint", key: "id", changeable: true, list: (s: Spec) => s.endpoints },
  { section: "data.tables", kind: "table", key: "name", changeable: true, list: (s: Spec) => s.data.tables },
  { section: "data.buckets", kind: "bucket", key: "name", changeable: true, list: (s: Spec) => s.data.buckets },
  { section: "decisions", kind: "decision", key: "id", list: (s: Spec) => s.decisions },
  { section: "impacts", kind: "impact", key: "id", list: (s: Spec) => s.impacts },
  { section: "questions", kind: "question", key: "id", list: (s: Spec) => s.questions },
  { section: "models", kind: "model", key: "id", list: (s: Spec) => s.models },
  { section: "views", kind: "view", key: "id", list: (s: Spec) => s.views },
] as const
export type ElementKind = (typeof ELEMENTS)[number]["kind"]

/** データの要素を、ID・種類・検証パス付きで並べる */
export function elements(spec: Spec) {
  return ELEMENTS.flatMap((e) =>
    (e.list(spec) as { id?: string; name?: string; change?: z.infer<typeof Change>; replacedBy?: string }[]).map((x, i) => ({
      id: (e.key === "id" ? x.id : x.name)!,
      kind: e.kind as ElementKind,
      path: `${e.section}.${i}`,
      key: e.key,
      changeable: "changeable" in e,
      change: x.change,
      replacedBy: x.replacedBy,
      item: x as Record<string, unknown>,
    })),
  )
}

/**
 * 図(view)を添付できる所。添付先の check・使われない view の注意・モーダルの前後の移り(viewSequence)は、すべてこの一覧から作る
 * (ガントのタスクなど、添付できる所を足すときはここに1行足すだけにする)。
 * group は前後の移りのまとまり: 1つの手順図の手順は手順の順に1つの流れ、コンポーネントはそのコンポーネントに添付した図の並び
 */
const ATTACHABLE: ((s: Spec, blocks: DocBlock[]) => { group: string; path: string; attach?: string[] }[])[] = [
  (s) => s.flows.flatMap((f, i) => f.steps.map((x, j) => ({ group: f.id, path: `flows.${i}.steps.${j}.attach`, attach: x.attach }))),
  (s) => s.components.map((c, i) => ({ group: `components.${c.id}`, path: `components.${i}.attach`, attach: c.attach })),
  diagramAttachables,
  (_, blocks) => allBlocks(blocks).flatMap((b) => (isLane(b) ? laneAttachments(b) : [])),
]
/** 文の中に出てくる図(view)の ID を、出てきた順に([[V-1]] も、囲まずに書いた V-1 も)。`コード` の中は数えない */
function viewMentions(b: DocBlock, views: Set<string>): string[] {
  if (b.type !== "md" && b.type !== "timeline") return []
  const text = stripInlineCode(b.type === "md" ? b.text : b.items.map((x) => x.text).join("\n"))
  return [...text.matchAll(new RegExp(`\\[\\[([^\\]]+)\\]\\]|${BARE_ID.source}`, "g"))].map((m) => (m[1] ?? m[2]).trim()).filter((id) => views.has(id))
}
/**
 * 添付の一覧(どこに・どの図を)。データの手順・コンポーネントと、文書のインラインの構成図のコンポーネント、文書の段落・表・時系列の行に書いた図のチップ。
 * 文書の中のものは path が「文書 N 行目」
 */
export function attachments(spec: Spec, blocks = specBlocks(spec)): { group: string; path: string; views: string[]; doc?: boolean }[] {
  const out: { group: string; path: string; views: string[]; doc?: boolean }[] = ATTACHABLE.flatMap((f) => f(spec, blocks))
    .filter((x) => x.attach?.length)
    .map((x) => ({ group: x.group, path: x.path, views: x.attach! }))
  const views = new Set(spec.views.map((v) => v.id))
  for (const b of allBlocks(blocks)) {
    const at = `文書 ${b.line} 行目`
    if (b.type === "arch" && b.inline !== undefined) {
      // 読めない中身・形の違う中身(null・配列・components が配列でない)は check が parseInlineSpec で知らせるので、ここでは添付なしとして読む
      const raw = ((): { components?: unknown; flows?: unknown } | null => {
        try {
          return JSON.parse(b.inline!) as { components?: unknown; flows?: unknown } | null
        } catch {
          return null // 上と同じく check が知らせる
        }
      })()
      const list = (x: unknown) => (Array.isArray(x) ? (x as unknown[]).filter((y): y is Record<string, unknown> => !!y && typeof y === "object") : [])
      const idsOf = (x: Record<string, unknown>) => attachIds(x as { attach?: string | string[] }).filter((y) => typeof y === "string")
      for (const c of list(raw?.components)) {
        const ids = idsOf(c)
        if (ids.length) out.push({ group: `${at} ${c.id}`, path: at, views: ids })
      }
      // その場の手順図の手順の添付は、データの手順図と同じく手順図ごとのまとまり(手順の順に前 / 次で移る)
      for (const f of list(raw?.flows))
        for (const x of list(f.steps)) {
          const ids = idsOf(x)
          if (ids.length) out.push({ group: String(f.id), path: at, views: ids })
        }
    }
    const ids = viewMentions(b, views)
    if (ids.length) out.push({ group: at, path: at, views: ids, doc: true })
  }
  return out
}
/**
 * モーダルで「前 / 次」に移る図の並び。開いた図が添付されたまとまり(1つの手順図の手順なら手順の順)の図を、重ねずに並べる。
 * group を渡せばそのまとまり、なければ最初に見つかったまとまり、どこにも添付していなければ views の順
 */
export function viewSequence(spec: Spec, id: string, group?: string): string[] {
  const all = attachments(spec).filter((a) => !a.doc)
  const g = group ?? all.find((a) => a.views.includes(id))?.group
  const seq = [...new Set(all.filter((a) => a.group === g).flatMap((a) => a.views))]
  return seq.includes(id) ? seq : spec.views.map((v) => v.id)
}

/** データ内のすべてのIDを集める。参照チェックとコメント先の検証に使う。 */
function collectIds(spec: Spec): Set<string> {
  return new Set(elements(spec).map((x) => x.id))
}

/** 差分の見出し「@@ -10,6 +12,8 @@」の、変更前と変更後の始まりの行と行数(行数を省いた見出しは1行) */
export type Hunk = { old: number; oldCount: number; new: number; newCount: number }
export function diffHunks(diff: string): Hunk[] {
  return [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map((m) => ({
    old: +m[1],
    oldCount: m[2] === undefined ? 1 : +m[2],
    new: +m[3],
    newCount: m[4] === undefined ? 1 : +m[4],
  }))
}
/**
 * コードの場所の行(line)が、差分の見出しの範囲に入るか。変更後の範囲か、消した行のある変更前の範囲のどちらかに入ればよい。
 * 行か見出しがなければ決められない(undefined)。見出しの行番号と差分に出る行が食い違うと、読み手は違う行を探す
 */
export function lineInDiff(c: Pick<CodeRef, "line" | "diff">): boolean | undefined {
  const hs = c.line && c.diff ? diffHunks(c.diff) : []
  if (!hs.length) return undefined
  const inside = (start: number, count: number) => c.line! >= start && c.line! < start + Math.max(count, 1)
  return hs.some((h) => inside(h.new, h.newCount) || inside(h.old, h.oldCount))
}

/** API の処理がたどるコンポーネントのつながり(from を省いたものは API のコンポーネントから出る)と、そこに出るコンポーネント */
export function endpointLinks(e: Endpoint) {
  const links = e.calls.map((k) => ({ ...k, from: k.from ?? e.component }))
  return { links, components: new Set([e.component, ...links.flatMap((k) => [k.from, k.to])]) }
}

/** データと文書が指すコードの場所すべて(実装レビューの注目点・照合と、文書の差分)を、検証パス付きで */
export function specCodes(spec: Spec, blocks = specBlocks(spec)) {
  const review = spec.review
  return [
    ...(review?.focus ?? []).flatMap((f, i) => f.code.map((code, j) => ({ code, path: `review.focus.${i}.code.${j}` }))),
    ...(review?.items ?? []).flatMap((r, i) => r.code.map((code, j) => ({ code, path: `review.items.${i}.code.${j}` }))),
    ...allBlocks(blocks).flatMap((b) => (b.type === "diff" ? [{ code: b.code, path: `文書 ${b.line} 行目` }] : [])),
  ]
}

/**
 * 文書の中身。Markdown の地の文と、埋め込みのブロックに分ける。check とビューアが同じ読み方をするよう、ここだけで読む。
 * - ```devview E-1 api photos users``` : 見せたい要素の ID を並べるだけ。描く部品は ID の種類で決まる(embedGroups):
 *   コンポーネント・ゾーンは1枚の構成図(強調付き)、外部キーでつながったテーブルは ER図、ほかはその種類のカード。注目点(R-n)も指せる
 * - ```devview components``` / ```devview tables``` : 全体の構成図 / すべてのテーブルの ER図
 * - ```devview``` + 中身の JSON(zones・components・connections) : データとは別の構成図をその場で描く
 * - ```diff path/to/file.ts:58``` + 中身(unified 形式) : 左右に並べた差分
 * - ```devview api``` : 種類の名前を1つだけ書くと一覧(LIST_KINDS)。データにあるその種類の要素を並べる
 * - ```devview assumptions``` : データの前提(assumptions)をそこに出す。置かなければ文書の終わりに出る
 * - ```timeline``` + 「時刻 出来事」か「時刻 | 段階 | 出来事」の行 : 時系列(段階は検知・対処などの任意の札)
 * - ```states``` + 「状態 -> 状態: きっかけ」の行 : 状態遷移図(「column: テーブル名.列名」の行で、状態を持つ列と結ぶ。[*] は始まり・終わりの印)
 * - ```tree``` + 字下げしたパスの行(後ろに + / ~ / - と説明) : ファイルツリー
 * - ```chart``` + 見出し「時刻 | 系列」と「時刻 | 値」の行(「= 値 | ラベル | 系列 | below」でしきい値と危険な側、「@ 時刻 | 出来事」で出来事、「@ 開始..終了 | 文」で時間の範囲の網、値を「9.0 [8.6..9.4]」で信頼区間の帯) : 時系列グラフ。
 *   ```chart stacked``` なら系列を積み上げて合計と一緒に見せる(費用の内訳など)。```chart waterfall``` なら開始から増減を経て合計に至る内訳(増減グラフ)
 * - ```trace``` + 「区間 | 始まり | 長さ | slow」の行(字下げで入れ子。数は ms、s・min を付けてもよい) : トレース(区間ごとの時間の棒)
 * - ```stats``` + 「値 | 説明 | 補足 | good/bad/warn」の行 : 数値の強調
 * - ```compare 変更前 | 変更後``` + 左右の中身を --- の行で区切る : 前後の比較。左右の中身は文書と同じ読み方で、trace・chart などの囲みも置ける
 *   (囲みを入れるときは、外側を ```` のように長くする)
 * - ```select 題``` + 「--- 項目の名前」の行で項目に分ける : 項目の縦並び。すべての項目を見出し付きで上から順に描く。
 *   項目の中身は文書と同じ読み方(devview の囲み・グラフなども置ける)。
 * - ```gantt```・```journey```・```gitgraph``` : 時間とレーンの図(書き方と組み立ては lanes.ts)
 * - ```image``` + 1行目に ![説明](パス)、続く「x y | 注釈」か「x y 幅 高さ | 注釈」の行(| の前に 新規・変更・問題 を書くとその色) : 注釈の吹き出しを付けた画像(字下げした行は上の注釈の続きで、吹き出しの中で改行する)
 * 囲みの中身は、devview のブロックでは使わない。ほかの言語の囲みは、ふつうのコードとして出す
 */
export type DocBlock = (
  | { type: "md"; text: string; line: number }
  | { type: "embed"; ids: string[]; line: number }
  | { type: "list"; what: ListKind; line: number }
  | { type: "assumptions"; line: number }
  | { type: "timeline"; items: TimelineItem[]; line: number }
  | { type: "arch"; ids: string[]; inline?: string; line: number }
  | { type: "er"; ids: string[]; line: number }
  | { type: "diff"; code: CodeRef; line: number }
  | { type: "code"; highlight?: [number, number]; lang: string; text: string; line: number }
  | { type: "states"; edges: StateEdge[]; bad: number[]; column?: string; line: number }
  | { type: "tree"; items: TreeItem[]; line: number }
  | { type: "stats"; items: StatItem[]; line: number }
  | { type: "chart"; chart: Chart; bad: number[]; badSide: number[]; wide: number[]; unknown: string[]; line: number }
  | { type: "trace"; spans: Span[]; bad: number[]; line: number }
  | { type: "compare"; condition: string; heads: string[]; sides: string[]; parts: DocBlock[][]; closedBy?: string; line: number }
  | {
      type: "select"
      presentation?: "deck" | "directory"
      overview?: boolean
      handout?: boolean
      columns?: string[]
      title: string
      items: SelectItem[]
      lead: string
      closedBy?: string
      line: number
    }
  | { type: "image-notes"; alt: string; path: string; notes: ImageNote[]; bad: number[]; line: number }
  | { type: "preview"; url: string; title: string; description: string; line: number }
  | ReturnType<typeof parseFlowchart>
  | ReturnType<typeof parseProgress>
  | ReturnType<typeof parseCalendar>
  | LaneBlock
  // 量の図(```pie・```sankey など。figures.ts)。書き間違いは読むときに issues に集める
  | { type: "figure"; figure: Figure; issues: FigureIssue[]; line: number }
) & {
  /** 囲みの閉じの行がないまま文書(か前後の比較の左右)が終わった。中身は終わりまでを囲みとして読み、check が知らせる */
  unclosed?: true
}
export type StateEdge = { from: string; to: string; label: string }
/** 見本・スライド・比較一覧の項目1つ。name は表示名、parts は中身(文書と同じ読み方)、line は「--- 名前」の行 */
const slideLayouts = ["cover", "media", "compare", "stack", "focus", "feature", "quote"] as const
export type SelectItem = {
  name: string
  chapter?: string
  subtitle?: string
  detail?: string
  takeaway?: string
  contents?: boolean
  notes?: string
  layout?: (typeof slideLayouts)[number]
  values?: string[]
  split?: number
  parts: DocBlock[]
  line: number
}
/**
 * 画像の注釈。x・y は指す所(画像の左上からの位置を、画像の幅・高さに対する % で)。w・h を書けば指す範囲(枠で囲む)。
 * 位置を画素でなく % にするのは、書き手は画像を見て目で位置を読み、Retina の2倍の画像では画素と描く大きさが食い違うため
 */
export type ImageNote = { x: number; y: number; w?: number; h?: number; tone?: string; text: string; line: number }
/**
 * 注釈の色の言葉(書かなければ暗い既定の色)。差分のピルと同じ意味の色で、足した所・変えた所・直すべき所を、文を読む前に見分けられるようにする。
 * 意味のない色分けは読み手に意味を探させるので、言葉は意味のあるものだけにする
 */
export const IMAGE_NOTE_TONES = ["新規", "変更", "問題"] as const
/**
 * 時系列の行。phase は検知・判断・対処・復旧のような段階の札(書き手が段階の始まりの行にだけ書く)。
 * row は囲みの中の行(0 から。check が知らせる行の番号に使う)
 */
export type TimelineItem = { at: string; phase?: string; text: string; row?: number }
export type TreeItem = { depth: number; name: string; dir: boolean; change?: ChangeKind; note: string }
/**
 * 日付(時刻つきも)。年は省ける(「12/3」「12月3日」)。区切りは - / . 年月日。
 * Date.parse に任せず自分で読む(「1月5日」が読めず等間隔に描かれる。「2026-01-05」は UTC、「2026/01/05」は現地時刻と読まれ、混ぜると間隔がずれる)
 */
export const DATE = /^(?:(\d{4})\s*[-/.年]\s*)?(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?:(?:\s+|T)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
/** 年を省いた日付の年(うるう年にして 2/29 も読めるように)。年をまたぐ行は時間の順にならないので、横軸は行の等間隔になる */
const NO_YEAR = 2000
/** 時刻の文字を比べられる数にする(時:分(:秒)・数・日付)。読めなければ NaN */
export const timeValue = (t: string) => {
  const s = t.trim()
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s)
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0)
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  const d = DATE.exec(s)
  // 年のない「1.5」は数として上で読むので、ここで . を日付の区切りに読むのは年のあるときだけ
  if (d && (d[1] || !/^\d+\.\d+$/.test(s))) return Date.UTC(d[1] ? Number(d[1]) : NO_YEAR, Number(d[2]) - 1, Number(d[3]), Number(d[4] ?? 0), Number(d[5] ?? 0), Number(d[6] ?? 0))
  // Date.parse は「1%」「5%」まで日付に読む(段階を横軸にしたグラフが、でたらめな間隔の時間軸になる)ので、4桁の年があるときだけ任せる。
  // ほかは読めない(NaN)として、横軸を行の等間隔(文字の軸)にする
  return /\d{4}/.test(s) ? Date.parse(s) : NaN
}
/**
 * 出来事の時刻が、グラフの行のどこに当たるか(行の番号。行と行の間なら小数)。行の時刻と同じでなくても、
 * 前後の行の間に置く(出来事のためだけにデータの行を足させないように)。行の範囲の外や読めない時刻は -1
 */
export function chartPos(chart: Chart, at: string): number {
  const exact = chart.rows.findIndex((r) => r.at === at)
  if (exact >= 0) return exact
  const xs = axisValues(chart)
  const v = Number.isFinite(timeValue(at)) ? timeValue(at) : Number(UNIT_NUMBER.exec(at.trim())?.[1] ?? NaN)
  for (let i = 1; i < chart.rows.length; i++) {
    const a = xs[i - 1]
    const b = xs[i]
    if (v >= Math.min(a, b) && v <= Math.max(a, b) && a !== b) return i - 1 + (v - a) / (b - a)
  }
  return -1
}

/** 時刻の種類。時:分だけの行と日付の行は同じ物差しの数にならない(秒と日付のミリ秒)ので、混ざれば間隔どおりに並べない */
const timeKind = (t: string) => {
  const s = t.trim()
  return /^\d{1,2}:\d{2}(?::\d{2})?$/.test(s) ? "clock" : /^-?\d+(\.\d+)?$/.test(s) ? "number" : "date"
}
/**
 * 時系列(```timeline)の行の時刻を数にしたもの。全部が時刻か日付として読めて、同じ種類で、時間の順(同じ時刻は可)に並ぶときだけ返す
 * (行の間を時間の間隔に比例させるため)。数だけの行(手順の番号など)は時間として読まない
 */
export function timelineTimes(items: { at: string }[]): { values: number[]; clock: boolean } | null {
  const kinds = new Set(items.map((x) => timeKind(x.at)))
  if (items.length < 2 || kinds.size !== 1 || kinds.has("number")) return null
  const t = items.map((x) => timeValue(x.at))
  // 時:分だけの行は秒、日付の行はミリ秒の数になる(clock で見分けて、空きの長さを読める単位にする)
  return t.every((v, i) => Number.isFinite(v) && (i === 0 || v >= t[i - 1])) ? { values: t, clock: kinds.has("clock") } : null
}
/**
 * 単位の付いた数(「4台」「16 GB」)。数と単位に分ける。日付・時刻の区切り(/ : . -)を含むものは読まない。
 * % は読まない(「1% / 10% / 50%」は公開の段階の名前で、間隔どおりに並べると 1% と 10% が詰まって段階が読めない)
 */
const UNIT_NUMBER = /^(-?\d+(?:\.\d+)?)\s*([^\d\s:/.\-%][^\d:/%]*)$/
/**
 * 横軸の値。時刻・日付・数として読めればそれを、読めなければ、全部の行が同じ単位の付いた数(「1台」「2台」)ならその数を返す
 * (ワーカー数・台数のような数の並びも、1・2・4・8 の間隔どおりに描くため)。単位が行ごとに違えば数として比べられないので読まない
 */
function axisValues(chart: Chart): number[] {
  const t = chart.rows.map((r) => timeValue(r.at))
  if (t.every(Number.isFinite)) return t
  const m = chart.rows.map((r) => UNIT_NUMBER.exec(r.at.trim()))
  return m.every((x) => x && x[2].trim() === m[0]![2].trim()) ? m.map((x) => Number(x![1])) : t
}

/** 行の時刻を数にしたもの。全部読めて、増えていく順に並んでいるときだけ返す(グラフの横軸を時間・数の間隔に比例させるため) */
export function chartTimes(chart: Chart): number[] | null {
  const t = axisValues(chart)
  return t.length > 1 && t.every((v, i) => Number.isFinite(v) && (i === 0 || v > t[i - 1])) ? t : null
}
/**
 * 横軸の種類。time は時刻・日付、number は数(単位付きも)、category はそれ以外(「社内 / 1% / 10%」のような段階の名前。等間隔)。
 * 時刻・日付の軸は目盛りを見れば何の軸か分かるが、数と段階の名前の軸は、見出しの1列目(軸の名前)を出さないと何の数か読めない
 */
export function chartAxisKind(chart: Chart): "time" | "number" | "category" {
  if (!chartTimes(chart)) return "category"
  return chart.rows.every((r) => timeKind(r.at) !== "number" && Number.isFinite(timeValue(r.at))) ? "time" : "number"
}

/**
 * しきい値。series はどの系列のものか(書いたときだけ。系列名か、末尾の単位・「(見込み)」を省いた名前)。
 * side は危険な側(above は上回ったら、below は下回ったら。書いたときだけ。その側に薄い網を掛け、超えた点の値を出す)
 */
export type ChartLimit = { value: number; label: string; series?: string; side?: LimitSide }
export type LimitSide = "above" | "below"
/** しきい値の4つ目に書ける危険な側の言葉 */
export const LIMIT_SIDES: Record<string, LimitSide> = { above: "above", below: "below", 上: "above", 下: "below", 上回る: "above", 下回る: "below" }
/** 時間の範囲(「最初の数日は除く」「障害の時間帯」など)。from・to は書いた時刻のまま(出来事と同じく行の間にも置ける) */
export type ChartRange = { from: string; to: string; label: string }
/** グラフの行。bands は系列ごとの信頼区間 [下限, 上限](値の欄に「9.0 [8.6..9.4]」と書いたときだけ。書かない系列は null) */
export type ChartRow = { at: string; values: (number | null)[]; bands?: ([number, number] | null)[]; delta?: true; k?: number }
/**
 * 時系列グラフ。series は見出しの2列目から。値のない所は null(線を切る)。
 * stacked は「```chart stacked」と書いたとき。系列を下から順に積み上げ、一番上の縁を合計として描く。
 * waterfall は「```chart waterfall」と書いたとき。行の delta は増減の行(waterfallBars を参照)
 */
export type Chart = {
  x: string
  series: string[]
  rows: ChartRow[]
  limits: ChartLimit[]
  events: { at: string; label: string }[]
  ranges: ChartRange[]
  stacked?: boolean
  waterfall?: boolean
}
/** ```chart の後ろに書ける言葉 */
export const CHART_WORDS = ["stacked", "waterfall"] as const
/**
 * 増減グラフの棒。level は地から立てる棒(開始・途中の合計・最後の合計)、delta は前の棒の頂から増減の分だけ宙に浮かせる棒。
 * 最初と最後の行は必ず level。間の行は、値に符号(+ / - / −)を書けば delta、書かなければ途中の合計の level
 * (書き手が「新機能 | 9」と符号を落とすと途中の合計に読まれるが、ここまでの和と合わないので check が知らせる)。
 * expected は、最初の行より後の level の棒で、ここまでの増減を足した値(書いた値と合わなければ check が知らせる)
 */
export type WaterfallBar = { label: string; value: number; kind: "level" | "delta"; from: number; to: number; expected?: number; row: number }
export function waterfallBars(chart: Chart): WaterfallBar[] {
  let run = 0
  return chart.rows.flatMap((r, i): WaterfallBar[] => {
    const v = r.values[0]
    if (v === null || v === undefined) return []
    if (r.delta) {
      const from = run
      run += v
      return [{ label: r.at, value: v, kind: "delta", from, to: run, row: i }]
    }
    const expected = i === 0 ? undefined : run
    run = v
    return [{ label: r.at, value: v, kind: "level", from: 0, to: v, ...(expected === undefined ? {} : { expected }), row: i }]
  })
}
const signedNum = (v: number) => (v > 0 ? `+${v}` : `${v}`)
/** 足し算の結果と書いた値が同じか(0.1 + 0.2 のような小数の足し算の誤差は同じとみなす) */
export const sameSum = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

/** Markdown の表の行のセル。\| はセルの区切りではなく、文字の | として読む(check とビューアが同じに読む) */
export const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replace(/\\\|/g, "|").trim())
/** 表の行(| で始まり | で終わる)と、2行目の区切りの行(|---|:--:|) */
export const TABLE_ROW = /^\s*\|.*\|\s*$/
export const TABLE_RULE = /^[\s|:-]+$/
/** 指標のカードの値を照らすための形(空白・桁区切り・強調・コードの印を落とす) */
const statKey = (t: string) => t.replace(/[\s,，*`]/g, "")
/** key が hay の中に、前後の数字に続かない形で出るか(「30分」を「130分」の中に見つけない) */
const hasNumber = (hay: string, key: string) => {
  for (let i = hay.indexOf(key); i >= 0; i = hay.indexOf(key, i + 1))
    if (!/[\d.]/.test(hay[i - 1] ?? "") && !(/\d$/.test(key) && /[\d.]/.test(hay[i + key.length] ?? ""))) return true
  return false
}
/**
 * 指標のカードの値のうち、文書のほか(地の文・表・コードと差分を除くほかの部品)かデータにも出るもの。
 * 「→」で前後を書いた値は前後それぞれを照らす。頭の「約」は落とす。数字のない値と2桁までの素の数は、たまたま重なりやすいので照らさない
 */
export function statDuplicates(spec: Spec, blocks: DocBlock[]): { line: number; value: string; at: string }[] {
  const places: { at: string; hay: string }[] = []
  for (const b of allBlocks(blocks))
    if (b.type === "md") b.text.split("\n").forEach((l, k) => places.push({ at: `文書 ${b.line + k} 行目`, hay: statKey(l) }))
    // コードと差分は書き方の見本や設定の値で、読み手に数として見せる部品ではないので照らさない。
    // グラフとトレースは形(推移・棒の長さ)を見せる部品で、決め手の数(前後・目標との差)をカードで大きく見せても二重に読ませない。
    // 評価で、グラフ・トレースにある数を避けて性能・障害の型の指標のカードごと落とした
    else if (b.type !== "stats" && b.type !== "compare" && b.type !== "select" && b.type !== "code" && b.type !== "diff" && b.type !== "chart" && b.type !== "trace")
      places.push({ at: `文書 ${b.line} 行目`, hay: statKey(JSON.stringify(b, (k, v) => (k === "line" ? undefined : v))) })
  // データは、本文の大きさのカードに出る要素だけを照らす(コンポーネント・ゾーンの desc は吹き出し、手順の say は再生にしか出ず、
  // 前提は試算の元を書く所なので、手引きどおりに書くと重なる)。どの要素に出るかを ID(なければ名前)で示す
  const shown = {
    questions: spec.questions,
    decisions: spec.decisions,
    impacts: spec.impacts,
    stories: spec.stories,
    endpoints: spec.endpoints,
    tables: spec.data?.tables,
    review: spec.review ? [spec.review] : [],
  }
  for (const [k, v] of Object.entries(shown))
    for (const x of (v ?? []) as { id?: string; name?: string }[]) places.push({ at: `データ(${x.id ?? x.name ?? k})`, hay: statKey(JSON.stringify(x)) })
  const out: { line: number; value: string; at: string }[] = []
  for (const b of allBlocks(blocks))
    if (b.type === "stats")
      b.items.forEach((x, k) => {
        for (const part of x.value.split("→").map((v) => statKey(v).replace(/^約/, ""))) {
          if (!/\d/.test(part) || /^\d{1,2}$/.test(part)) continue
          const hit = places.find((p) => hasNumber(p.hay, part))
          if (hit) return out.push({ line: b.line + (x.row ?? k) + 1, value: x.value, at: hit.at })
        }
      })
  return out
}
/**
 * 地の文で読み上げた数を照らす単位。書き方の揺れ(秒と s など)だけをそろえ、ms と秒のような換算はしない
 * (換算すると「200ms の休み」が 0.2 秒の点に当たるような偶然の一致が増える)
 */
const PROSE_UNITS: Record<string, string> = {
  "%": "%",
  "％": "%",
  ms: "ms",
  秒: "s",
  s: "s",
  分: "min",
  min: "min",
  時間: "h",
  件: "件",
  万件: "万件",
  行: "行",
  万行: "万行",
  円: "円",
  千円: "千円",
  万円: "万円",
  億円: "億円",
  人: "人",
  人日: "人日",
  回: "回",
  倍: "倍",
  GB: "GB",
  TB: "TB",
  "件/秒": "件/秒",
  rps: "件/秒",
}
const PROSE_UNIT_RE = Object.keys(PROSE_UNITS)
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/[/%]/g, "\\$&"))
  .join("|")
/** 部品の単位(系列名の括弧・metrics の unit。「万円/月」は頭の単位で照らす)を照らす単位にする */
const partUnit = (u: string | undefined) => {
  const t = (u ?? "").trim()
  return [t, t.split("/")[0]].filter((k) => hasKey(PROSE_UNITS, k)).map((k) => PROSE_UNITS[k])[0]
}
/**
 * 地の文(表・見出し・コードを除く)が、グラフ・トレース・サンキー・円グラフ・案の比較の数を、同じ単位で読み上げている所。
 * 評価で、結論やまとめの段落が案の values やグラフの値を読み上げる重なりが4回続いた(手引きの文だけでは直らなかった)。
 * 照らすのは部品が値として描く数だけで、しきい値・目標の線や系列名・ラベルは照らさない(「目標 300ms」は読み上げではない)。
 * 指標のカードは statDuplicates が照らすので外す。1桁の整数は偶然に重なりやすいので外す。「約」を付けた数は、部品の値を書いた桁で丸めて照らす
 */
export function proseRepeats(spec: Spec, blocks: DocBlock[]): { line: number; values: string[]; at: string }[] {
  const nums: { unit: string; value: number; at: string }[] = []
  const put = (value: number | null | undefined, unit: string | undefined, at: string) => {
    const u = partUnit(unit)
    if (u && typeof value === "number") nums.push({ unit: u, value, at })
  }
  for (const b of allBlocks(blocks)) {
    if (b.type === "chart")
      b.chart.series.forEach((name, k) =>
        b.chart.rows.forEach((r) =>
          put(r.values[k], SERIES_UNIT.exec(name)?.[1], `${b.chart.waterfall ? "増減グラフ" : b.chart.stacked ? "積み上げグラフ" : "折れ線グラフ"}(${b.line} 行目)`),
        ),
      )
    if (b.type === "trace") b.spans.forEach((x) => put(x.ms, "ms", `トレース(${b.line} 行目)`))
    if (b.type === "figure" && b.figure.kind === "sankey") b.figure.links.forEach((x) => put(x.value, (b.figure as { unit: string }).unit, `サンキー(${b.line} 行目)`))
    if (b.type === "figure" && b.figure.kind === "pie") b.figure.slices.forEach((x) => put(x.value, (b.figure as { unit: string }).unit, `円グラフ(${b.line} 行目)`))
  }
  for (const q of spec.questions)
    for (const o of q.options) for (const [k, v] of Object.entries(o.values ?? {})) put(v, q.metrics.find((m) => m.name === k)?.unit, `${q.id} の案の数`)
  if (!nums.length) return []
  const out: { line: number; values: string[]; at: string }[] = []
  const re = new RegExp(`(約\\s*)?(?<![\\d.,/:#vV-])(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${PROSE_UNIT_RE})(?![A-Za-z])`, "g")
  for (const b of allBlocks(blocks))
    if (b.type === "md")
      b.text.split("\n").forEach((l, k) => {
        if (TABLE_ROW.test(l) || /^\s*#/.test(l)) return
        const hits: string[] = []
        let at = ""
        for (const m of stripInlineCode(l, " ").matchAll(re)) {
          if (/^\d$/.test(m[2])) continue
          const v = Number(m[2].replace(/,/g, ""))
          const places = m[2].split(".")[1]?.length ?? 0
          const hit = nums.find((x) => x.unit === PROSE_UNITS[m[3]] && (x.value === v || (!!m[1] && Number(x.value.toFixed(places)) === v)))
          if (hit) {
            hits.push(m[0].replace(/^約\s*/, ""))
            at ||= hit.at
          }
        }
        if (hits.length) out.push({ line: b.line + k, values: hits, at })
      })
  return out
}
/**
 * 地の文の段落・箇条書きが、すぐ前か後ろの部品(表・指標のカード・手順図・API・構成図など)の中身を並べ直している所。
 * 評価(evals の rubric の「部品と地の文の重複」)でいちばん多い減点で、手引きの文だけでは直らなかった。数だけを照らす proseRepeats・statDuplicates では、
 * 表の行の値を文で列挙する・手順図の手順を箇条書きで再掲するといった、語句ごとの繰り返しを拾えない。
 * 判定は性質で決める。段落の字のうち隣の部品にもそのまま出る語句(かな以外の字を含む3字以上の連なりか、2字以上の数)の占める割合が REPEAT_SHARE 以上で、
 * その語句が部品の別々の行(表の行・指標・手順・列・案など)REPEAT_ENTRIES 個以上から来ているとき。
 * 行の数の下限が「並べ直し」と「要約」を分ける: 結論の段落が判断のカード1枚を言い切り直す・部品の要点の数を1つ引くのは、語句が1〜2行からしか来ない。
 * かなだけの連なりは「している」のような言い回しで部品の中身ではないので数えない。
 * しきい値は examples・カタログ(catalog/parts.md)・scripts/fixtures の地の文で1件も出ない所に置いた(過去の評価の出力は残っていない)。
 * そこでは、要約の段落(判断のカードの言い切り直し・手順図の枝の要約)は割合が 0.73 まであっても語句の来る行は1〜2で、3行以上から来る段落は割合が 0.41 まで。
 * 表の行の列挙・表の値の段落での読み上げ・指標の読み上げ・手順の再掲(smoke の例)は、割合 0.56〜0.88、行 3〜5。
 * 部品から読めない判断・理由を書き足した段落は、部品にない字が増えて割合が下がるので出ない
 */
const REPEAT_SHARE = 0.5
const REPEAT_ENTRIES = 3
/** 段落の長さの下限(字)。「表を見る」のような部品の前の1文は短く、割合が高くても繰り返しではない */
const REPEAT_MIN = 20
/** 照らす字: 空白・記号・チップの括弧を外して小文字に(表のセルの `コード` と地の文の地の字の書き分けで外れないように) */
const repeatNorm = (s: string) => s.replace(/\[\[|\]\]|[`*_|#>~\s、。・,.:;:;!?！？()（）「」『』[\]{}"'“”=+\-→←/\\]/g, "").toLowerCase()
/** 部品の中の文字(値)を全部つなげたもの。JSON の名前(キー)は読み手に見えないので外す */
const leafText = (x: unknown): string =>
  typeof x === "string"
    ? x
    : typeof x === "number"
      ? String(x)
      : Array.isArray(x)
        ? x.map(leafText).join("\n")
        : x && typeof x === "object"
          ? Object.entries(x)
              .filter(([k]) => k !== "line" && k !== "row")
              .map(([, v]) => leafText(v))
              .join("\n")
          : ""
/**
 * 部品の行: 部品が並べる要素(表の行・指標・手順・列・案・出来事など)。浅い所(2段まで)にある2つ以上の要素の配列のうち、字のいちばん多いもの
 * (手順図の参加者より手順、のように中身を持つ方)の要素を行にし、なければ部品全体を1行にする
 */
function leafEntries(x: unknown): string[] {
  const found: string[][] = []
  const walk = (v: unknown, depth: number) => {
    if (Array.isArray(v) && v.length > 1) found.push(v.map(leafText))
    else if (depth < 2 && v && typeof v === "object" && !Array.isArray(v)) for (const w of Object.values(v)) walk(w, depth + 1)
  }
  walk(x, 0)
  const size = (e: string[]) => e.reduce((a, s) => a + s.length, 0)
  return found.sort((a, b) => size(b) - size(a))[0] ?? [leafText(x)]
}
/** データの要素(手順図・API・テーブルなど)の行と、どの部品で描かれるかの名前。ID で引く */
const REPEAT_KINDS: [string, string][] = [
  ["flows", "手順図"],
  ["endpoints", "API"],
  ["components", "構成図"],
  ["zones", "構成図"],
  ["tables", "テーブル"],
  ["questions", "未決事項"],
  ["decisions", "判断"],
  ["impacts", "影響"],
  ["stories", "ストーリー"],
  ["models", "クラス図"],
  ["views", "段階の図"],
  ["focus", "レビューの注目点"],
]
function repeatElements(spec: Spec, ids: string[]): { name: string; entries: string[] } {
  const lists = (k: string) =>
    ((k === "tables" ? spec.data?.tables : k === "focus" ? spec.review?.focus : (spec as Record<string, unknown>)[k]) ?? []) as { id?: string; name?: string }[]
  let name = ""
  const entries: string[] = []
  for (const [k, label] of REPEAT_KINDS)
    for (const x of lists(k))
      if (ids.includes(x.id ?? x.name ?? "") || ids.includes(k)) {
        name ||= label
        // 要素の題・説明は1行、要素が並べるもの(手順・列・案)はそれぞれ1行
        const inner = leafEntries(x)
        entries.push(...(inner.length > 1 ? inner : [leafText(x)]))
      }
  return { name: name || "部品", entries }
}
const REPEAT_BLOCK: Partial<Record<DocBlock["type"], string>> = {
  stats: "指標のカード",
  chart: "グラフ",
  trace: "トレース",
  timeline: "タイムライン",
  progress: "進捗ボード",
  calendar: "カレンダー",
  gantt: "ガントチャート",
  journey: "ユーザージャーニー",
  gitgraph: "ブランチ図",
  flowchart: "条件分岐表",
  states: "状態遷移図",
  tree: "ファイルツリー",
  arch: "構成図",
  er: "ER図",
  figure: "図",
  compare: "前後の比較",
  select: "項目の縦並び",
  "image-notes": "画像",
}
type RepeatUnit = { kind: "prose" | "list" | "part" | "stop"; text: string; line: number; name?: string; entries?: string[] }
/** 部品と地の文の並び。表とチェックリストは md の中の部品、見出し・注記・画像・コード・差分は隣り合いを切るだけ(照らさない) */
function repeatUnits(spec: Spec, blocks: DocBlock[]): RepeatUnit[] {
  const out: RepeatUnit[] = []
  for (const b of blocks) {
    if (b.type === "md") {
      let cur: RepeatUnit | undefined
      b.text.split("\n").forEach((l, k) => {
        const kind: RepeatUnit["kind"] | "blank" = !l.trim()
          ? "blank"
          : TABLE_ROW.test(l) || /^\s*[-*]\s+\[[ xX]\]/.test(l)
            ? "part"
            : /^\s*(#|>|!\[)/.test(l)
              ? "stop"
              : /^\s*([-*+]|\d+[.)])\s/.test(l)
                ? "list"
                : cur?.kind === "list" && /^\s+\S/.test(l)
                  ? "list"
                  : "prose"
        if (kind === "blank") {
          if (cur?.kind === "prose") cur = undefined
          return
        }
        if (cur && cur.kind === kind && kind !== "stop") {
          cur.text += "\n" + l
          // 表の区切りの行(|---|)は行にしない
          if (kind === "part" && !/^\s*\|[\s:|-]+\|\s*$/.test(l)) cur.entries!.push(l)
        } else {
          cur = {
            kind,
            text: l,
            line: b.line + k,
            name: kind === "part" ? (TABLE_ROW.test(l) ? "表" : "チェックリスト") : undefined,
            entries: kind === "part" && !TABLE_ROW.test(l) ? [l] : [],
          }
          out.push(cur)
        }
      })
    } else if (b.type === "code" || b.type === "diff" || b.type === "assumptions") out.push({ kind: "stop", text: "", line: b.line })
    else if (b.type === "embed" || (b.type === "arch" && !b.inline) || b.type === "er" || b.type === "list") {
      const ids = b.type === "list" ? [b.what === "data" ? "tables" : b.what === "api" ? "endpoints" : b.what === "review" ? "focus" : b.what] : b.ids
      const el = repeatElements(spec, ids)
      out.push({ kind: "part", text: el.entries.join("\n"), line: b.line, name: b.type === "er" ? "ER図" : el.name, entries: el.entries })
    } else {
      const entries = leafEntries(b)
      out.push({ kind: "part", text: entries.join("\n"), line: b.line, name: REPEAT_BLOCK[b.type] ?? "部品", entries })
    }
  }
  return out
}
/** 段落の字のうち、部品にもそのまま出る語句の割合と、その語句が来た部品の行の数 */
export function repeatShare(prose: string, entries: string[]): { share: number; entries: number } {
  const p = repeatNorm(stripInlineCode(prose, " ").replace(/^\s*([-*+]|\d+[.)])\s/gm, ""))
  const rows = entries.map(repeatNorm)
  const hay = rows.join("\n")
  if (!p.length || !hay.length) return { share: 0, entries: 0 }
  let covered = 0
  const hit = new Set<number>()
  for (let i = 0; i < p.length;) {
    let n = 0
    while (i + n < p.length && hay.includes(p.slice(i, i + n + 1))) n++
    const run = p.slice(i, i + n)
    if ((n >= 3 && /[^ぁ-ゟ]/u.test(run)) || (n >= 2 && /^\d+$|\d.*[%件回秒個人円]|^\d/.test(run) && /\d/.test(run))) {
      covered += n
      // 語句がいくつもの行に出る(列の名前など)なら、どの行から来たかを決められないので数えない
      const from = rows.flatMap((r, k) => (r.includes(run) ? [k] : []))
      if (from.length === 1) hit.add(from[0])
      i += n
    } else i++
  }
  return { share: covered / p.length, entries: hit.size }
}
/** limit はしきい値の調べ(0 にすると、隣に部品のある段落を全部返す)にだけ渡す */
export function partRepeats(
  spec: Spec,
  blocks: DocBlock[],
  limit = { share: REPEAT_SHARE, entries: REPEAT_ENTRIES },
): { line: number; end: number; what: string; side: "前" | "後"; part: string; share: number; entries: number }[] {
  const out: { line: number; end: number; what: string; side: "前" | "後"; part: string; share: number; entries: number }[] = []
  // 前後の比較の左右・見本・スライド・比較一覧の項目の文は、それぞれの中で隣り合いを見る
  const seqs: DocBlock[][] = [blocks]
  for (const b of allBlocks(blocks)) {
    if (b.type === "compare") seqs.push(...b.parts)
    if (b.type === "select") seqs.push(...b.items.map((x) => x.parts))
  }
  for (const seq of seqs) {
    const units = repeatUnits(spec, seq)
    units.forEach((u, k) => {
      if ((u.kind !== "prose" && u.kind !== "list") || repeatNorm(u.text).length < REPEAT_MIN) return
      const found = (
        [
          ["後", units[k + 1]],
          ["前", units[k - 1]],
        ] as const
      ).flatMap(([side, n]) => (n?.kind === "part" ? [{ side, part: n.name ?? "部品", ...repeatShare(u.text, n.entries ?? []) }] : []))
      const r = found.find((x) => x.share >= limit.share && x.entries >= limit.entries) ?? (limit.share ? undefined : found.sort((a, b) => b.share - a.share)[0])
      if (r) out.push({ line: u.line, end: u.line + u.text.split("\n").length - 1, what: u.kind === "list" ? "箇条書き" : "段落", ...r })
    })
  }
  return out
}
/** 表の合計の行か。最後の行の1列目が「合計」か「計」(**で囲んでもよい)なら、太字で上に線を引いて区切り、check が数値の列の和を照らす */
export const isTotalRow = (cells: string[]) => /^(合計|計)$/.test((cells[0] ?? "").replace(/\*\*/g, "").trim())
/**
 * 表のセルの数。カンマ・前の通貨の記号(¥ $ など)・後ろの単位(万円 件 % ms など)は外し、符号は + - − と会計の ▲(負)を読む。
 * 数が1つでないセル(「3〜5」「v1.2」の文など)は読まない(null)
 */
export function cellNumber(text: string): { value: number; unit: string; places: number } | null {
  const m = /^([+\-−▲]?)\s*([¥￥$€£]?)\s*(\d[\d,]*(?:\.\d+)?)\s*([^\d]*)$/.exec(text.replace(/\*\*/g, "").trim())
  if (!m || /[\d+\-−▲]/.test(m[4])) return null
  const digits = m[3].replace(/,/g, "")
  const v = Number(digits)
  return Number.isNaN(v) ? null : { value: m[1] && m[1] !== "+" ? -v : v, unit: `${m[2]}|${m[4].trim()}`, places: digits.split(".")[1]?.length ?? 0 }
}
/**
 * 合計の行のある表で、合計のセルが列の和と合わない列。照らすのは、合計のセルが数で、ほかの行のセルがすべて数か空(と - だけ)で、
 * 単位がそろった列だけ(文字の列・単位の混ざる列は和を取れないので照らさない)。小数は書いた桁までで比べる(丸めた値の和の端数は誤差とみなさない)
 */
export function tableSumGaps(rows: string[][]): { column: string; written: number; sum: number }[] {
  const [head, ...body] = rows
  const total = body.at(-1)
  if (!head || !total || body.length < 2 || !isTotalRow(total)) return []
  return head.flatMap((name, k) => {
    if (k === 0) return []
    const t = cellNumber(total[k] ?? "")
    if (!t) return []
    const parts = body.slice(0, -1).map((r) => (r[k] ?? "").trim())
    const nums = parts.filter((c) => !/^[-–—―]?$/.test(c)).map(cellNumber)
    if (!nums.length || nums.some((x) => !x || x.unit !== t.unit)) return []
    const places = Math.max(t.places, ...nums.map((x) => x!.places))
    const sum = +nums.reduce((a, x) => a + x!.value, 0).toFixed(places)
    return sameSum(sum, t.value) ? [] : [{ column: name, written: t.value, sum }]
  })
}
/** グラフの系列の色の数(ビューアの --color-series-1〜6)。これを超えると色が繰り返される(2巡目からは点線にして見分ける。破線は見込みの印) */
export const CHART_COLORS = SERIES_COLORS.length
export { SERIES_FORECAST, seriesPlain } from "./basics.ts"
/**
 * しきい値に書いた系列に当たる、見出しの系列の番号(当たらなければ空)。末尾の単位と「(見込み)」は省いて書いてよい
 * (見出しが「売上(見込み)(万円)」でも、書き手は「売上(見込み)」や「売上」と書きがちなので)。
 * そのまま同じ名前 → 単位だけ省いた名前(見込みかどうかは合わせる)→ 単位も見込みも省いた名前、の順に探し、最初に当たった段の候補を返す
 */
export function limitMatches(chart: Pick<Chart, "series">, name: string): number[] {
  const base = (t: string) => seriesPlain(t).replace(SERIES_UNIT, "").trim()
  const forecast = (t: string) => SERIES_FORECAST.test(t)
  const tiers = [(s: string) => s.trim() === name.trim(), (s: string) => base(s) === base(name) && forecast(s) === forecast(name), (s: string) => base(s) === base(name)]
  for (const hit of tiers) {
    const xs = chart.series.flatMap((s, i) => (hit(s) ? [i] : []))
    if (xs.length) return xs
  }
  return []
}
/** しきい値に書いた系列が、見出しの何番目の系列か(なければ -1)。候補が複数なら最初のもの(check が候補を知らせる) */
export const limitSeries = (chart: Pick<Chart, "series">, name: string): number => limitMatches(chart, name)[0] ?? -1
/** トレースの区間。start と ms はミリ秒(書き手が s・min で書いても読むときにミリ秒にそろえる)。depth は字下げ(2文字で1段) */
export type Span = BarColor & {
  name: string
  depth: number
  start: number
  ms: number
  slow: boolean
  /** 囲みの中の行(0 から)。check が知らせる行の番号に使う */ row?: number
}
/** row は囲みの中の行(0 から。check が知らせる行の番号に使う)。badTone は良し悪しの欄に書いたが読めなかった語 */
export type StatItem = { value: string; label: string; note: string; tone?: "good" | "bad" | "warn"; badTone?: string; row?: number }
const TREE_MARK = { "+": "new", "~": "modified", "-": "removed" } as const
const STAT_TONES = new Set(["good", "bad", "warn"])

/** 状態遷移図の、状態を持つ列の行「column: orders.status」。矢印のない行だけをこう読む(状態の名前が column でも遷移の行は読み違えない) */
const STATES_COLUMN = /^\s*column\s*:\s*(\S+)\s*$/

function parseStates(body: string[]) {
  const edges: StateEdge[] = []
  const bad: number[] = []
  let column: string | undefined
  body.forEach((l, i) => {
    if (!l.trim()) return
    const m = /^\s*(.+?)\s*-+>\s*(.+?)\s*(?::\s*(.*))?$/.exec(l)
    const c = m ? null : STATES_COLUMN.exec(l)
    if (m) edges.push({ from: m[1], to: m[2], label: m[3]?.trim() ?? "" })
    else if (c) column = c[1]
    else bad.push(i)
  })
  return { edges, bad, ...(column ? { column } : {}) }
}
/** 状態遷移図の始まり・終わりの印。「[*] -> 状態」が始まり(黒丸)、「状態 -> [*]」が終わり(二重丸)。Mermaid と同じ書き方 */
export const STATE_EDGE_MARK = "[*]"
/** 状態遷移図の状態の名前(書いた順。始まり・終わりの印は除く)。列の取りうる値と照らすのに使う */
export const stateNames = (edges: StateEdge[]) => [...new Set(edges.flatMap((e) => [e.from, e.to]))].filter((n) => n !== STATE_EDGE_MARK)
/**
 * 状態遷移図の状態のうち、処理の段(動作)に見える名前。状態は1つのものが取る名前(公開中・配信停止・Aで運用・Bは待機・再照合中)で、
 * 処理の段は何かをする文(画像をR2に保存・配置表で担当D1を引く・primaryから最新を読む)。見分けは、目的語の「を」か起点の「から」があるか、
 * 動詞の言い切り(う段のかなで終わる。「〜ている」は状態なので除く)で終わるか。きっかけ(「:」の後ろ)は動作で書くのが普通なので見ない
 */
const actionState = (name: string) => /を|から/.test(name) || (/[うくぐすつぬぶむる]$/.test(name) && !/[てで][いあ]る$/.test(name))
/**
 * 状態遷移図の流用を知らせるしきい値(処理の段に見える状態の割合)。手順図にすべき流れを状態遷移図で代用した実際の文書の8枚は 0.44〜0.83、
 * 同じ文書の正しい2枚(版の移り変わり・切替の段階)は 0 と 0.17(「新構成を照合」の1つ)、examples・カタログ・smoke の fixture の状態遷移図はどれも 0 だった。
 * 間の 1/3 にし、状態が3つ未満の小さな図と、動作に見える状態が1つだけの図は知らせない(1つの言い回しで決めつけない)
 */
const ACTION_STATE_SHARE = 1 / 3
/** 処理の段に見える状態の名前(知らせるほど多いときだけ。少なければ []) */
export function actionStates(edges: StateEdge[]): string[] {
  const names = stateNames(edges)
  const acts = names.filter(actionState)
  return names.length >= 3 && acts.length >= 2 && acts.length / names.length >= ACTION_STATE_SHARE ? acts : []
}

/** 字下げ(2 文字で 1 段)で入れ子を表す。名前が / で終われば フォルダ。名前の後ろの + ~ - は新規・変更・削除、その後ろは説明 */
function parseTree(body: string[]): TreeItem[] {
  const lines = body.filter((l) => l.trim())
  const base = Math.min(...lines.map((l) => l.length - l.trimStart().length))
  return lines.map((l) => {
    const depth = Math.floor((l.length - l.trimStart().length - base) / 2)
    const m = /^(\S+)(?:\s+([+~-])(?=\s|$))?\s*(.*)$/.exec(l.trim())!
    return { depth, name: m[1].replace(/\/$/, ""), dir: m[1].endsWith("/"), change: m[2] ? TREE_MARK[m[2] as keyof typeof TREE_MARK] : undefined, note: m[3] ?? "" }
  })
}

function parseStats(body: string[]): StatItem[] {
  return body.flatMap((l, row) => {
    if (!l.trim()) return []
    const [value = "", label = "", note = "", tone = ""] = l.split("|").map((x) => x.trim())
    return [{ value, label, note, tone: STAT_TONES.has(tone) ? (tone as StatItem["tone"]) : undefined, ...(tone && !STAT_TONES.has(tone) ? { badTone: tone } : {}), row }]
  })
}

/** グラフ・しきい値の数。桁区切り・全角の − と後ろの ms・s・% を外し、素の数の形(PLAIN_NUMBER)だけを読む */
const num = (t: string) => {
  const s = t
    .replace(/[,_\s]/g, "")
    .replace(/^−/, "-")
    .replace(/(ms|s|%)$/i, "")
  return PLAIN_NUMBER.test(s) ? Number(s) : null
}

/**
 * 時系列グラフの中身。1行目が見出し(「時刻 | 系列1 | 系列2」)、続く行が「時刻 | 値 | 値」。
 * 「= 値 | ラベル | 系列」はしきい値の横線(系列は省ける)、「@ 時刻 | 出来事」は出来事の縦線、
 * 「@ 開始..終了 | 文」は時間の範囲の網(出来事と同じ @ にしたのは、どちらも時刻に付ける注記で、書き手が範囲か点かを .. の有無だけで選べるように)。読めない行の番号は bad に返す
 */
function parseChart(body: string[], words: string[] = []): { chart: Chart; bad: number[]; badSide: number[]; wide: number[]; unknown: string[] } {
  const chart: Chart = {
    x: "",
    series: [],
    rows: [],
    limits: [],
    events: [],
    ranges: [],
    ...(words.includes("stacked") ? { stacked: true } : {}),
    ...(words.includes("waterfall") ? { waterfall: true } : {}),
  }
  const bad: number[] = []
  const badSide: number[] = []
  // 見出しの系列より多いセルのある行。多い分は描かれないので、系列の書き忘れか区切りの誤りとして知らせる
  const wide: number[] = []
  let head = false
  body.forEach((raw, k) => {
    const l = raw.trim()
    if (!l) return
    const cells = l
      .replace(/^[=@]\s*/, "")
      .split("|")
      .map((x) => x.trim())
    if (l.startsWith("=")) {
      const v = num(cells[0])
      if (v === null) bad.push(k)
      else {
        const side = cells[3] && hasKey(LIMIT_SIDES, cells[3]) ? LIMIT_SIDES[cells[3]] : undefined
        if (cells[3] && !side) badSide.push(k)
        chart.limits.push({ value: v, label: cells[1] ?? "", ...(cells[2] ? { series: cells[2] } : {}), ...(side ? { side } : {}) })
      }
    } else if (l.startsWith("@")) {
      const span = /^(.+?)\s*\.\.\s*(.+)$/.exec(cells[0])
      if (span) chart.ranges.push({ from: span[1], to: span[2], label: cells[1] ?? "" })
      else chart.events.push({ at: cells[0], label: cells[1] ?? "" })
    } else if (!head) {
      head = true
      chart.x = cells[0]
      chart.series = cells.slice(1)
    } else {
      // 値の後ろの「[下限..上限]」は信頼区間(A/B の結果など、点だけでは差が誤差の内か読めないため)
      const parts = chart.series.map((_, i) => /^(.*?)\s*\[\s*(.+?)\s*\.\.\s*(.+?)\s*\]$/.exec(cells[i + 1] ?? ""))
      const values = chart.series.map((_, i) => num(parts[i]?.[1] ?? cells[i + 1] ?? ""))
      const bands = parts.map((m): [number, number] | null => {
        const lo = m && num(m[2])
        const hi = m && num(m[3])
        return lo === null || hi === null || lo === undefined || hi === undefined ? null : [lo, hi]
      })
      // 空のセル(と「-」だけのセル)は「値がない」(線を切る。実績と見込みの続きなど)。それ以外で数として読めないセルは書き間違いなので知らせる
      const unread = chart.series.some((_, i) => values[i] === null && !/^[-–—―]?$/.test((cells[i + 1] ?? "").trim()))
      if (values.every((v) => v === null) || unread || parts.some((m, i) => m && !bands[i])) bad.push(k)
      else if (cells.length > chart.series.length + 1) wide.push(k)
      chart.rows.push({
        at: cells[0],
        values,
        ...(bands.some(Boolean) ? { bands } : {}),
        ...(chart.waterfall && /^[+\-−]/.test(cells[1] ?? "") ? { delta: true as const } : {}),
        k,
      })
    }
  })
  // 増減グラフの最初と最後の行は、符号を書いても地から立てる棒(開始と合計)
  if (chart.waterfall) for (const r of [chart.rows[0], chart.rows.at(-1)]) if (r) delete r.delta
  return { chart, bad, badSide, wide, unknown: words.filter((w) => !(CHART_WORDS as readonly string[]).includes(w)) }
}

/** 時間の長さをミリ秒で読む。単位がなければ ms。分単位の遅延を「420000」と書かせると桁を読み違えるので、s・min・h も書ける */
const DUR_UNIT: Record<string, number> = { us: 0.001, µs: 0.001, μs: 0.001, ms: 1, s: 1000, sec: 1000, 秒: 1000, min: 60000, 分: 60000, h: 3600000, 時間: 3600000 }
export function dur(t: string): number | null {
  const m = /^(-?[\d,_.]+)\s*(us|µs|μs|ms|sec|s|min|h|秒|分|時間)?$/i.exec(t.trim())
  if (!m) return null
  const v = Number(m[1].replace(/[,_]/g, ""))
  const ms = v * DUR_UNIT[(m[2] ?? "ms").toLowerCase()]
  return Number.isFinite(ms) ? ms : null
}

/** 区間の範囲を、書き手が書いた桁に近い単位で(ms のままだと分単位のバッチが 9000000 のように読めない) */
const spanRange = (s: Span) => {
  const u = s.start + s.ms >= 600000 ? (["min", 60000] as const) : s.start + s.ms >= 10000 ? (["s", 1000] as const) : (["ms", 1] as const)
  return `${+(s.start / u[1]).toFixed(1)}〜${+((s.start + s.ms) / u[1]).toFixed(1)}${u[0]}`
}

/** 時刻が重なっても親子は字下げで決まる。検査と時間の内訳で同じ区間を親として扱う。 */
export function traceParents(spans: Span[]) {
  const stack: number[] = []
  return spans.map((s, i) => {
    while (stack.length && spans[stack[stack.length - 1]].depth >= s.depth) stack.pop()
    const parent = stack.at(-1)
    stack.push(i)
    return parent
  })
}

export function traceOverflows(spans: Span[], parents = traceParents(spans)): { parent: Span; child: Span }[] {
  return parents.flatMap((index, i) => {
    if (index === undefined) return []
    const parent = spans[index],
      child = spans[i]
    // 長い区間の丸めは最大0.5ms許す。短い区間では固定の許容幅が区間自体より大きくならないよう、短い方の0.05%に抑える。
    const precision = Number.EPSILON * Math.max(Math.abs(parent.start), Math.abs(child.start), parent.ms, child.ms) * 2
    const tolerance = Math.max(precision, Math.min(0.5, Math.min(parent.ms, child.ms) * 0.0005))
    return child.start < parent.start - tolerance || child.start + child.ms > parent.start + parent.ms + tolerance ? [{ parent, child }] : []
  })
}

/** トレースの中身。「区間の名前 | 始まり | 長さ | slow」の行を、字下げで入れ子にする */
function parseTrace(body: string[]): { spans: Span[]; bad: number[] } {
  const spans: Span[] = []
  const bad: number[] = []
  body.forEach((raw, k) => {
    if (!raw.trim()) return
    const depth = Math.floor((raw.length - raw.trimStart().length) / 2)
    const cells = raw
      .trim()
      .split("|")
      .map((x) => x.trim())
    const color = takeBarColor(cells, 3)
    const [name = "", start = "", ms = "", flag = ""] = cells
    const s0 = dur(start)
    const d = dur(ms)
    if (s0 === null || d === null || d < 0 || !Number.isFinite(s0 + d)) return void bad.push(k)
    spans.push({ ...color, name, depth, start: s0, ms: d, slow: flag.toLowerCase() === "slow", row: k })
  })
  return { spans, bad }
}

/** 実行を意図した囲みだけを扱う。通常の tsx や vue は読み物のままにする。 */
export function liveFence(lang: string) {
  if (lang === "react-live") return { framework: "react", source: "tsx", label: "React" } as const
  if (lang === "vue-live") return { framework: "vue", source: "vue", label: "Vue" } as const
}

/** 文書のふつうのコードの囲みを色付けするときの、言語を表す仮のパス(CLI が文法を入れ、ビューアが同じパスで引く) */
export const fencePath = (lang: string) => `code.${liveFence(lang)?.source ?? lang.toLowerCase()}`

/**
 * unified diff の、変更前と変更後のコード(見出しの @@ 行を除き、行の頭の印を外す)。ビューアは左右それぞれをまとめて色付けし
 * (消した行と足した行を混ぜると文字列やコメントの範囲がずれる)、CLI は同じコードで要る文法を選ぶ
 */
export function diffSides(diff: string): [old: string[], now: string[]] {
  const raw = diff.replace(/\n$/, "").split("\n")
  const kind = (l: string) => (l.startsWith("@@") ? "@" : l[0] === "+" || l[0] === "-" ? l[0] : " ")
  const side = (k: string) => raw.filter((l) => kind(l) === " " || kind(l) === k).map((l) => l.slice(1))
  return [side("-"), side("+")]
}

/**
 * 文書の中でビューアが色付けするコード(色付けの言語を引くパスと中身)。差分は変更前・変更後のそれぞれ(diffSides)、コードの囲みはその中身。
 * 本文(blocks)の順に並べ、レビューのコードは後に置く。CLI は全ページで要る文法を選び、ビューアは開くページの分を本文を描く前にまとめて色付けに頼む
 */
export const highlightedCodes = (spec: Spec, blocks = specBlocks(spec)): { path: string; text: string }[] => {
  const sides = (code: { path: string; diff?: string }) => (code.diff ? diffSides(code.diff).map((side) => ({ path: code.path, text: side.join("\n") })) : [])
  // 本文にない言語でも、説明欄だけで使う文法を配信・書き出しの対象に含める。
  const details: DocBlock[] = []
  const collect = (fields: (Field | Column)[]) => {
    for (const f of fields) {
      if (f.details) details.push(...parseDoc(f.details))
      if (f.fields) collect(f.fields)
    }
  }
  for (const e of spec.endpoints) {
    collect(e.request)
    collect(e.fields)
    if (e.response) collect(e.response.fields)
    for (const error of e.errors) collect(error.headers)
  }
  for (const table of spec.data.tables) collect(table.columns)
  return [
    ...spec.endpoints.flatMap(({ response }) =>
      response?.union
        ? [
            { path: fencePath("ts"), text: unionType(response.union) },
            ...response.union.variants.map((v) => ({ path: fencePath("json"), text: JSON.stringify(v.example, null, 2) })),
          ]
        : [],
    ),
    ...allBlocks([...blocks, ...details]).flatMap((b) => (b.type === "diff" ? sides(b.code) : b.type === "code" && b.lang ? [{ path: fencePath(b.lang), text: b.text }] : [])),
    ...[...(spec.review?.focus ?? []), ...(spec.review?.items ?? [])].flatMap((r) => r.code.flatMap(sides)),
  ]
}

/** 囲みの開きの行(` が3つ以上と、後ろに言語・語) */
const FENCE = /^(`{3,})\s*(\S*)\s*(.*)$/
/**
 * 囲みの閉じの行か。CommonMark と同じく、開きと同じ数以上の ` だけの行(後ろに言語を書いた行は閉じではなく、中身の1行。
 * ```md の見本の中に書いた ```ts の行で外の囲みが閉じると、見本の残りが地の文として描かれる)
 */
export const isFenceClose = (line: string, fence: string) => {
  const m = /^(`{3,})\s*$/.exec(line)
  return !!m && m[1].length >= fence.length
}
/**
 * 中に置くつもりの囲みが、外の囲みと同じ数以上の ` で開かれている行の言語(なければ undefined)。
 * その囲みの閉じの行で外の囲みが閉じてしまうので、外側の ` を増やすよう案内する(前後の比較のように、中に囲みを置く部品で)
 */
const innerFenceClash = (body: string[], fence: string) => body.map((l) => FENCE.exec(l)).find((f) => f && f[2] && f[1].length >= fence.length)?.[2]

/**
 * ```compare の中身を左右に分ける行(---)の位置。中に置いた囲みの中の --- は区切りにしない(YAML の区切りなどがある)
 */
function compareSplit(body: string[]): number {
  let inner = ""
  for (let k = 0; k < body.length; k++) {
    const f = FENCE.exec(body[k])
    if (inner) {
      if (isFenceClose(body[k], inner)) inner = ""
    } else if (f) inner = f[1]
    else if (/^-{3,}\s*$/.test(body[k])) return k
  }
  return -1
}

/** 見本・スライド・比較一覧の項目の区切りの行「--- 名前」。名前のない --- は区切りにしない(中に置いた前後の比較や地の文の区切りの線を壊さないように) */
const SELECT_ITEM = /^-{3,}\s+(\S.*?)\s*$/

/**
 * ```select の中身を、「--- 名前」の行で項目に分けて読む。中に置いた囲みの中の行は区切りにしない。
 * lead は最初の区切りより前の中身(書き間違い。check が知らせる)。base は囲みの開きの行が文書の何行目か
 */
function parseSelect(
  body: string[],
  base: number,
  lang: string,
  heading: string,
): Pick<Extract<DocBlock, { type: "select" }>, "title" | "items" | "lead" | "presentation" | "overview" | "handout" | "columns"> {
  const [title, ...columns] = lang === "directory" ? heading.split("|").map((x) => x.trim()) : [heading.trim()]
  const cuts: { at: number; name: string }[] = []
  let inner = ""
  body.forEach((l, k) => {
    const f = FENCE.exec(l)
    if (inner) {
      if (isFenceClose(l, inner)) inner = ""
    } else if (f) inner = f[1]
    else {
      const m = SELECT_ITEM.exec(l)
      if (m) cuts.push({ at: k, name: m[1] })
    }
  })
  const items = cuts.map((c, n): SelectItem => {
    const lines = body.slice(c.at + 1, cuts[n + 1]?.at ?? body.length)
    const line = base + c.at + 1
    const [name, ...values] = lang === "directory" ? c.name.split("|").map((x) => x.trim()) : [c.name]
    let offset = 0
    const meta: Pick<SelectItem, "notes" | "layout" | "chapter" | "subtitle" | "detail" | "takeaway"> = {}
    if (lang === "deck") {
      for (let i = 0; i < lines.length; i++) {
        const row = lines[i].trim()
        if (!row) continue
        const layout = slideLayouts.find((name) => row === "layout " + name)
        if (layout) meta.layout = layout
        else if (row.startsWith("chapter ")) meta.chapter = row.slice(8).trim()
        else if (row.startsWith("subtitle ")) meta.subtitle = row.slice(9).trim()
        else if (row.startsWith("takeaway ")) meta.takeaway = row.slice(9).trim()
        else if (row.startsWith("detail ")) meta.detail = [meta.detail, row.slice(7).trim()].filter(Boolean).join("\n")
        else if (row.startsWith("notes ")) meta.notes = [meta.notes, row.slice(6)].filter(Boolean).join("\n")
        else break
        offset = i + 1
      }
      lines.splice(0, offset)
    }
    const mid = lang === "deck" ? compareSplit(lines) : -1
    const parts = parseDoc((mid < 0 ? lines : lines.slice(0, mid)).join("\n"), line + offset)
    if (mid >= 0) return { name, line, ...meta, split: parts.length, parts: [...parts, ...parseDoc(lines.slice(mid + 1).join("\n"), line + offset + mid + 1)] }
    return { name, line, ...meta, parts, ...(lang === "directory" ? { values } : {}) }
  })
  const presentation = lang === "directory" || lang === "deck" ? lang : undefined
  const intro = body.slice(0, cuts[0]?.at ?? body.length)
  let lead = intro.join("\n")
  // 表示・検索・画像保存でページ番号が一致するよう、目次も一枚として扱う。
  if (lang === "deck" && items.filter((x) => x.chapter).length >= 2 && !items.some((x) => x.name === "目次")) {
    const notes = intro.flatMap((row) => (row.trim().startsWith("notes ") ? [row.trim().slice(6)] : [])).join("\n")
    if (notes) lead = intro.filter((row) => !row.trim().startsWith("notes ")).join("\n")
    items.splice(
      items.findIndex((x) => x.chapter),
      0,
      { name: "目次", contents: true, ...(notes && { notes }), line: base, parts: [] },
    )
  }
  const handout = lang === "deck" && /^handout$/m.test(lead)
  if (handout) lead = lead.replace(/^handout$/m, "")
  const overview = lang === "deck" && lead.trim() === "overview"
  return {
    title,
    items,
    ...(handout ? { handout: true } : {}),
    ...(overview ? { overview: true, lead: "" } : { lead }),
    ...(presentation ? { presentation } : {}),
    ...(lang === "directory" ? { columns } : {}),
  }
}

/** 注釈の行「x y | 注釈」「x y 幅 高さ | 注釈」。数は % で、% の字は付けても付けなくてもよい */
const IMAGE_NOTE_LINE = /^\s*(-?[\d.]+)%?\s+(-?[\d.]+)%?(?:\s+(-?[\d.]+)%?\s+(-?[\d.]+)%?)?(?:\s+([^\s|\d.-][^\s|]*))?\s*\|\s*(.*?)\s*$/

/**
 * ```image の中身。最初の空でない行が画像(![説明](パス))、残りが注釈の行。読めない行は bad(文書の行番号)に集める。
 * base は囲みの開きの行が文書の何行目か
 */
function parseImageNotes(body: string[], base: number): { alt: string; path: string; notes: ImageNote[]; bad: number[] } {
  const first = body.findIndex((l) => l.trim())
  const image = first < 0 ? null : IMAGE_LINE.exec(body[first])
  const notes: ImageNote[] = []
  const bad: number[] = []
  body.forEach((l, k) => {
    if (k === first && image) return
    if (!l.trim()) return
    const m = IMAGE_NOTE_LINE.exec(l)
    // 字下げした行は、すぐ上の注釈の続き(改行して同じ吹き出しに書く)
    if (!m && /^\s/.test(l) && notes.length) return void (notes[notes.length - 1].text = [notes[notes.length - 1].text, l.trim()].filter(Boolean).join("\n"))
    if (!m) return bad.push(base + k + 1)
    const [x, y, w, h] = [m[1], m[2], m[3], m[4]].map((v) => (v === undefined ? undefined : Number(v)))
    notes.push({ x: x!, y: y!, ...(w !== undefined && h !== undefined ? { w, h } : {}), ...(m[5] ? { tone: m[5] } : {}), text: m[6], line: base + k + 1 })
  })
  return { alt: image?.[1].trim() ?? "", path: image?.[2].trim() ?? "", notes, bad }
}

/** base は、md が文書の何行目の後ろから始まるか(前後の比較の左右のように、文書の一部を読むときの行の番号のずれ) */
export function parseDoc(md: string, base = 0): DocBlock[] {
  const out: DocBlock[] = []
  const lines = md.split("\n")
  let text: string[] = []
  let start = base + 1
  const flush = () => {
    if (text.join("").trim()) out.push({ type: "md", text: text.join("\n"), line: start })
    text = []
  }
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i])
    if (!open) {
      if (!text.length) start = base + i + 1
      text.push(lines[i])
      continue
    }
    flush()
    const [, fence, lang, rest] = open
    const body: string[] = []
    let j = i + 1
    for (; j < lines.length && !isFenceClose(lines[j], fence); j++) body.push(lines[j])
    const unclosed = j >= lines.length
    const index = out.length
    const line = base + i + 1
    const words = rest.split(/[\s,]+/).filter(Boolean)
    // 書き手は ID か種類の名前を書くだけ。どの部品で見せるかは、ID の種類から devview が決める(embedGroups)
    if (lang === "devview")
      out.push(
        body.join("").trim()
          ? { type: "arch", ids: words, inline: body.join("\n"), line }
          : words.length === 1 && words[0] === "components"
            ? { type: "arch", ids: [], line }
            : words.length === 1 && words[0] === "tables"
              ? { type: "er", ids: [], line }
              : words.length === 1 && words[0] === "assumptions"
                ? { type: "assumptions", line }
                : words.length === 1 && hasKey(LIST_KINDS, words[0])
                  ? { type: "list", what: words[0], line }
                  : { type: "embed", ids: words, line },
      )
    else if (lang === "preview") out.push({ type: "preview", url: rest.trim(), title: body[0]?.trim() ?? "", description: body.slice(1).join(" ").trim(), line })
    else if (lang === "flowchart") out.push(parseFlowchart(body, words, line))
    else if (lang === "progress") out.push(parseProgress(body, words, line))
    else if (lang === "calendar") out.push(parseCalendar(body, words, line))
    else if (lang === "timeline")
      out.push({
        type: "timeline",
        line,
        // 「時刻 | 出来事」か「時刻 出来事」(最初の空白まで)。日付と時刻を空白で並べたいときは | で区切る(| の前後の空白は要らない)。
        // 「時刻 | 段階 | 出来事」と3つに分けたときは、真ん中を段階の札にする(障害の振り返りで検知・対処・復旧の区切りを見せる)
        // `コード` の中の |(シェルのパイプなど)は区切りにしない
        items: body.flatMap((l, row): TimelineItem[] => {
          if (!l.trim()) return []
          const masked = maskInlineCode(l)
          const a = masked.indexOf("|")
          if (a < 0) {
            const m = /^\s*(\S+)\s+(.*)$/.exec(l)
            return [m ? { at: m[1], text: m[2], row } : { at: "", text: l.trim(), row }]
          }
          const b = masked.indexOf("|", a + 1)
          const at = l.slice(0, a).trim()
          const phase = b < 0 ? "" : l.slice(a + 1, b).trim()
          return [phase ? { at, phase, text: l.slice(b + 1).trim(), row } : { at, text: l.slice(b < 0 ? a + 1 : b + 1).trim(), row }]
        }),
      })
    else if (lang === "states") out.push({ type: "states", line, ...parseStates(body) })
    else if (lang === "tree") out.push({ type: "tree", line, items: parseTree(body) })
    else if (lang === "stats") out.push({ type: "stats", line, items: parseStats(body) })
    else if (lang === "chart") out.push({ type: "chart", line, ...parseChart(body, words) })
    else if (lang === "trace") out.push({ type: "trace", line, ...parseTrace(body) })
    else if (isFigureLang(lang)) out.push({ type: "figure", line, ...parseFigure(lang, body, words) })
    else if (lang === "compare") {
      const heads = rest.split("|").map((x) => x.trim())
      const at = compareSplit(body)
      const sides = at < 0 ? [body.join("\n"), ""] : [body.slice(0, at).join("\n"), body.slice(at + 1).join("\n")]
      const closedBy = innerFenceClash(body, fence)
      out.push({
        type: "compare",
        line,
        condition: heads.length === 3 ? heads[2] : "",
        heads: [heads[0] || "", heads[1] || ""],
        sides,
        parts: [parseDoc(sides[0], line), parseDoc(sides[1], line + at + 1)],
        ...(closedBy ? { closedBy } : {}),
      })
    } else if (lang === "select" || lang === "deck" || lang === "directory") {
      const closedBy = innerFenceClash(body, fence)
      out.push({ type: "select", line, ...parseSelect(body, line, lang, rest), ...(closedBy ? { closedBy } : {}) })
    } else if (lang === "image") out.push({ type: "image-notes", line, ...parseImageNotes(body, line) })
    else if (isLaneLang(lang)) out.push(parseLane(lang, body, words, line))
    else if (lang === "diff" && words[0]) {
      const m = /^(.+?)(?::(\d+))?$/.exec(words[0])!
      out.push({ type: "diff", code: { path: m[1], line: m[2] ? Number(m[2]) : undefined, diff: body.join("\n") }, line })
    } else {
      const range = /^\{(\d+)(?:-(\d+))?\}$/.exec(rest.trim())
      out.push({ type: "code", lang, text: body.join("\n"), line, ...(range ? { highlight: [Number(range[1]), Number(range[2] ?? range[1])] as [number, number] } : {}) })
    }
    if (unclosed) out[index].unclosed = true
    i = j
  }
  flush()
  return out
}

/** 文書のブロックと、前後の比較の左右・見本・スライド・比較一覧の項目の中に置いたブロック(中の囲みも、文書に直接置いたものと同じに確かめ、同じに数える) */
export const allBlocks = (blocks: DocBlock[]): DocBlock[] =>
  blocks.flatMap((b) => (b.type === "compare" ? [b, ...allBlocks(b.parts.flat())] : b.type === "select" ? [b, ...allBlocks(b.items.flatMap((x) => x.parts))] : [b]))
/**
 * 画像(スクリーンショット)の行。1行が丸ごと ![説明](パス) のときだけ画像にする(文の途中の ![ ] は文字のまま)。
 * ビューア(本文の描画)と check・CLI(埋め込み)が同じ規則で見分ける。別々に決めると、check が通した行がビューアで文字のまま出る
 */
export const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(\s*<?([^<>)]*?)>?\s*\)\s*$/
/** 埋め込める画像の種類。スクリーンショットの形式だけ(SVG はスクリプトを含められ、寸法も読みにくいので外す) */
export const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" }

/**
 * 表のセルの画像。セルの中身が丸ごと ![説明](パス) のときだけ画像にする(1行の画像と同じ規則。セルは前後の空白を落としてある)。
 * 画像を並べて見せる表(画面ごと・端末ごとのスクリーンショット)のため。文と混ぜたセルは、文の幅で画像が縮んで読めなくなるので画像にしない(cellImageProblem)
 */
export const cellImage = (cell: string): { alt: string; path: string } | undefined => {
  const m = IMAGE_LINE.exec(cell)
  return m ? { alt: m[1].trim(), path: m[2].trim() } : undefined
}

/** 画像にならない表のセルの ![ ](ここにだけ書いた理由は、セルでは書き手が画像を並べるつもりで書くので、文字のまま出ると気づけない)。コードの中の ![ ] は書き方の例なので見ない */
export function cellImageProblem(cell: string): string | undefined {
  if (cellImage(cell)) return
  const n = stripInlineCode(cell).match(/!\[[^\]]*\]\(/g)?.length ?? 0
  if (n)
    return n > 1
      ? "表の1つのセルに画像が2枚以上あります。画像は1つのセルに1枚にして、並べたい画像は隣の列に分けてください"
      : "表のセルの画像は、セルに ![説明](パス) だけを書いてください。文と混ぜると画像になりません(説明の文は隣の列か見出しに書きます)"
}

/**
 * 文書の地の文の行。注記(> [!NOTE] など)の中の行は、頭の > を落とす(ビューアは注記の中身を > を外した行として描き、画像や表も出す。
 * check と埋め込みが > の付いたまま見ると、注記の中の画像が確かめも埋め込みもされずに消える)
 */
const docLines = (b: Extract<DocBlock, { type: "md" }>) => b.text.split("\n").map((l) => l.replace(/^>\s?/, ""))

/**
 * 文書の表(続けて書いた表の行のまとまり)ごとの、行(区切りの行を除く)とその行番号。行のセルは tableCells で読む。
 * 注記の中の表も docLines で > を落として読む(表の画像・合計の確かめが、注記の中の表を見落とさないように)
 */
const docTables = (b: Extract<DocBlock, { type: "md" }>) => {
  const out: { line: number; rows: { cells: string[]; line: number }[] }[] = []
  docLines(b).forEach((l, k, ls) => {
    if (!TABLE_ROW.test(l)) return
    if (!TABLE_ROW.test(ls[k - 1] ?? "")) out.push({ line: b.line + k, rows: [] })
    if (!TABLE_RULE.test(l)) out.at(-1)!.rows.push({ cells: tableCells(l), line: b.line + k })
  })
  return out
}
const docTableRows = (b: Extract<DocBlock, { type: "md" }>) => docTables(b).flatMap((t) => t.rows)

/** 文書の画像の行と、表のセルの画像(前後の比較の左右の中も)。path は書いたままの文字(埋め込んだ画像を引く鍵) */
export function docImages(blocks: DocBlock[]): { alt: string; path: string; line: number }[] {
  return allBlocks(blocks).flatMap((b) =>
    b.type === "image-notes"
      ? b.path
        ? [{ alt: b.alt, path: b.path, line: b.line + 1 }]
        : []
      : b.type === "md"
        ? [
            ...docLines(b).flatMap((l, k) => {
              const m = IMAGE_LINE.exec(l)
              return m ? [{ alt: m[1].trim(), path: m[2].trim(), line: b.line + k }] : []
            }),
            ...docTableRows(b).flatMap((r) =>
              r.cells.flatMap((c) => {
                const image = cellImage(c)
                return image ? [{ ...image, line: r.line }] : []
              }),
            ),
          ].sort((x, y) => x.line - y.line)
        : [],
  )
}

/** 表のセルの、画像にならない ![ ] の誤り(行番号つき) */
export const cellImageProblems = (blocks: DocBlock[]) =>
  allBlocks(blocks).flatMap((b) =>
    b.type === "md"
      ? docTableRows(b).flatMap((r) =>
          r.cells.flatMap((c) => {
            const message = cellImageProblem(c)
            return message ? [{ line: r.line, message }] : []
          }),
        )
      : [],
  )

/**
 * 表の区切りの行(2行目)に書いた列の揃え。Markdown と同じく :--- は左、:---: は中央、---: は右。: のない列は undefined(ビューアが中身から決める)
 */
export type TableAlign = "left" | "center" | "right" | undefined
export const tableAligns = (rule: string): TableAlign[] =>
  tableCells(rule).map((c) => (c.startsWith(":") && c.endsWith(":") && c.length > 1 ? "center" : c.startsWith(":") ? "left" : c.endsWith(":") ? "right" : undefined))

/**
 * 画像の行の、ファイルを読まずにわかる誤り。文書の HTML は1枚で完結させ、外の URL は読めない(claude.ai のサンドボックスの枠も外を読まない)。
 * 文書のフォルダの外は、秘密のファイルを誤って埋め込まないよう指させない
 */
export function imageProblem(x: { alt: string; path: string }): string | undefined {
  if (!x.alt)
    return `画像 ${x.path || "(パスなし)"} に説明がありません。![画面の何を見せるか](パス) のように、読み上げに使う説明を書いてください(1行の画像ではキャプションにもなります)`
  if (/^[a-z][a-z0-9+.-]*:/i.test(x.path))
    return `画像 ${x.path} は URL です。文書は1枚の HTML で完結させ、外の URL は読みません。画像を文書のフォルダに保存し、文書からの相対パスで貼ってください`
  if (!x.path) return `画像「${x.alt}」のパスがありません。文書からの相対パスを書いてください`
  if (/^[/\\~]/.test(x.path) || x.path.split(/[/\\]/).includes(".."))
    return `画像 ${x.path} が文書のフォルダの外を指しています。秘密のファイルを誤って埋め込まないよう、文書と同じフォルダか、その下に置いて相対パスで貼ってください`
  const ext = /\.[^./\\]+$/.exec(x.path)?.[0].toLowerCase() ?? ""
  if (!hasKey(IMAGE_TYPES, ext)) return `画像 ${x.path} は貼れない形式です。${Object.keys(IMAGE_TYPES).join("・")} のどれかにしてください`
}

/*
 * 文書の見出しと、その送り先の名前(id)。ビューア(本文の見出し・目次・# のリンク)と check(リンクの行き先の確かめ)が同じ規則で決める
 * (別々に決めると、check が通したリンクがビューアで動かない、またはその逆が起きる)
 */
const HEADING = /^(#{1,6})\s+(.*)$/
/** 見出しの文字。リンク・強調・コード・チップの記号を落とす(チップは ID のまま残す。画面ではチップが名前で出るが、送り先はこの文字で決める) */
export const headingsOf = (text: string) =>
  text.split("\n").flatMap((l) => {
    const m = HEADING.exec(l.trimEnd())
    return m ? [{ level: m[1].length, text: m[2].replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1").replace(/\*\*|`|\[\[|\]\]/g, "") }] : []
  })

/** 見出しの送り先の名前(id)の素。GitHub と同じく、英字は小文字、空白は -、記号は落とす。日本語はそのまま残す(「## 手順 A」→「手順-a」) */
export const slug = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-")

/** 見出しの文字どうしを、空白・記号・大文字小文字を無視して比べるための形(リンクに「#手順A」と書いても「手順 A」へ飛べるように) */
export const looseHeading = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

/** 見出しより前に置いた未決事項の部品の前に、ビューアが足す見出し */
export const QUESTIONS_HEAD = "決めてほしいこと"
/** 前提の置き場所を書かなかった文書の終わりに、ビューアが足す節の見出し */
export const ASSUMPTIONS_HEAD = "前提"

/**
 * 最初の見出しより前に置いた未決事項の部品(```devview Q-1 や ```devview questions)のブロックの番号。なければ -1。
 * 文書の冒頭で「決めてほしいこと」を先に見せる書き方はよくあるが、見出しがないと目次から辿れないので、目次に項目を足す。
 * 見出しの下に置いた部品は、その見出しから辿れるので足さない
 */
export function headlessQuestions(spec: Pick<Spec, "questions">, blocks: DocBlock[]): number {
  const ids = new Set(spec.questions.map((q) => q.id))
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (b.type === "md" && headingsOf(b.text).length) return -1
    if ((b.type === "embed" && b.ids.some((id) => ids.has(id))) || (b.type === "list" && b.what === "questions")) return i
  }
  return -1
}

/**
 * ビューアが自動で足す節。questions は見出しを足す未決事項のブロックの番号(なければ -1)、end は文書の終わりに前提の節を足すか
 * (データに前提があり、書き手が置き場所 ```devview assumptions を選ばなかったとき)。
 * 本文の描画と目次と check のリンクの確かめが、すべてこれで決める(別々に決めると、目次にあって本文にない見出しや、その逆ができる)
 */
export function autoSections(spec: Pick<Spec, "questions" | "assumptions">, blocks: DocBlock[], endAllowed = true) {
  return { questions: headlessQuestions(spec, blocks), end: endAllowed && spec.assumptions.length > 0 && !blocks.some((b) => b.type === "assumptions") }
}

/** 見出しの id にしない名前(ビューアが使う要素の id とぶつかると、その要素を見失う) */
const RESERVED_HEAD_IDS = ["root"]

// 目次の最小幅 13rem から最深段の余白 3rem を引いた 10rem を基準にする。
// 実際の幅は字体によるため、書き出しを止めず執筆時の警告とする。
const tocLimit = 10
const glyphs = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null
function longNavLabel(text: string) {
  let width = 0
  for (const glyph of glyphs?.segment(text) ?? text) {
    width += /^[ -~｡-ﾟ]$/.test(typeof glyph === "string" ? glyph : glyph.segment) ? 1 : 2
    if (width > tocLimit * 2) return true
  }
  return false
}
export const inToc = (h: DocHeading) => h.level <= 3

export type DocHeading = { level: number; text: string; id: string; block: number | "end" }

/**
 * 文書の見出し(ビューアが自動で足す節の見出しも含む)と id。id は文書の中で一意にする(同じ見出しが2つ目からは -2・-3 を付ける)。
 * taken(要素の ID・注目点の ID)とも重ねない。# の行き先は要素を先に探すので、「## API」の id が api だと見出しではなく api の部品へ送ってしまう
 */
export function docHeadings(spec: Pick<Spec, "questions" | "assumptions">, blocks: DocBlock[], taken: Iterable<string>, endAllowed = true): DocHeading[] {
  const auto = autoSections(spec, blocks, endAllowed)
  const raw = [
    ...blocks.flatMap((b, i) => [
      ...(i === auto.questions ? [{ level: 2, text: QUESTIONS_HEAD, block: i }] : []),
      ...(b.type === "md" ? headingsOf(b.text).map((h) => ({ ...h, block: i })) : []),
    ]),
    ...(auto.end ? [{ level: 2, text: ASSUMPTIONS_HEAD, block: "end" as const }] : []),
  ]
  const used = new Set([...RESERVED_HEAD_IDS, ...taken])
  return raw.map((h) => {
    const base = slug(h.text) || "section"
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    return { ...h, id }
  })
}

/**
 * リンクの行き先(# の後ろ)に当たる見出し。id がそのまま合うもの、書いた文字を id と同じ規則にしたものが合うもの、
 * 空白・記号を無視して見出しの文字が合うものの順に探す(書き手は見出しの文字をそのまま書きがちなので、どれでも飛べるようにする)
 */
export function matchHeading<T extends { id: string; text: string }>(heads: T[], target: string): T | undefined {
  return heads.find((h) => h.id === target) ?? heads.find((h) => h.id === slug(target)) ?? heads.find((h) => looseHeading(h.text) === looseHeading(target))
}

/* ---------- ページ ---------- */

/**
 * 文書の1つのページ。1つの文書は、データ1つ(<id>.json)とページいくつか。最初のページは <id>.md(id は "")、
 * ほかのページは <id>.<page>.md(id は <page>)。ID の名前の範囲は文書に1つで、ページごとに持つのは見出しの id だけ
 */
export type DocPage = { id: string; title: string; doc: string }
/** ページの名前(<id>.<page>.md の <page>)。英小文字の短いスラッグ */
export const PAGE_ID = /^[a-z][a-z0-9-]*$/
/**
 * 全ページを1つの並びにして確かめるときの、ページごとの行の番号のずらし幅。k 番目のページの N 行目は k * PAGE_LINES + N として数え、
 * 知らせるときにそのページのファイルの行に戻す(確かめの文の「文書 N 行目」を、どのファイルの何行目かに直す)
 */
export const PAGE_LINES = 1_000_000
export const docPages = (spec: Pick<Spec, "feature" | "doc" | "pages">): DocPage[] => [{ id: "", title: spec.feature.title, doc: spec.doc ?? "" }, ...(spec.pages ?? [])]
/** ページのファイルの名前 */
export const pageFile = (docId: string, page: string) => (page ? `${docId}.${page}.md` : `${docId}.md`)
/** ページごとのブロック。行の番号はページごとに PAGE_LINES ずつずらす(最初のページはそのまま) */
export const pagesBlocks = (spec: Pick<Spec, "feature" | "doc" | "pages">): DocBlock[][] => docPages(spec).map((p, i) => parseDoc(p.doc, i * PAGE_LINES))
/** 全ページのブロック(文書に出てくる要素・画像・差分など、ページをまたいで数えるもの) */
export const specBlocks = (spec: Pick<Spec, "feature" | "doc" | "pages">): DocBlock[] => pagesBlocks(spec).flat()

/**
 * リンクの行き先がこの文書のページなら、そのページの id("" は最初のページ)と # の後ろ。書き方は普通の Markdown の相対リンク
 * `[文](<id>.api.md)`・`[文](<id>.api.md#E-2)`(頭の ./ も読む)。この文書のページでなければ undefined(ほかの .md へのリンクは今までどおり文字のまま)
 */
export function pageLink(docId: string, href: string): { page: string; hash?: string } | undefined {
  const m = /^(?:\.\/)?([^/#?]+)\.md(?:#(.*))?$/.exec(href)
  if (!m) return undefined
  let hash: string | undefined = m[2]
  try {
    hash = hash === undefined ? undefined : decodeURIComponent(hash)
  } catch {
    /* 手で書いた不正なエンコードはそのまま */
  }
  if (m[1] === docId) return { page: "", hash: hash || undefined }
  if (!m[1].startsWith(`${docId}.`)) return undefined
  return { page: m[1].slice(docId.length + 1), hash: hash || undefined }
}

// 本文と進捗の状況欄は同じインライン書式で描く。過去の記録も元の行番号で検査する。
function inlineRows(b: DocBlock) {
  if (b.type === "md") return b.text.split("\n").map((text, k) => ({ text, line: b.line + k }))
  if (b.type === "progress") return b.items.flatMap((item) => item.updates.map((u) => ({ text: u.detail, line: u.line })))
  return []
}

/** リンクの行き先と文書上の行。本文だけは画像と画像を包むリンクを imageProblem で別に検査する。 */
export function docLinks(blocks: DocBlock[]): { href: string; line: number }[] {
  return allBlocks(blocks).flatMap((b) => {
    if (b.type === "calendar") return b.events.flatMap((e) => (e.href ? [{ href: e.href, line: e.line }] : []))
    const pattern = b.type === "md" ? /(?<!!)\[(?!!)[^\]]+\]\(([^)\s]+)\)/g : /\[[^\]]*\]\(([^)\s]+)\)/g
    return inlineRows(b).flatMap(({ text, line }) => [...stripInlineCode(text).matchAll(pattern)].map((m) => ({ href: m[1], line })))
  })
}

type Comp = Spec["components"][number]
type CompSet = Pick<Spec, "components" | "connections" | "zones">

/** コンポーネントの親のたどり(近い順。自分は入れない)。ない親と輪の所で止まる */
export function componentAncestors(comps: Map<string, Comp>, id: string): string[] {
  const out: string[] = []
  for (let p = comps.get(id)?.parent; p && comps.has(p) && p !== id && !out.includes(p); p = comps.get(p)?.parent) out.push(p)
  return out
}

/** 子を持つコンポーネントの id */
export const parentIds = (spec: Pick<Spec, "components">): Set<string> => {
  const ids = new Set(spec.components.map((c) => c.id))
  return new Set(spec.components.flatMap((c) => (c.parent && ids.has(c.parent) && c.parent !== c.id ? [c.parent] : [])))
}

/**
 * 親(parent)のある構成図で、1つの図に描くもの。
 * - 全体の図(drill なし): いちばん外のコンポーネントだけを描き、子は親の箱に畳む。子のつながりは親どうしの線にまとめ、2本以上まとまった線は「N本」の札にする
 *   (ラベルは降りた先の図で見せる)。親の中だけのつながりは描かない
 * - 中身の図(```devview <親> の1つだけ): その親の子と、子とつながる外の相手(相手の側も、親と並ぶ所まで畳む)を描く
 * 強調(highlight)は、畳んだ子なら親を強調する。parent を書いたコンポーネントがなければ undefined(今までどおりデータのまま描く)
 * 変更の区分(change)は畳んでも消さない。子に変更(新規・変更・削除)があれば、change のない親は「変更あり」にし、
 * まとめた線の区分が揃わなければ「変更あり」にする(段階の図で子を足した・消した段階が、畳んだ全体の図で何も変わらないように見えないように)
 */
export type ArchView = CompSet & { highlight: string[]; drill?: string }
export function archView(spec: CompSet, ids: string[]): ArchView | undefined {
  const parents = parentIds(spec)
  if (!parents.size) return undefined
  const comps = new Map(spec.components.map((c) => [c.id, c]))
  const drill = ids.length === 1 && parents.has(ids[0]) ? ids[0] : undefined
  const outer = drill ? [drill, ...componentAncestors(comps, drill)] : []
  /** その図で id が描かれる箱。中身の図の外の相手は、親と並ぶ所(親の祖先の子)まで畳む */
  const shown = (id: string): { at: string; inside: boolean } | undefined => {
    if (!comps.has(id)) return undefined
    const chain = [id, ...componentAncestors(comps, id)]
    const top = (c: string) => {
      const p = comps.get(c)!.parent
      return !p || !comps.has(p) || p === c
    }
    if (!drill) return { at: chain.find(top) ?? chain.at(-1)!, inside: true }
    const k = chain.findIndex((c) => comps.get(c)!.parent === drill)
    if (k >= 0) return { at: chain[k], inside: true }
    if (chain.includes(drill)) return undefined
    const at = chain.find((c) => top(c) || outer.includes(comps.get(c)!.parent!))
    return at && !outer.includes(at) ? { at, inside: false } : undefined
  }
  const groups = new Map<string, Spec["connections"]>()
  for (const k of spec.connections) {
    const a = shown(k.from)
    const b = shown(k.to)
    if (!a || !b || a.at === b.at || (!a.inside && !b.inside)) continue
    const key = `${a.at}\n${b.at}`
    groups.set(key, [...(groups.get(key) ?? []), { ...k, from: a.at, to: b.at }])
  }
  const connections = [...groups.values()].map((ks) => {
    if (ks.length === 1) return ks[0]
    const same = <T>(f: (k: (typeof ks)[number]) => T) => (ks.every((k) => f(k) === f(ks[0])) ? f(ks[0]) : undefined)
    const change = same((k) => k.change) ?? (ks.some((k) => k.change) ? ("modified" as const) : undefined)
    return { from: ks[0].from, to: ks[0].to, label: `${ks.length}本`, async: same((k) => k.async), both: ks.some((k) => k.both) || undefined, change }
  })
  const linked = new Set(connections.flatMap((k) => [k.from, k.to]))
  /** 畳んだ子(その箱に描かれ、箱そのものではないコンポーネント)のどれかに変更があるか */
  const folded = new Set(spec.components.flatMap((c) => (c.change && shown(c.id) && shown(c.id)!.at !== c.id ? [shown(c.id)!.at] : [])))
  const components = spec.components
    .filter((c) => {
      const s = shown(c.id)
      return s?.at === c.id && (s.inside || linked.has(c.id))
    })
    .map((c) => (!c.change && folded.has(c.id) ? { ...c, change: "modified" as const } : c))
  const used = new Set(components.flatMap((c) => zonesOf(spec, c.zone)))
  const highlight = drill ? [] : [...new Set(ids.flatMap((id) => (comps.has(id) ? [shown(id)!.at] : [id])))]
  return { components, connections, zones: spec.zones.filter((z) => used.has(z.id)), highlight, drill }
}

/** データの構成図を描くブロックなら、そこに並べたコンポーネント・ゾーンの ID(全体の図は [])。その場で書いた構成図とほかのブロックは undefined */
export function archIdsOf(spec: Spec, b: DocBlock): string[] | undefined {
  if (b.type === "arch") return b.inline === undefined ? b.ids : undefined
  if (b.type !== "embed") return undefined
  return embedGroups(spec, b.ids).find((g) => g.kind === "arch")?.ids
}

/** ページごとに、そのページの図に描かれるコンポーネント・ゾーン(畳んだ子は数えない)と、置いた要素(カード・図・一覧)。チップで別のページの要素へ移るのと、check に使う */
export function pagePlacements(spec: Spec): { page: string; drawn: Set<string>; placed: Set<string> }[] {
  const comps = new Set([...spec.components.map((c) => c.id), ...spec.zones.map((z) => z.id)])
  return pagesBlocks(spec).map((bl, i) => {
    const drawn = new Set<string>()
    for (const b of allBlocks(bl)) {
      const ids = archIdsOf(spec, b)
      if (!ids) continue
      const v = archView(spec, ids)
      ;(v ? [...v.components.map((c) => c.id), ...v.zones.map((z) => z.id)] : ids.length ? ids : [...comps]).forEach((id) => drawn.add(id))
    }
    const placed = new Set([...docMentions(spec, bl, false)].filter((id) => !comps.has(id)))
    return { page: docPages(spec)[i].id, drawn, placed }
  })
}

/** 親の中身の図(```devview <親>)を置いたページ。親の id → ページの id(最初に置いたページ) */
export function drillPages(spec: Spec): Map<string, string> {
  const parents = parentIds(spec)
  const out = new Map<string, string>()
  if (!parents.size) return out
  pagesBlocks(spec).forEach((bl, i) => {
    for (const b of allBlocks(bl)) {
      const ids = archIdsOf(spec, b)
      if (ids?.length === 1 && parents.has(ids[0]) && !out.has(ids[0])) out.set(ids[0], docPages(spec)[i].id)
    }
  })
  return out
}

/**
 * ページのつながり(リンクと、降りる印)。目次で親の直後に子を並べた順(たどれないページは後ろに)と、たどれないページ、
 * 各ページの上のページ(そのページを最初に見つけたページ。最初のページから一番近い道筋になる。パンくずの道筋に使う。たどれないページは最初のページの下に置く)
 */
export function pageOrder(spec: Spec) {
  const pages = docPages(spec)
  const ids = new Set(pages.map((p) => p.id))
  const blocks = pagesBlocks(spec)
  const drills = drillPages(spec)
  const parents = parentIds(spec)
  const places = pagePlacements(spec)
  // 明示したページとカードのリンクも、本文リンクと同じように続きのページへ導く。
  const declared = spec.layout?.pages ?? []
  const next = (k: number) => [
    ...(k === 0 ? declared.filter((p) => ids.has(p.key)).map((p) => p.key) : []),
    ...(declared.find((p) => p.key === pages[k].id)?.sections ?? (k === 0 ? spec.layout?.sections : undefined) ?? []).flatMap((block) =>
      ("links" in block ? block.links : block.type === "tabs" ? block.tabs.flatMap((t) => (t.link ? [t.link] : [])) : []).map((x) => x.to).filter((to) => ids.has(to)),
    ),
    ...docLinks(blocks[k]).flatMap((l) => {
      const t = pageLink(spec.feature.id, l.href)
      return t && ids.has(t.page) ? [t.page] : []
    }),
    ...[...places[k].drawn].flatMap((c) => (parents.has(c) && drills.has(c) ? [drills.get(c)!] : [])),
  ]
  const seen = [""]
  const parent = new Map<string, string>()
  for (let i = 0; i < seen.length; i++)
    for (const p of next(pages.findIndex((x) => x.id === seen[i])))
      if (!seen.includes(p)) {
        seen.push(p)
        parent.set(p, seen[i])
      }
  const unreachable = pages.map((p) => p.id).filter((p) => !seen.includes(p))
  for (const p of unreachable) parent.set(p, "")
  // 親は最短の経路で決め、書き出し順はサイドバーを全て展開した並びに揃える。
  const children = new Map<string, DocPage[]>()
  const byId = new Map(pages.map((p) => [p.id, p]))
  for (const [child, id] of parent) {
    const group = children.get(id) ?? []
    group.push(byId.get(child)!)
    children.set(id, group)
  }
  const order: string[] = []
  const stack = [""]
  while (stack.length) {
    const id = stack.pop()!
    order.push(id)
    const group = children.get(id)
    if (group) for (let i = group.length - 1; i >= 0; i--) stack.push(group[i].id)
  }
  return { order, unreachable, parent, children }
}

/** なくしたブロック図(```block)を書いたときの案内 */
const NO_BLOCK =
  "ブロック図はありません。コンポーネントと線は構成図 `architecture` で書いてください(書き方は部品カタログ catalog.md の「構成図」の節。データなしなら ```devview の中に zones・components・connections の JSON をその場で書けます)"

/** 一覧のブロックで並べられる種類と、そこに出る要素 */
export const LIST_KINDS = {
  api: { label: "API", ids: (s: Spec) => s.endpoints.map((x) => x.id) },
  stories: { label: "ストーリー・手順図", ids: (s: Spec) => [...s.stories.map((x) => x.id), ...s.flows.map((x) => x.id)] },
  data: { label: "テーブル・バケット", ids: (s: Spec) => [...s.data.tables.map((x) => x.name), ...s.data.buckets.map((x) => x.name)] },
  impacts: { label: "影響", ids: (s: Spec) => s.impacts.map((x) => x.id) },
  decisions: { label: "判断", ids: (s: Spec) => s.decisions.map((x) => x.id) },
  questions: { label: "未決事項", ids: (s: Spec) => s.questions.map((x) => x.id) },
  review: { label: "実装レビューの結果", ids: (s: Spec) => [...(s.review?.focus.map((x) => x.id) ?? []), ...(s.review?.items.map((x) => x.target) ?? [])] },
} as const
export type ListKind = keyof typeof LIST_KINDS

/**
 * ```devview の後ろに並べた ID を、見せる部品ごとにまとめる。書き手は部品を選ばず、ID の種類で決める。
 * - コンポーネント・ゾーンは1枚の構成図にまとめ、そのコンポーネントを強調する
 * - テーブルは、2つ以上あって外部キーでつながっていれば ER図、そうでなければテーブルのカード
 * - そのほか(API・影響・ストーリーなど)はその種類のカード
 * 並びは、それぞれの種類が最初に出てきた順
 */
type EmbedGroup = { kind: "arch" | "er" | "cards"; ids: string[] }
export function embedGroups(spec: Spec, ids: string[]): EmbedGroup[] {
  const comps = new Set([...spec.components.map((c) => c.id), ...spec.zones.map((z) => z.id)])
  const tables = new Map(spec.data.tables.map((t) => [t.name, t]))
  const picked = ids.filter((id) => tables.has(id))
  const refTable = (r?: string) => (r ? (tables.has(r) ? r : r.slice(0, r.lastIndexOf("."))) : undefined)
  const linked =
    picked.length > 1 &&
    picked.some((n) =>
      tables.get(n)!.columns.some((c) => {
        const to = refTable(columnRef(c) ?? c.before?.ref)
        return !!to && to !== n && picked.includes(to)
      }),
    )
  const groupOf = (id: string): EmbedGroup["kind"] => (comps.has(id) ? "arch" : tables.has(id) && linked ? "er" : "cards")
  const out: EmbedGroup[] = []
  for (const id of ids) {
    const k = groupOf(id)
    // 構成図と ER図は1枚にまとめる。カードは並んだ順のまま、続くものだけまとめる
    const g = k === "cards" ? (out.at(-1)?.kind === "cards" ? out.at(-1) : undefined) : out.find((x) => x.kind === k)
    if (g) g.ids.push(id)
    else out.push({ kind: k, ids: [id] })
  }
  return out
}

/**
 * 文の中の [[ID]](チップ)と、それを書いた文書の行。`コード` の中の [[ ]] は書き方の例などでチップにならない(ビューアもコードとして出す)ので数えない。
 * 地の文は行ごとに見る(かたまりの先頭の行を知らせると、長い段落で書き手が誤りの行を探すことになる)。部品の囲みは囲みの開きの行
 */
function chipRefs(b: DocBlock): { id: string; line: number }[] {
  const chips = (text: string, line: number) => [...stripInlineCode(text).matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => ({ id: m[1].trim(), line }))
  if (b.type === "md" || b.type === "progress") return inlineRows(b).flatMap(({ text, line }) => chips(text, line))
  // 前後の比較の中のチップは、左右のブロック(allBlocks)で数える
  if (!(
    b.type === "timeline" ||
    b.type === "tree" ||
    b.type === "stats" ||
    b.type === "states" ||
    b.type === "chart" ||
    b.type === "trace" ||
    b.type === "gantt" ||
    b.type === "journey" ||
    b.type === "gitgraph"
  ))
    return []
  return chips(JSON.stringify(b), b.line)
}
const chipIds = (b: DocBlock) => chipRefs(b).map((x) => x.id)

/**
 * 文の中の、[[ ]] で囲まずに書いた「英大文字-数字」の ID(Q-1・I-2 など)。ビューアは実在する ID をチップにするので、文書に出てきたものとして数える。
 * 実在しないものはただの語(COVID-19 など)なので、ここでは参照の誤りにしない
 */
function bareIds(b: DocBlock): string[] {
  if (b.type !== "md" && b.type !== "progress") return []
  const text = stripInlineCode(
    b.type === "md"
      ? b.text
      : inlineRows(b)
          .map((r) => r.text)
          .join("\n"),
  ).replace(/\[\[[^\]]+\]\]/g, "")
  return [...text.matchAll(BARE_ID)].map((m) => m[1])
}

/**
 * 文書に出てくる要素の ID(埋め込み・構成図・一覧・文の中の [[ID]])。データに書いたのに文書に出てこない要素を見つけるのに使う。
 * chips を false にすると、文の中の [[ID]](名前のチップだけで、中身は出ない)を数えない。
 * review を false にすると、実装レビューの結果の一覧(照合の行に名前が出るだけ)を数えない
 */
function docMentions(spec: Spec, blocks = specBlocks(spec), chips = true, review = true): Set<string> {
  const out = new Set<string>()
  const ids = collectIds(spec)
  for (const b of allBlocks(blocks)) {
    if (b.type === "embed") b.ids.forEach((id) => out.add(id))
    // 何も書かない構成図は全体を出す
    // その場で書いた構成図(inline)のコンポーネントは、データのコンポーネントではない
    if (b.type === "arch" && !b.inline) (b.ids.length ? b.ids : [...spec.components.map((c) => c.id), ...spec.zones.map((z) => z.id)]).forEach((id) => out.add(id))
    // 何も書かない ER図は、すべてのテーブルを出す
    if (b.type === "er") (b.ids.length ? b.ids : spec.data.tables.map((t) => t.name)).forEach((id) => out.add(id))
    if (b.type === "list" && (review || b.what !== "review")) LIST_KINDS[b.what].ids(spec).forEach((id) => out.add(id))
    if (chips) [...chipIds(b), ...bareIds(b).filter((id) => ids.has(id))].forEach((id) => out.add(id))
  }
  // ストーリーと手順図は1つの部品なので、どちらを置いても両方が描かれる
  for (const st of spec.stories) {
    if (out.has(st.id)) st.refs.forEach((r) => out.add(r))
    else if (st.refs.some((r) => spec.flows.some((f) => f.id === r) && out.has(r))) out.add(st.id)
  }
  return out
}

/**
 * 文書のどこかの図に描かれるコンポーネント・ゾーン。データの構成図は強調の有無にかかわらず全体を描くので、1つあれば全部。
 * 手順図の参加者は移動先になる。API の calls はコピーにだけ使うため、移動先に数えない。
 */
function drawnComponents(spec: Spec, blocks: DocBlock[], placed: Set<string>): Set<string> {
  const comps = new Set([...spec.components.map((c) => c.id), ...spec.zones.map((z) => z.id)])
  const arch = allBlocks(blocks).some((b) => (b.type === "arch" && !b.inline) || (b.type === "embed" && b.ids.some((id) => comps.has(id))))
  if (arch) return comps
  // その場の手順図がデータから引いた participants も、その手順図に描かれる
  const inline = allBlocks(blocks).flatMap((b) => (b.type === "arch" && b.inline !== undefined ? [parseInlineSpec(b.inline, spec)] : []))
  return new Set([
    ...inline.flatMap((r) => ("spec" in r && r.kind === "flow" ? r.spec.flows.flatMap((f) => f.participants) : [])),
    ...spec.flows.filter((f) => placed.has(f.id)).flatMap((f) => f.participants),
  ])
}

/**
 * コンポーネントをハブとみなす、線が入ってくるコンポーネントの数。4つ(サーガのイベントのバス・移行で読み書きを付け替える DB)は
 * 図の主役のことが多く線で見せたいので、それより多い所から。線の集まるコンポーネントの長い線のラベルを写さない HUB_DEGREE(出る線も数えて6本)より1つ少ない:
 * 入る線だけで5本あれば、写しを止めるほど線が集まっている
 */
export const HUB_IN = 5

/**
 * 構成図のハブ(入る線を描かず札にまとめるコンポーネント)の id。入ってくるコンポーネントが HUB_IN 以上のコンポーネントで、hub: false はまとめない。
 * hub: true は見ない: 書き手の指定ひとつで、入る線の少ないコンポーネントの線が消え、何から使われているかが図から読めなくなるため。
 * ビューアの描き方と check の縦に長い図の注意で同じ数え方にする
 */
export function hubIds(spec: Pick<Spec, "components" | "connections">): Set<string> {
  const ids = new Set(spec.components.map((c) => c.id))
  const from = new Map<string, Set<string>>()
  for (const k of spec.connections) if (k.from !== k.to && ids.has(k.from) && ids.has(k.to)) from.set(k.to, (from.get(k.to) ?? new Set()).add(k.from))
  return new Set(spec.components.filter((c) => (from.get(c.id)?.size ?? 0) >= HUB_IN && c.hub !== false).map((c) => c.id))
}

/**
 * 一目で読めない構成図とみなす、コンポーネントの数と描く線(ハブへまとめた線を除く)の数。本文の図は縮図で、読むのは「大きく見る」画面。
 * どちらかがこれ以上あると、1440×900 の画面の「大きく見る」でも、読める大きさ(図の文字が本文の 0.75 倍)では全体が入らず、
 * 図を送って読むことになる(コンポーネント15・線35 の hub、コンポーネント13・線16 の recsys の材料で確かめた)。
 * 配置の大きさは線の通し方で大きく変わり check では見積もれないので、数で見る
 */
const TALL_COMPONENTS = 14
const TALL_WIRES = 14
/** 構成図が大きく見る画面でも一目で読めなくなりそうなら、図を分けるよう注意する */
function checkTallArch(given: Spec, warnings: Issue[]) {
  // 親(parent)のある図は、子を畳んだ全体の図で数える(中身はそれぞれの中身の図に描く)
  const v = archView(given, [])
  const spec = v ? { ...given, ...v } : given
  const hubs = hubIds(spec)
  const wires = spec.connections.filter((k) => k.from !== k.to && !hubs.has(k.to)).length
  const n = spec.components.length
  if (n < TALL_COMPONENTS && wires < TALL_WIRES) return
  warnings.push({
    path: "components",
    message: `構成図のコンポーネントが ${n} 個・描く線が ${wires} 本あり、「大きく見る」画面でも読める大きさでは全体が入らず、図を送って読むことになります。図を分けてください(1つの図に入れるコンポーネント・線を減らす)`,
  })
}

/**
 * スキーマにない項目を拾う。スキーマは知らない項目を黙って捨てるので、綴りを間違えた項目(storys など)がビューアから消えたことに気づけない。
 * 読んだ元のデータと検証後のデータを並べてたどり、検証後に残らなかったキーを注意として返す。
 */
function unknownKeys(raw: unknown, parsed: unknown, path: string, out: Issue[]) {
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    raw.forEach((x, i) => unknownKeys(x, parsed[i], path ? `${path}.${i}` : String(i), out))
    return
  }
  if (!raw || !parsed || typeof raw !== "object" || typeof parsed !== "object" || Array.isArray(raw)) return
  for (const k of Object.keys(raw)) {
    const p = path ? `${path}.${k}` : k
    if (k in parsed) unknownKeys((raw as Record<string, unknown>)[k], (parsed as Record<string, unknown>)[k], p, out)
    else if (k !== "$schema") out.push({ path: p, message: `"${k}" はスキーマにない項目なので表示されません(綴りの誤りか、今は使わない項目です)` })
  }
}

/**
 * 本物の環境変数のファイル(.env、.env.local、production.env、.envrc など)か。中身は書き出しに入れず、差分の値は伏せさせる。
 * 見本として共有する名前(.env.example など)だけは、入れてよいものとして扱う。
 */
function isSecretEnv(path: string): boolean {
  // realpath は OS の区切りで返るので、どちらの区切りでも名前を取る
  const name = (path.split(/[\\/]/).pop() ?? "").toLowerCase()
  if (!name.startsWith(".env") && !name.endsWith(".env")) return false
  return !/[.\-_](example|sample|template|dist)$/.test(name)
}

/** 秘密の値を持つらしい環境変数の名前(語の一部で、大文字小文字を問わない。API_KEY・DB_PASSWORD・GITHUB_TOKEN・AUTH_URL など) */
const SECRET_ENV_NAME = /KEY|SECRET|TOKEN|PASS|PRIVATE|CREDENTIAL|AUTH/i
/** 伏せた値の形(xxx・***・空と、それを引用符で囲んだもの、<…> の置き場所、${…} の参照) */
const MASKED_ENV_VALUE = /^(?:(["']?)(?:x+|\*+|)\1|<[^>]*>|\$\{[^}]*\})$/i
/**
 * .env の差分で、変えた行(+/-)に値が見えている変数の名前。文脈の行(先頭が空白)は今回の変更ではないので見ない。
 * shell の書き方の export KEY=… も読む。行末の注釈(空白の後ろの #)は値に含めない
 */
function envValuesShown(lines: string[]): string[] {
  const names = new Set<string>()
  for (const l of lines) {
    const m = /^[+-](?![+-])\s*(?:export\s+)?([\w.]+)\s*=(.*)$/.exec(l)
    const value = m?.[2].replace(/\s+#.*$/, "").trim()
    if (m && !MASKED_ENV_VALUE.test(value!)) names.add(m[1])
  }
  return [...names]
}

/** 注目点は、人が判断すべき所だけに絞る(多いと大事な所が埋もれる) */
const MAX_FOCUS = 7
/** 差分は判断に要る部分だけ。1か所がこれより長いと、要点を探す手間が増える */
const MAX_DIFF_LINES = 40
/** 文書の全体の字数(囲みの部品を除き、表・注記・チェックリストは含む。docProse)の上限。1ページで読み切れる長さに収め、細部は埋め込んだ部品に任せる */
export const MAX_DOC_CHARS = 2500

/**
 * 文書の最初の「# 題」を題名にし、本文からは外す(画面では題名として上に出す)。
 * check と評価の集計(evals/collect.ts)が同じ本文を数えるよう、ここに置く。
 * 外した行は空の行で残す(check が知らせる「文書 N 行目」を、書き手が開いた .md の行の番号と合わせるため)
 */
export function splitTitle(md: string): { title?: string; body: string } {
  const m = /^\s*#\s+(.+)\n?/.exec(md)
  return m ? { title: m[1].trim(), body: "\n".repeat(m[0].split("\n").length - 1) + md.slice(m[0].length) } : { body: md }
}

/**
 * 文書の全体の字数。囲み(```)の外の Markdown の空白以外の字で、表・見出し・箇条書きも入る。囲みの部品とコードは数えない。
 * 上限 2500 の注意と、check の成功の行に出す「全体」を同じ数え方にする(評価の集計 evals/collect.ts もこの数を使う)
 */
export function docProse(doc: string, blocks = parseDoc(doc)): number {
  return blocks.reduce((n, b) => n + (b.type === "md" ? b.text.replace(/\s/g, "").length : 0), 0)
}

/**
 * 書き手が型の目安と比べる地の文の字数。docProse から、表の行・チェックリストの行・注記(> [!…] とそれに続く > の行)・インラインのコードを除く。
 * 評価で、型の必須の部品(段階表・チェックリスト)とその中のコマンドだけで目安の 1.2 倍を超え、文を削っても届かなかった。
 * 表やチェックリストの量は部品の量なので、目安とは比べず、全体(docProse)の上限 2500 だけで抑える
 */
export function docBodyProse(doc: string, blocks = parseDoc(doc)): number {
  let n = 0
  for (const b of blocks) {
    if (b.type !== "md") continue
    let callout = false
    for (const l of b.text.split("\n")) {
      if (/^\s*>\s*\[!\w+\]/.test(l)) callout = true
      else if (!(callout && /^\s*>/.test(l))) callout = false
      if (callout || TABLE_ROW.test(l) || /^\s*[-*+]\s+\[[ xX]\]/.test(l)) continue
      n += stripInlineCode(l).replace(/\s/g, "").length
    }
  }
  return n
}

/**
 * 文書の中にその場で書いた図(```devview の中身の JSON)を読む。zones・components・connections なら構成図、flows があれば手順図。
 * flows があるときは手順図だけを描き、components は participants の名前・種類の定義として使う(構成図と手順図を1つの囲みから両方描くと、
 * 同じ箱が2枚並び、どちらが何を伝える図か読み手が迷う。構成図も見せたいなら別の囲みに書く)。
 * 手順図の participants は、囲みに書いたコンポーネントになければデータ(.json)のコンポーネントから引く(データの構成図に描いた箱の流れを、
 * データに flows を足さずに書けるように。囲みとデータの両方にあれば囲みのものを使う)。構成図はデータのコンポーネントとは混ぜない別の1枚。
 * kind はどちらの図か、label は check の文の頭に付ける図の名前
 */
export type InlineFigure = { spec: Spec; warnings: Issue[]; kind: "arch" | "flow"; label: string }
const INLINE_SHAPE =
  '囲みの中身が JSON のオブジェクトとして読めません(構成図は { "zones": [...], "components": [...], "connections": [...] }、手順図は { "components": [...], "flows": [...] } の形で書いてください)'
export function parseInlineSpec(text: string, data?: Pick<Spec, "components" | "zones" | "connections">): InlineFigure | { error: string } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { error: INLINE_SHAPE }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: INLINE_SHAPE }
  const obj = raw as { components?: unknown; zones?: unknown; connections?: unknown; flows?: unknown }
  const flowsRaw = obj.flows
  const kind = Array.isArray(flowsRaw) && flowsRaw.length > 0 ? "flow" : "arch"
  const label = kind === "flow" ? "手順図" : "構成図"
  // その場の図は1枚だけで、降りる先の中身の図を置けないので、親に畳まずに全部のコンポーネントを並べて描く。
  // parent はここで外して知らせる(残すと、置けない中身の図を置くよう促す注意になる)
  const comps = Array.isArray(obj.components) ? (obj.components as unknown[]) : undefined
  const nested = comps ? comps.flatMap((c, i) => (c && typeof c === "object" && "parent" in c ? [i] : [])) : []
  const own = { components: comps?.length ?? 0, zones: Array.isArray(obj.zones) ? obj.zones.length : 0, connections: Array.isArray(obj.connections) ? obj.connections.length : 0 }
  let merged: Record<string, unknown> = { ...obj, ...(comps ? { components: comps.map((c, i) => (nested.includes(i) ? { ...(c as object), parent: undefined } : c)) } : {}) }
  const missing: Issue[] = []
  if (kind === "flow") {
    const ownIds = new Set((comps ?? []).map((c) => (c as { id?: unknown } | null)?.id).filter((x): x is string => typeof x === "string"))
    const dataIds = new Set((data?.components ?? []).map((c) => c.id))
    const wanted = new Set<string>()
    ;(flowsRaw as unknown[]).forEach((f, i) => {
      const ps = (f as { participants?: unknown } | null)?.participants
      ;(Array.isArray(ps) ? ps : []).forEach((p, j) => {
        if (typeof p !== "string" || ownIds.has(p)) return
        if (dataIds.has(p)) wanted.add(p)
        else
          missing.push({
            path: `flows.${i}.participants.${j}`,
            message: `コンポーネント "${p}" が、この囲みの components にもデータ(<id>.json)の components にもありません。participants には、どちらかに書いたコンポーネントの id を書いてください。${candidates([...ownIds, ...dataIds], p)}`,
          })
      })
    })
    // データから引くのは名前・種類・ゾーンを描くための箱だけ。親に畳まず(その場の図は降りられない)、つながりは引いた箱どうしのものだけ
    const borrowed = (data?.components ?? []).filter((c) => wanted.has(c.id)).map((c) => ({ ...c, parent: undefined, attach: undefined }))
    const ownZones = new Set((Array.isArray(obj.zones) ? obj.zones : []).map((z) => (z as { id?: unknown } | null)?.id))
    const zoneIds = new Set(borrowed.flatMap((c) => zonesOf({ zones: data?.zones ?? [] }, c.zone)))
    const zones = (data?.zones ?? []).filter((z) => zoneIds.has(z.id) && !ownZones.has(z.id))
    const connections = (data?.connections ?? []).filter((k) => wanted.has(k.from) && wanted.has(k.to))
    merged = {
      ...merged,
      components: [...((merged.components as unknown[]) ?? []), ...borrowed],
      zones: [...(Array.isArray(obj.zones) ? obj.zones : []), ...zones],
      connections: [...(Array.isArray(obj.connections) ? obj.connections : []), ...connections],
    }
  }
  // 手順図はこの囲みに置いたものなので、検証のための文書にも置く(置かないと「文書に出てきません」の注意になる)
  const placedDoc = kind === "flow" ? (flowsRaw as unknown[]).map((f) => `\`\`\`devview ${String((f as { id?: unknown } | null)?.id)}\n\`\`\``).join("\n\n") : "-"
  const r = validate({ ...merged, feature: { id: "inline", title: label }, doc: placedDoc })
  // 囲みに書いた所の誤り・注意だけを返す。データから引いた箱(配列の後ろに足した分)はデータの側で確かめている。
  // コンポーネント・手順に添付する図(attach)は文書のデータの views にあるので、ここでは確かめない(validate の図の確かめが文書の側で見る)。
  // 囲みにもデータにもない participants は上で知らせたので、validate の同じ誤りは重ねない
  const mine = (e: Issue) => {
    // 検証のための文書(placedDoc)の側の誤り・注意は、書き手の文書のものではない
    if (e.path.endsWith(".attach") || e.path === "doc" || e.path.startsWith("文書") || missing.some((m) => m.path === e.path)) return false
    const m = /^(components|zones|connections)\.(\d+)/.exec(e.path)
    return !m || +m[2] < own[m[1] as keyof typeof own]
  }
  // ストーリーはデータの flows と組で描く部品なので、その場の手順図は結べない(データにある US-1 でも「ありません」と読めないよう、理由を言う)
  const storyless = (e: Issue) =>
    /^flows\.\d+\.steps\.\d+\.story$/.test(e.path)
      ? { ...e, message: "その場の手順図はストーリーに結べません(ストーリーと手順図はデータの組で描くため)。story を消すか、手順図をデータ(<id>.json)の flows に書いてください" }
      : e
  const errors = [...missing, ...r.errors.filter(mine).map(storyless)]
  if (errors.length || !r.spec) return { error: `${label}の中身: ${errors.map((e) => `${e.path} ${e.message}`).join(" / ")}` }
  // 注意も返す(綴りを誤った項目は黙って捨てられ、図から消えたことに気づけないので)。文書がない・文書に出ないといった、文書の側の注意は外す
  const flat = nested.map((i) => ({
    path: `components.${i}.parent`,
    message: `その場の${label}では parent を使いません(子も親と並べて描きます)。親の箱に畳んで中身の図へ降りるなら、データ(<id>.json)の components に書いてください`,
  }))
  return { spec: r.spec, warnings: [...flat, ...r.warnings.filter(mine)], kind, label }
}

/** 「テーブル名.列名」の列(今の定義。入れ子の列は見ない) */
export function findColumn(spec: Pick<Spec, "data">, ref: string): Column | undefined {
  const dot = ref.lastIndexOf(".")
  const t = spec.data.tables.find((x) => x.name === ref.slice(0, dot))
  return dot > 0 ? t?.columns.find((c) => c.name === ref.slice(dot + 1)) : undefined
}

/**
 * 状態遷移図に結んだ列(column:)の取りうる値と、図の状態の名前を照らす。図にない値は描き忘れた状態か使われない値、
 * 列にない状態は値の綴りの違いか列に足し忘れた値で、どちらも書き手には見えないまま食い違うため
 */
function checkStatesColumn(spec: Spec, ref: string, states: string[], at: string, errors: Issue[], warnings: Issue[]) {
  const col = findColumn(spec, ref)
  if (!col) return void errors.push({ path: at, message: `状態遷移図の column: ${ref} に当たる列がありません。「テーブル名.列名」で、データの tables にある列を書いてください` })
  if (!col.values?.length)
    return void warnings.push({
      path: at,
      message: `列 ${ref} に取りうる値(values)がないので、図の状態と照らせません。列に values: [${states.map((s) => JSON.stringify(s)).join(", ")}] のように書いてください`,
    })
  const missing = col.values.filter((v) => !states.includes(v))
  const extra = states.filter((s) => !col.values!.includes(s))
  if (missing.length)
    warnings.push({ path: at, message: `列 ${ref} の値 ${missing.join(" / ")} が状態遷移図にありません。図に状態を足すか、使わない値なら列の values から消してください` })
  if (extra.length)
    warnings.push({
      path: at,
      message: `状態遷移図の状態 ${extra.join(" / ")} が列 ${ref} の values にありません(列の値は ${col.values.join(" / ")})。綴りを揃えるか、列の values に足してください`,
    })
}

/** 要素の種類の呼び名。ID の重なりを知らせるとき、どこで重なったかを読める言葉で出す */
const KIND_NAME: Record<ElementKind, string> = {
  zone: "ゾーン",
  component: "コンポーネント",
  story: "ストーリー",
  flow: "手順図",
  endpoint: "API",
  table: "テーブル",
  bucket: "バケット",
  decision: "判断",
  impact: "影響",
  question: "未決事項",
  model: "クラス図",
  view: "図(views)",
}

/**
 * なくした部品。役割の重なる図は、用途ごとにいちばん見やすい1つだけを持つ(道具が多いと、書き手はいちばん楽なものを選んでしまう)。
 * 前の書き方は、黙って捨てたりコードとして出したりせず、check が代わりの部品とその書き方(部品カタログの節)を案内するエラーにする。
 * キーは書き方のまま: 囲みは「```言語」、データは項目の名前、クラス図の箱は「kind: object」。
 * 代わりの表現には、カタログの表現のキー(`flow` など)を添える(書き手がキーで覚えていても、名前で覚えていても引けるように)
 */
const REMOVED_PARTS: Record<string, [name: string, instead: string]> = {
  activities: ["アクティビティ図(泳ぎ線)", "手順図 `flow`(部品カタログ catalog.md の「手順図」の節。分岐(when)・並列(parallel)はその節の書けること。データの flows)"],
  usecases: ["ユースケース図", "目的を本文に添えた手順図 `flow`(部品カタログ catalog.md の「手順図」の節)と、受け入れ条件のチェックリスト `checklist`"],
  requirements: ["要件図", "決定は本文、選択肢は表 `md-table`(部品カタログ catalog.md の「表」の節)、作業はチェックリスト `checklist`(「チェックリスト」の節)"],
  "kind: object": ["オブジェクト図", "クラス図 `class`(部品カタログ catalog.md の「クラス図」の節。箱の kind は class・entity・value など)"],
  "```replies": ["レビューへの対応", "指摘は引用、回答は本文、変更箇所は差分 `diff`(部品カタログ catalog.md の「差分」の節)"],
  "```wbs": ["WBS", "ガントチャート `gantt`(部品カタログ catalog.md の「ガントチャート」の節)か、チェックリスト `checklist`(「チェックリスト」の節)"],
  "```kanban": ["かんばん", "表 `md-table` の対策表(部品カタログ catalog.md の「表」の節。状態のセルは 済み・作業中・未着手 のピルになる)"],
  "```treemap": ["ツリーマップ", "グラフ `chart` の円グラフ(部品カタログ catalog.md の「グラフ」の節)か、サンキー `sankey`(「サンキー」の節)"],
  "```mindmap": [
    "マインドマップ",
    "伝えたい構造に合う部品(構成図 `architecture`・ファイルツリー `tree`・表 `md-table`。部品カタログ catalog.md の「構成図」「ファイルツリー」「表」の節)や、箇条書き",
  ],
  "```timing": ["タイミング図", "タイムライン `timeline`(部品カタログ catalog.md の「タイムライン」の節)か、ガントチャート `gantt`(「ガントチャート」の節)"],
  "```packet": ["パケット図", "Markdown の表 `md-table`(部品カタログ catalog.md の「表」の節。ビットの範囲と項目を1行ずつ)"],
  "```radar": ["レーダー", "表 `md-table`(部品カタログ catalog.md の「表」の節。案を列、観点を行に)"],
}
/**
 * 象限図(```quadrant)はなくした。アラート・負債・依存・機能フラグの整理で比較表と読み比べ、どの場面でも表のほうが速く誤読しにくかった
 * (判断は2つの量の外の事情(置き換え先・順番の依存・待機期間)でも決まり、象限の名前と食い違う点がいちばん目立つ所に出る。10点を超えるとラベルが重なる)。
 * ほかのなくした部品と違い、以前の文書が check を通るよう誤りにせず注意にとどめ、ビューアは図の代わりにこの文を出す
 */
export const QUADRANT_GONE =
  "象限図はなくなりました。項目を行に、2つの量を数の列に、判断(消す・残すなど)と理由を列にして、判断ごとにまとめて並べた振り分け表(表 `md-table`。部品カタログ catalog.md の「表」の節)にしてください"
/** なくした部品の書き方なら、代わりを案内する文。違えば undefined */
export function removedPart(key: string): string | undefined {
  const r = hasKey(REMOVED_PARTS, key) ? REMOVED_PARTS[key] : undefined
  return r && `${r[0]}はありません。${r[1]}で書いてください`
}

/** データに残ったなくした部品(箱と線の図の項目と、クラス図のオブジェクトの箱)。スキーマの検証より先に拾い、スキーマの読めないという誤りの代わりに出す */
function removedData(raw: unknown): Issue[] {
  if (!raw || typeof raw !== "object") return []
  const r = raw as { models?: unknown }
  const out = Object.keys(raw).flatMap((k) => (removedPart(k) ? [{ path: k, message: removedPart(k)! }] : []))
  if (Array.isArray(r.models))
    r.models.forEach((m, i) =>
      (Array.isArray(m?.boxes) ? m.boxes : []).forEach((b: { kind?: unknown; before?: { kind?: unknown } }, j: number) => {
        if (b?.kind === "object") out.push({ path: `models.${i}.boxes.${j}.kind`, message: removedPart("kind: object")! })
        if (b?.before?.kind === "object") out.push({ path: `models.${i}.boxes.${j}.before.kind`, message: removedPart("kind: object")! })
      }),
    )
  return out
}

/**
 * 参照切れの文に添える、書ける名前の候補。似た名前(前方一致・含む)を先に5件まで。
 * 候補を全部並べると長い文書では読めず、何も添えないと書き手は正しい名前を探しにデータを読み直すことになる
 */
function candidates(names: Iterable<string>, wanted: string, max = 5): string {
  // 仮の値(スキーマの誤りを埋めた所)は書き手の書いた名前ではないので候補にしない(入れると、その文ごと言い換えとして捨てられる)
  const xs = [...new Set(names)].filter((x) => !x.includes(PLACEHOLDER))
  if (!xs.length) return "書けるものがまだありません。先に参照先を書いてください"
  const w = wanted.toLowerCase()
  const near = (x: string) => {
    const l = x.toLowerCase()
    return l.startsWith(w) || w.startsWith(l) ? 0 : l.includes(w) || w.includes(l) ? 1 : 2
  }
  const sorted = xs.map((x, i) => ({ x, n: near(x), i })).sort((a, b) => a.n - b.n || a.i - b.i)
  return `書けるのは ${sorted
    .slice(0, max)
    .map((c) => `"${c.x}"`)
    .join(" / ")}${xs.length > max ? ` ほか ${xs.length - max} 件` : ""}`
}

function normalizedBlocks(page: DocPage, i: number, all: Set<string>): DocBlock[] {
  const base = i * PAGE_LINES
  const blocks = parseDoc(page.doc, base)
  // 実際の囲みだけを移行する。説明用のコード例や同名の要素 ID は変えない。
  if (!/devview\s+(arch|er|list)\b/.test(page.doc)) return blocks
  let lines: string[] | undefined
  for (const b of allBlocks(blocks)) {
    if (b.type !== "embed") continue
    const [old, kind] = b.ids
    if (all.has(old)) continue
    const name =
      b.ids.length === 1 && old === "arch"
        ? "components"
        : b.ids.length === 1 && old === "er"
          ? "tables"
          : b.ids.length === 2 && old === "list" && hasKey(LIST_KINDS, kind)
            ? kind
            : undefined
    if (!name) continue
    lines ??= page.doc.split("\n")
    const at = b.line - base - 1
    const open = FENCE.exec(lines[at])
    if (open?.[2] === "devview") lines[at] = open[1] + "devview " + name
  }
  if (!lines) return blocks
  page.doc = lines.join("\n")
  return parseDoc(page.doc, base)
}

/** スキーマ検証と参照チェックをまとめて行う。 */
export function validate(raw: unknown): Validation {
  const parsed = Spec.safeParse(raw)
  const removed = removedData(raw)
  const covered = (path: string) => removed.some((x) => path === x.path || path.startsWith(`${x.path}.`))
  if (!parsed.success) {
    const errors = [...removed, ...parsed.error.issues.map((i) => ({ path: i.path.join("."), message: issueText(Spec, raw, i) })).filter((e) => !covered(e.path))]
    // スキーマの誤りだけで止めると、直すたびに次の層(参照・文書の誤り)が出て何往復もかかる。誤りの所を仮の値で埋めて検証を続け、
    // その結果のうち、埋めた所とその下・仮の値が出てくる文(スキーマの誤りの言い換え)・もう出した文を除いてまとめて出す
    const fixed = repairData(Spec, raw)
    if (!fixed) return { ok: false, errors, warnings: [] }
    const rest = validate(fixed.data)
    const seen = new Set(errors.map((x) => `${x.path}\n${x.message}`))
    const own = (x: Issue) => !seen.has(`${x.path}\n${x.message}`) && !x.message.includes(PLACEHOLDER) && !fixed.repaired.some((p) => x.path === p || x.path.startsWith(`${p}.`))
    return { ok: false, errors: [...errors, ...rest.errors.filter(own)], warnings: rest.warnings.filter(own) }
  }
  const spec = parsed.data
  // 文書は1回だけ読み、確かめのどれもがこの読んだ結果を使う(長い文書で何度も読み直さないように)。
  // ページは全部を1つの並びにして確かめ(文書に出てくるか・前提・数の重なりなど)、字数・見出し・リンクだけをページごとに確かめる
  const all = collectIds(spec)
  const pages = docPages(spec)
  const byPage = pages.map((page, i) => normalizedBlocks(page, i, all))
  if (spec.doc !== undefined) spec.doc = pages[0].doc
  const blocks = byPage.flat()
  const errors: Issue[] = [...removed]
  if (spec.layout) {
    try {
      parseSite(spec.layout, undefined, spec.feature.title, spec.pages)
    } catch (error) {
      errors.push({ path: "layout", message: (error as Error).message })
    }
  }
  const warnings: Issue[] = []
  const comps = new Set(spec.components.map((c) => c.id))
  const zones = new Set(spec.zones.map((z) => z.id))
  const storyIds = new Set(spec.stories.map((s) => s.id))
  const linkable = new Set([...spec.flows.map((f) => f.id), ...spec.endpoints.map((e) => e.id), ...comps])
  const need = (ok: boolean, path: string, message: string) => ok || errors.push({ path, message })
  /** コンポーネントの参照切れの文。field はどの欄か、pool は書けるコンポーネントの id(候補を添える) */
  const noComp = (id: string, field: string, pool: Iterable<string> = comps) =>
    `コンポーネント "${id}" がありません。${field} には components の id を書いてください。${candidates(pool, id)}`
  const noZone = (id: string, pool: Iterable<string> = zones) =>
    `zone "${id}" がありません。zone には zones の id を書くか、ゾーンに入れないなら zone を消してください。${candidates(pool, id)}`
  const noStore = (id: string, pool: Iterable<string> = comps) =>
    `ストア "${id}" がコンポーネントにありません。store には、それを置く DB・ストレージのコンポーネント(components の id)を書いてください。${candidates(pool, id)}`

  // 文書全体の ID は1つの名前空間(文の中の [[id]] や ```devview id がどれを指すか決まるように)。図の中だけの名前(クラス・レーン・手順の id)は数えない
  const seen = new Map<string, string>()
  const where = (x: { kind: ElementKind; path: string; key: string }) => `${KIND_NAME[x.kind]}(${x.path}.${x.key})`
  const namespace = [...new Set(Object.values(KIND_NAME))].join("・")
  for (const x of elements(spec)) {
    const prev = seen.get(x.id)
    if (prev)
      errors.push({
        path: `${x.path}.${x.key}`,
        message: `ID "${x.id}" が ${prev} と ${where(x)} で重なっています。${namespace}の ID(テーブル・バケットは name)は同じ名前空間なので(文の中の [[${x.id}]] がどれか決まらない)、どちらかを別の名前にしてください`,
      })
    else seen.set(x.id, where(x))
  }

  // なくした部品の項目は、上でエラーにしたので「スキーマにない項目」の注意を重ねない
  const unknown: Issue[] = []
  unknownKeys(raw, spec, "", unknown)
  warnings.push(...unknown.filter((w) => !covered(w.path)))
  checkDiagrams(spec, errors, warnings)
  checkTallArch(spec, warnings)
  // 図で見せるべきこと(手順の流れ・数の比べ・構成のつながり)を文だけで書いた段落・箇条書き(proseFigures.ts)
  for (const x of proseFigures(spec, byPage)) warnings.push({ path: `文書 ${x.line} 行目`, message: proseFigureMessage(x) })
  // 結論の言い切り: 戻せない境目・確かめていない「満たす」・ぼかした量・ずれたときの線のない目標の日付(conclusion.ts)
  warnings.push(...conclusionIssues(spec, byPage))
  // 1行に文を詰め込んだ表のセル・チェックリストの項目(変な所で折り返される。条件や理由は列・入れ子に分けさせる)
  for (const x of longCells(byPage)) warnings.push({ path: `文書 ${x.line} 行目`, message: longCellMessage(x) })
  // 文の中の数式 $…$ の書き間違い(ビューアは読めない式を書いたままの文字で出す)
  for (const b of allBlocks(byPage.flat()))
    if (b.type === "md")
      b.text.split("\n").forEach((l, k) => {
        for (const m of inlineMaths(stripInlineCode(l, "x"))) {
          const r = renderMath(m.tex, false)
          if (r.error) warnings.push({ path: `文書 ${b.line + k} 行目`, message: `文の中の数式 $${m.tex}$ が読めません: ${r.error}` })
        }
      })

  spec.components.forEach((c, i) => {
    need(!!c.name.trim(), `components.${i}.name`, "構成図の箱に表示する名前を書いてください")
    if (c.zone) need(zones.has(c.zone), `components.${i}.zone`, noZone(c.zone))
    if (c.service && !hasKey(SERVICES, c.service)) {
      const p = serviceProvider(c.service)
      const near = Object.keys(SERVICES).filter((k) => (p ? k.startsWith(`${p}/`) : true) && (k.includes(c.service!.split("/").pop()!) || c.service!.includes(k.split("/").pop()!)))
      warnings.push({
        path: `components.${i}.service`,
        message: hasKey(ZONE_SERVICES, c.service)
          ? `"${c.service}" はコンポーネントを入れる境界なので、ゾーンの service に書いてください`
          : `サービス "${c.service}" を知りません(クラウドの札とサービス名が出ません)。${near.length ? `近いもの: ${near.join(" / ")}。` : ""}${p ? "" : `クラウドは ${Object.keys(PROVIDERS).join(" / ")}。`}一覧にないサービスは tech に名前を書いてください`,
      })
    }
  })
  // 親(parent): あるコンポーネントで、輪になっていない(全体の図で子を畳む先と、中身の図の範囲が決まらない)。
  // 段階の図(views)の構成もその図の中で同じ規則で畳むので、同じことを確かめる(段階の図は前から注意に留めているので注意にする)
  const parentIssues = (list: Comp[], at: string, out: Issue[]) => {
    const byId = new Map(list.map((c) => [c.id, c]))
    list.forEach((c, i) => {
      if (!c.parent) return
      const path = `${at}.${i}.parent`
      if (c.parent === c.id) return void out.push({ path, message: `${c.id} の parent が自分自身です。中に入っている親のコンポーネントの id を書いてください` })
      if (!byId.has(c.parent)) return void out.push({ path, message: noComp(c.parent, "parent", byId.keys()) })
      const chain = componentAncestors(byId, c.id)
      const top = byId.get(chain.at(-1)!)?.parent
      if (top && (top === c.id || chain.includes(top)))
        out.push({ path, message: `${c.id} の親が輪になっています(${[c.id, ...chain, top].join(" → ")})。いちばん外のコンポーネントの parent を消してください` })
    })
  }
  parentIssues(spec.components, "components", errors)
  spec.zones.forEach((z, i) => {
    if (z.service && !hasKey(ZONE_SERVICES, z.service))
      warnings.push({ path: `zones.${i}.service`, message: `ゾーンの種類 "${z.service}" を知りません。書けるのは ${Object.keys(ZONE_SERVICES).join(" / ")}` })
  })
  // ゾーンの入れ子: 外側があり、輪になっていない。たどり方はビューアと同じ zonesOf(輪の所で止まる)で、止まった所の外側がもうたどった中にあれば輪
  const zoneById = new Map(spec.zones.map((x) => [x.id, x]))
  spec.zones.forEach((z, i) => {
    if (!z.in) return
    if (!zones.has(z.in))
      return void errors.push({ path: `zones.${i}.in`, message: `外側のゾーン "${z.in}" がありません。in には zones にある id を書いてください。${candidates(zones, z.in)}` })
    const chain = zonesOf(spec, z.id)
    const outer = zoneById.get(chain.at(-1)!)?.in
    if (outer && chain.includes(outer))
      errors.push({ path: `zones.${i}.in`, message: `ゾーン "${z.id}" の入れ子が輪になっています(${[...chain, outer].join(" → ")})。いちばん外のゾーンの in を消してください` })
  })
  spec.connections.forEach((k, i) => {
    need(comps.has(k.from), `connections.${i}.from`, noComp(k.from, "from"))
    need(comps.has(k.to), `connections.${i}.to`, noComp(k.to, "to"))
  })
  // ストーリーの refs は、ストーリーと一緒に描く手順図と、たどる API・コンポーネントをつなぐもの。テーブルはストーリーの部品に描かれないので、文の [[テーブル名]] で指す
  spec.stories.forEach((s, i) =>
    s.refs.forEach((r, j) =>
      need(
        linkable.has(r),
        `stories.${i}.refs.${j}`,
        all.has(r) || r.includes(".")
          ? `refs に書けるのは手順図・API・コンポーネントの ID です("${r}")。テーブルや列は why・acceptance の文に [[${r}]] で書いてください`
          : `参照 "${r}" がありません。refs には手順図・API・コンポーネントの ID を書いてください。${candidates(linkable, r)}`,
      ),
    ),
  )
  spec.flows.forEach((f, i) => {
    need(!!f.title.trim(), `flows.${i}.title`, "手順図の題に操作の目的を書いてください")
    const ps = new Set(f.participants)
    f.participants.forEach((p, j) => need(comps.has(p), `flows.${i}.participants.${j}`, noComp(p, "participants")))
    f.steps.forEach((s, j) => {
      need(!!s.label.trim(), `flows.${i}.steps.${j}.label`, "手順の名前を短く書いてください")
      need(!!s.say.trim() && s.say.trim() !== s.label.trim(), `flows.${i}.steps.${j}.say`, `${f.id} の手順${j + 1} に、名前だけでは分からない目的や結果を say で説明してください`)
      for (const [end, id] of [
        ["from", s.from],
        ["to", s.to],
      ] as const)
        need(
          ps.has(id),
          `flows.${i}.steps.${j}.${end}`,
          `"${id}" が participants にありません。${end} には ${f.id} の participants のコンポーネントを書くか、participants に "${id}" を足してください。${candidates(ps, id)}`,
        )
      if (s.story)
        need(
          storyIds.has(s.story),
          `flows.${i}.steps.${j}.story`,
          `ストーリー "${s.story}" がありません。story には stories の id を書くか、ストーリーに結ばないなら story を消してください。${candidates(storyIds, s.story)}`,
        )
    })
    // 分岐は2つ以上の枝を、同じコンポーネントから出す(枝が1つでは「どちらか一方」にならず、違うコンポーネントから出る枝は同じ分かれ目に読めない)。
    // 同じコンポーネントから出すのは枝の頭(when ごとの最初の手順)だけ。枝の続きはその枝の中で進む
    for (const [a, b] of whenRuns(f.steps)) {
      const heads: number[] = []
      for (let k = a; k < b; k++) if (!heads.some((h) => f.steps[h].when === f.steps[k].when)) heads.push(k)
      const head = f.steps[heads[0]]
      need(heads.length > 1, `flows.${i}.steps.${a}.when`, `分岐の枝(when)が1つだけです。どれか1つだけが起きる手順を、when を付けて続けて2つ以上書いてください`)
      heads.forEach((j) => need(f.steps[j].from === head.from, `flows.${i}.steps.${j}.from`, `分岐の枝は同じコンポーネントから出してください(${head.from} と ${f.steps[j].from})`))
      // end で終わった枝に続きは書けない。すべての枝が終わったら、そのあとに合流する手順は書けない
      const ended = new Set<string>()
      for (let k = a; k < b; k++) {
        const w = f.steps[k].when!
        need(!ended.has(w), `flows.${i}.steps.${k}.when`, `枝「${w}」は前の手順の end で終わっています(続けるなら前の手順の end を外してください)`)
        if (f.steps[k].end) ended.add(w)
      }
      const keys = new Set(f.steps.slice(a, b).map((s) => s.when))
      if (b < f.steps.length && [...keys].every((w) => ended.has(w!)))
        need(false, `flows.${i}.steps.${b}`, `分岐の枝がすべて end で終わったあとに手順があります(どれかの枝の続きなら when を付け、合流するなら end を外してください)`)
    }
    f.steps.forEach((s, j) => s.end && need(!!s.when, `flows.${i}.steps.${j}.end`, `end は分岐の枝(when のある手順)の最後に付けます`))
    // 並列は2つ以上の手順を同時に走らせる。分岐の枝の中には書けない(「どれか1つ」の中の「全部が同時に」は、番号と光り方で表せない)
    const runs = parallelRuns(f.steps)
    f.steps.forEach((s, j) => {
      if (!s.parallel) return
      need(!s.when, `flows.${i}.steps.${j}.parallel`, `parallel は分岐の枝(when のある手順)には付けられません`)
      if (!s.when)
        need(
          runs.some(([a, b]) => j >= a && j < b),
          `flows.${i}.steps.${j}.parallel`,
          `並列(parallel)の手順が1つだけです。同時に走る手順を、parallel を付けて続けて2つ以上書いてください`,
        )
    })
  })
  // 任意の親が省略されたときは子を要求しない。配列は各要素で必須項目を確かめる。
  const checkExample = (fields: Field[], value: unknown, path: string) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      need(false, path, "項目を含むオブジェクトを書いてください")
      return
    }
    for (const f of fields) {
      if (f.change === "removed") continue
      const at = path + "." + f.name
      if (!Object.hasOwn(value, f.name)) {
        need(!f.required, at, `例に必須項目「${f.name}」を含めてください`)
        continue
      }
      const child = (value as Record<string, unknown>)[f.name]
      if (child === null) {
        need(!!f.null, at, `「${f.name}」には null 以外の値を書いてください`)
        continue
      }
      if (!f.fields?.length) continue
      if (Array.isArray(child)) child.forEach((item, j) => checkExample(f.fields!, item, at + "." + j))
      else checkExample(f.fields, child, at)
    }
  }
  spec.endpoints.forEach((e, i) => {
    need(!!e.path.trim(), `endpoints.${i}.path`, "API のパス、手続き名かトピックを書いてください")
    need(comps.has(e.component), `endpoints.${i}.component`, noComp(e.component, "component"))
    e.consumers.forEach((c, j) => need(comps.has(c), `endpoints.${i}.consumers.${j}`, noComp(c, "consumers")))
    e.request.forEach((field, j) => {
      if (field.in === "path") need(field.required, `endpoints.${i}.request.${j}.required`, "パスの項目は required を true にしてください")
    })
    // JSON の null も本文。項目の省略から「本文なし」を推測しない。
    const checkBody = (fields: typeof e.request, example: unknown, none: boolean | undefined, key: "requestExample" | "response.example" | "payloadExample") => {
      const name = key === "payloadExample" ? "ペイロード" : key === "response.example" ? "レスポンス" : "リクエスト"
      const flag = key === "response.example" ? "response.noBody" : "requestNoBody"
      const body = fields.filter((f) => (f.in ?? "body") === "body" && f.change !== "removed")
      if (none) {
        need(!body.length && example === undefined, `endpoints.${i}.${flag}`, `${e.id} の${name}に本文の項目か例があります。${flag} と併用できません`)
      } else if (body.length && example !== undefined) {
        const at = `endpoints.${i}.${key}`
        if (typeof example === "object" && example !== null && body.some((f) => Object.hasOwn(example, f.name))) checkExample(body, example, at)
        else need(false, at, `${e.id} の${name}例に本文の項目を含め、必須項目をすべて指定してください`)
      } else {
        need(
          example !== undefined,
          `endpoints.${i}.${key}`,
          `${e.id} の${name}例を ${key} に書いてください${body.length || key === "payloadExample" ? "" : "。本文がないときは " + flag + " を true にしてください"}`,
        )
      }
    }
    if (e.method === "event") {
      checkBody(e.fields, e.payloadExample, undefined, "payloadExample")
      if (!e.consumers.length)
        errors.push({
          path: `endpoints.${i}.consumers`,
          message: `${e.id} はイベントですが、受けるコンポーネント(consumers)がありません。consumers に受け手の ID を指定してください`,
        })
      if (e.request.length || e.response || e.requestExample !== undefined || e.requestNoBody)
        errors.push({ path: `endpoints.${i}`, message: `${e.id} はイベントです。ペイロードは request・response ではなく fields に書いてください` })
    } else {
      need(
        !!e.response,
        `endpoints.${i}.response`,
        `${e.id} に返すもの(response)がありません。本文がなければ \`{ "status": "204", "noBody": true }\` のように書きます(イベントなら method を event に)`,
      )
      checkBody(e.request, e.requestExample, e.requestNoBody, "requestExample")
      if (e.response) {
        need(!!e.response.status.trim(), `endpoints.${i}.response.status`, "レスポンスのステータスを指定してください")
        if (/^(204|205|304)(?:\s|$)/.test(e.response.status))
          need(!!e.response.noBody, `endpoints.${i}.response.noBody`, "本文を返さないステータスには noBody: true を指定してください")
        if (e.response.union) {
          need(
            !e.response.noBody && e.response.example === undefined && !e.response.fields.length,
            `endpoints.${i}.response.union`,
            "union の項目と例は common と variants に書き、response.fields・example・noBody は外してください",
          )
        } else checkBody(e.response.fields, e.response.example, e.response.noBody, "response.example")
      }
      need(e.payloadExample === undefined, `endpoints.${i}.payloadExample`, "payloadExample はイベントだけで使います")
      if (e.consumers.length || e.key || e.fields.length)
        warnings.push({ path: `endpoints.${i}`, message: `${e.id} の consumers・key・fields はイベント(method: event)だけで使います。表に出ません` })
      // イベントを subscription で書くと、ペイロードが「返す」に入り、発行する側が購読しているように読める
      if (
        e.method === "subscription" &&
        (e.response?.status === "event" || e.calls.some((k) => ["queue", "stream"].includes(spec.components.find((c) => c.id === k.to)?.kind ?? "")))
      )
        warnings.push({
          path: `endpoints.${i}.method`,
          message: `${e.id} はイベントの発行に見えます。method を event にし、受けるコンポーネントを consumers、ペイロードを fields に書いてください(subscription は購読する API の書き方です)`,
        })
    }
    e.calls.forEach((k, j) => {
      if (k.from) need(comps.has(k.from), `endpoints.${i}.calls.${j}.from`, noComp(k.from, "calls の from"))
      need(comps.has(k.to), `endpoints.${i}.calls.${j}.to`, noComp(k.to, "calls の to"))
    })
  })
  spec.data.tables.forEach((t, i) => {
    need(comps.has(t.store), `data.tables.${i}.store`, noStore(t.store))
    t.accessedBy.forEach((a, j) => need(comps.has(a), `data.tables.${i}.accessedBy.${j}`, noComp(a, "accessedBy")))
  })
  spec.data.buckets.forEach((b, i) => need(comps.has(b.store), `data.buckets.${i}.store`, noStore(b.store)))
  // 要素や列を指す欄(判断・影響・未決事項・注目点)は、どれも要素の ID か「テーブル名.列名」を受け付ける(欄ごとに指し方を変えない)
  const columns = new Set(spec.data.tables.flatMap((t) => t.columns.map((c) => `${t.name}.${c.name}`)))
  const target = (t: string, path: string) =>
    need(all.has(t) || columns.has(t), path, `参照 "${t}" がありません(要素ID か「テーブル名.列名」)。${candidates([...all, ...columns], t)}`)
  spec.decisions.forEach((d, i) => d.targets.forEach((t, j) => target(t, `decisions.${i}.targets.${j}`)))
  // 外部キーの参照先は、テーブルか「テーブル名.列名」
  const tableNames = new Set(spec.data.tables.map((t) => t.name))
  spec.data.tables.forEach((t, i) =>
    t.columns.forEach((c, j) => {
      // 名前の変更は変更(modified)の列の変更前の値なので、ほかの変更では ER図に出せない
      if (c.renamedFrom && c.change !== "modified")
        warnings.push({
          path: `data.tables.${i}.columns.${j}.renamedFrom`,
          message: `${t.name}.${c.name} に変更前の列名(renamedFrom)がありますが、change が modified ではありません`,
        })
      const r = columnRef(c)
      if (r)
        need(
          tableNames.has(r) || columns.has(r),
          `data.tables.${i}.columns.${j}.ref`,
          `参照先 "${r}" がありません(テーブル名か「テーブル名.列名」)。${candidates([...tableNames, ...columns], r)}`,
        )
    }),
  )
  spec.impacts.forEach((x, i) => x.targets.forEach((t, j) => target(t, `impacts.${i}.targets.${j}`)))
  spec.questions.forEach((q, i) => q.target && target(q.target, `questions.${i}.target`))
  // 「〜か、〜か」は事実確認でも現れるので、選択肢があると決めつけない。
  spec.questions.forEach(
    (q, i) =>
      !q.options.length &&
      /か[、,].+か[。?？]?\s*$/.test(q.text) &&
      warnings.push({
        path: `questions.${i}`,
        message: `${q.id} に選択肢がある場合は、案を options(title・pros・cons)に、推す案を recommend に、理由を reason に書いてください。事実確認や承認だけなら本文や注記に書けます`,
      }),
  )
  // 番号と根拠は対で表示する。案の違いが名前から分からないと、推す対象を特定できない。
  spec.questions.forEach((q, i) => {
    const path = `questions.${i}`
    if (q.survey) need(!q.recommend && !q.reason, path, "希望や事実を尋ねる survey に推奨案や推奨理由は指定できません")
    if (q.when) {
      const parent = spec.questions.slice(0, i).find((x) => x.id === q.when?.question)
      need(!!parent && q.when.option <= parent.options.length, path + ".when", "分岐には先に定義した問いのIDと、実在する案番号を指定してください")
    }
    if (q.reason && !q.recommend) warnings.push({ path: path + ".reason", message: `${q.id} に推す理由(reason)がありますが、推す案(recommend)がありません` })
    if (q.recommend && q.recommend <= q.options.length && !q.reason?.trim())
      warnings.push({
        path: path + ".reason",
        message: `${q.id} の案${q.recommend}を推す理由(reason)を、材料にある判断基準と結び付けてください。決め手が不明なら何を確かめるかを書いてください`,
      })
    const names = new Set<string>()
    q.options.forEach((o, j) => {
      const name = o.title.trim()
      if (names.has(name))
        warnings.push({ path: `${path}.options.${j}.title`, message: `${q.id} の案名「${name}」が重複しています。違いが分かる名前にするか、同じ案をまとめてください` })
      names.add(name)
    })
  })
  // 長所か短所の欠けた案は、カードで片側だけが並び、推す理由が対案と何で分かれるのかを読み手が確かめられない(評価で Codex の文書に多かった。
  // 3つとも空のときだけでは一度も鳴らず、片方だけ空の案が残った)。比べる数(values)があれば数で比べられるので外す
  spec.questions.forEach(
    (q, i) =>
      !q.survey &&
      q.options.length >= 2 &&
      q.options.forEach(
        (o, j) =>
          (!o.pros || !o.cons) &&
          !Object.keys(o.values ?? {}).length &&
          warnings.push({
            path: `questions.${i}.options.${j}`,
            message: `${q.id} の案「${o.title}」に長所(pros)か短所(cons)がありません(比べる数 values があればよい)。推す案と何で分かれるかを、文書にある数で書いてください`,
          }),
      ),
  )
  // 推す案のない未決事項は、読み手が案を比べ直すところから始めることになる。多くは材料に決め手がない未決事項(仕様の未定・実測がない)で、
  // 埋めることだけを急かすと根拠のない推しを作るので、仮の推しと、決め手になる測り方を理由に書かせる
  spec.questions.forEach(
    (q, i) =>
      !q.survey &&
      q.options.length >= 2 &&
      !q.recommend &&
      !q.reason &&
      warnings.push({
        path: `questions.${i}.recommend`,
        message: `${q.id} に推す案(recommend)がありません。材料に決め手がなければ、仮の推しを recommend に、決め手になる測り方(何が分かれば決まるか)を reason に書いてください`,
      }),
  )
  // 決める人と期限のない未決事項は、誰がいつ答えるかが読めず止まる。ただし埋めることを促すと、warn を消すために材料にない人・日付を作る
  // (評価で複数のケースが作った)。材料の言葉のまま書かせ、なければ「未定」で通す。期限が分からないことは未決事項を消す理由にならない
  spec.questions.forEach((q, i) => {
    const lack = [!q.owner && "決める人(owner)", !q.due && "期限(due)"].filter(Boolean)
    if (lack.length)
      warnings.push({
        path: `questions.${i}`,
        message: `${q.id} に${lack.join("と")}がありません。決める人は依頼・材料から読み取れる人(依頼者なら「依頼者」、依頼に名前のある読み手、仕様の作者、持ち主の表の持ち主)を、期限は依頼・材料の言葉のまま書いてください(「木曜の定例」を暦日に直さない)。手掛かりがなければ「未定」と書けば足ります。人や日付を作らないでください。決める人が違う未決事項は分けます。決まりや材料から答えが出ることなら、未決事項を消して本文で済ませてください`,
      })
  })
  // 箱には「名前 前 → 後」と出るので、名前の中の矢印は前後の矢印と混ざり、どれが前でどれが後か読めなくなる
  spec.components.forEach(
    (c, i) =>
      c.hub === true &&
      warnings.push({ path: `components.${i}.hub`, message: `${c.id} の hub: true は効きません(ハブは5つ以上のコンポーネントから線が入れば自動)。消してください` }),
  )
  spec.components.forEach(
    (c, i) =>
      c.metric?.label &&
      /→|->|⇒|=>/.test(c.metric.label) &&
      warnings.push({
        path: `components.${i}.metric.label`,
        message: `${c.id} の量の名前「${c.metric.label}」に矢印があります。箱には「名前 前 → 後」と出るので、前後の矢印と混ざって読めません。名前は量だけ(例: 月額)にし、何から何に変えるかは desc に書いてください`,
      }),
  )
  spec.components.forEach(
    (c, i) =>
      c.metric &&
      unitMismatch(c.metric.before, c.metric.after) &&
      warnings.push({
        path: `components.${i}.metric`,
        message: `${c.id} の量の前後(${c.metric.before} → ${c.metric.after})の単位が違います。単位を読み飛ばして比べるので、良くなったか悪くなったかを取り違えます。同じ単位で書いてください`,
      }),
  )
  // 項目に書いていない名前の数は表に出ない(書き間違いで黙って消えないように知らせる)
  spec.questions.forEach((q, i) =>
    q.options.forEach((o, j) =>
      Object.keys(o.values ?? {}).forEach(
        (k) =>
          !q.metrics.some((m) => m.name === k) &&
          warnings.push({
            path: `questions.${i}.options.${j}.values`,
            message: `${q.id} の案${j + 1}の "${k}" は metrics にありません。metrics に { "name": "${k}" } を書くと、案を比べる表に出ます`,
          }),
      ),
    ),
  )
  // どの案にも値のない項目は、表に列として出ない(「—」だけの列は比べる材料にならない)。値のある項目が1つもなければ、表ではなく案の一覧で出る
  spec.questions.forEach(
    (q, i) =>
      q.options.length &&
      q.metrics.forEach(
        (m, k) =>
          !q.options.some((o) => o.values?.[m.name] !== undefined) &&
          warnings.push({
            path: `questions.${i}.metrics.${k}`,
            message: `${q.id} の項目 "${m.name}" は、どの案にも値(values)がないので表に出ません。案の values に { "${m.name}": 数 } を書いてください`,
          }),
      ),
  )
  spec.questions.forEach((q, i) =>
    need(!q.recommend || q.recommend <= q.options.length, `questions.${i}.recommend`, `推す案の番号 ${q.recommend} に当たる案がありません(options は ${q.options.length} 個)`),
  )

  // 項目は1行に1つ。配列は type で示し、中身は fields に入れ子で書く(ビューアが木で描く)
  // 同じ名前でも置き場所(in)が違えば別の項目(path の id と body の id など)。in を書かない項目は body、列には in がない
  type Named = { name: string; type: string; in?: string; fields?: Named[] }
  const checkFields = (fs: Named[] | undefined, path: string) => {
    const first = new Map<string, number>()
    fs?.forEach((f, i) => {
      const p = `${path}.${i}`
      need(!!f.name.trim() && !!f.type.trim(), p, "項目の名前と型を書いてください")
      if (/\[\]$|\s\/\s|\./.test(f.name)) warnings.push({ path: p, message: `"${f.name}" は1行に1つの項目にし、配列は type(例: Item[])で示してください` })
      const key = `${f.in ?? "body"}\n${f.name}`
      const prev = first.get(key)
      if (prev !== undefined)
        errors.push({ path: p, message: `"${f.name}" が ${path}.${prev} と同じ所${f.in ? `(in: ${f.in})` : ""}に2つあります。1つにまとめるか、別の名前にしてください` })
      else first.set(key, i)
      checkFields(f.fields, `${p}.fields`)
    })
  }
  // 項目の変更は、何から何に変わったかが表に出ないと移行の手順を読み取れない。前の値は before、前の名前は renamedFrom に書かせる
  const checkFieldChanges = (api: string, fs: Field[] | undefined, path: string) => {
    if (!fs) return
    fs.forEach((f, i) => {
      const p = `${path}.${i}`
      // 中の項目だけが変わったオブジェクトは、変わったことを中の項目が示すので、前の値がなくてよい
      if (f.change === "modified" && !f.before && !f.renamedFrom && !f.fields?.some((c) => c.change))
        warnings.push({
          path: p,
          message: `${api} の項目 "${f.name}" は変更(modified)ですが、変更前の値がありません。型などを変えたなら before に変わった属性だけを(例: before: { type: "string" })、名前を変えたなら renamedFrom に前の名前を書いてください`,
        })
      if (f.renamedFrom && f.change !== "modified")
        warnings.push({ path: `${p}.renamedFrom`, message: `${api} の項目 "${f.name}" に前の名前(renamedFrom)がありますが、change が modified ではありません` })
      checkFieldChanges(api, f.fields, `${p}.fields`)
    })
    // 改名を削除と新規の2行に分けると、表では別々の項目に見え、同じ項目の名前が変わっただけだと読み取れない。
    // 説明に改名の言葉があるときだけ知らせる(項目の入れ替えはよくあり、言葉がなければ改名かどうか分からない)
    const removed = fs.filter((f) => f.change === "removed")
    const added = fs.filter((f) => f.change === "new")
    const hint = [...added, ...removed].find((f) => RENAME_WORDS.test(f.desc))
    if (!hint || !removed.length || !added.length) return
    const from = hint.change === "removed" ? hint : (removed.find((r) => hint.desc.includes(r.name)) ?? removed[0])
    const to = hint.change === "new" ? hint : (added.find((a) => hint.desc.includes(a.name)) ?? added[0])
    warnings.push({
      path: `${path}.${fs.indexOf(to)}`,
      message: `${api} の項目 "${from.name}"(削除)と "${to.name}"(新規)は、説明から名前の変更に見えます。2行を1行にまとめ、name を "${to.name}"、renamedFrom を "${from.name}"、change を modified にしてください(型なども変えたなら before に前の値を)。表に「${from.name} → ${to.name}」と1行で出ます`,
    })
  }
  spec.endpoints.forEach((e, i) => {
    e.errors.forEach((x, j) => {
      need(!!(x.status || x.code), `endpoints.${i}.errors.${j}`, `${e.id} のエラーに status(HTTP の状態)か code(エラーの名前)を書いてください`)
      checkFields(x.headers, `endpoints.${i}.errors.${j}.headers`)
      checkFieldChanges(e.id, x.headers, `endpoints.${i}.errors.${j}.headers`)
    })
    checkFields(e.request, `endpoints.${i}.request`)
    checkFields(e.response?.fields ?? [], `endpoints.${i}.response.fields`)
    checkFields(e.fields, `endpoints.${i}.fields`)
    checkFieldChanges(e.id, e.request, `endpoints.${i}.request`)
    checkFieldChanges(e.id, e.response?.fields ?? [], `endpoints.${i}.response.fields`)
    checkFieldChanges(e.id, e.fields, `endpoints.${i}.fields`)
  })
  const checkTable = (t: Table, path: string) => {
    need(!!t.name.trim() && t.columns.length > 0, path, "テーブル名と列の定義を記入してください")
    checkFields(t.columns, path + ".columns")
  }
  spec.data.tables.forEach((t, i) => checkTable(t, `data.tables.${i}`))
  // 索引: 列はそのテーブルにあるもの。名前は一意
  spec.data.tables.forEach((t, i) => {
    const names = new Set(t.columns.map((c) => c.name))
    // 変更前の索引(before.columns)は、名前を変える前の列名で書くので、前の名前(renamedFrom)も列として照らす
    const was = new Set([...names, ...t.columns.flatMap((c) => (c.renamedFrom ? [c.renamedFrom] : []))])
    const seenIdx = new Map<string, number>()
    t.indexes.forEach((x, j) => {
      const p = `data.tables.${i}.indexes.${j}`
      for (const [k, col] of [...x.columns, ...(x.before?.columns ?? [])].entries()) {
        const now = k < x.columns.length
        need(
          (now ? names : was).has(indexColumn(col).name),
          `${p}.columns`,
          `${t.name} の索引の列 "${indexColumn(col).name}" がテーブルにありません(${now ? "columns" : "before.columns"})。${candidates(now ? names : was, indexColumn(col).name)}`,
        )
      }
      if (x.name) {
        const prev = seenIdx.get(x.name)
        if (prev !== undefined)
          errors.push({
            path: `${p}.name`,
            message: `${t.name} の索引 "${x.name}" が data.tables.${i}.indexes.${prev} と重なっています。同じ索引なら1つにまとめ、別の索引なら名前を変えてください`,
          })
        else seenIdx.set(x.name, j)
      }
      if (x.change === "modified" && !x.before)
        warnings.push({
          path: p,
          message: `${t.name} の索引${x.name ? ` "${x.name}"` : ""} は変更(modified)ですが、変更前の値(before)がありません。列の並びを変えたなら before: { columns: [...] } を書いてください`,
        })
    })
  })

  // 置き換え先は削除した要素にだけ書く
  for (const x of elements(spec)) {
    if (!x.replacedBy) continue
    need(
      all.has(x.replacedBy),
      `${x.path}.replacedBy`,
      `${x.id} の置き換え先 "${x.replacedBy}" がありません。replacedBy には役目を引き継ぐ要素の ID を書いてください。${candidates(all, x.replacedBy)}`,
    )
    if (x.change !== "removed") warnings.push({ path: `${x.path}.replacedBy`, message: `${x.id} は削除(removed)ではないのに replacedBy があります` })
  }

  // 書いた差分はそのまま HTML に入る。本物の .env の差分に値が見えていたら伏せさせる(実装レビューと文書の両方)
  for (const { code: k, path: p } of specCodes(spec, blocks)) {
    const lines = k.diff?.split("\n") ?? []
    // 文書の差分は「文書 N 行目」を場所にする(データの項目ではないので .diff などを付けない)
    const at = (key: string) => (p.startsWith("文書") ? p : `${p}.${key}`)
    if (lineInDiff(k) === false)
      warnings.push({
        path: at("line"),
        message: `${k.path}:${k.line} の行が、差分の範囲(${diffHunks(k.diff!)
          .map((h) => `${h.new}〜${h.new + Math.max(h.newCount, 1) - 1}`)
          .join("・")}行目)の外です。見出しの行番号と表示の行が合いません。差分の中の行を書いてください`,
      })
    if (lines.length > MAX_DIFF_LINES)
      warnings.push({ path: at("diff"), message: `${k.path} の差分が ${lines.length} 行あります。判断に要る部分だけ(${MAX_DIFF_LINES} 行まで)にしてください` })
    if (isSecretEnv(k.path)) {
      const shown = envValuesShown(lines)
      // 秘密らしい名前の値は書き出しを止める(注意では HTML に秘密の値が入ったまま出せてしまう)。
      // ほかの値(PORT・LOG_LEVEL など)は秘密とは限らないので注意に留め、正しい文書を止めない
      const secret = shown.filter((n) => SECRET_ENV_NAME.test(n))
      const other = shown.filter((n) => !SECRET_ENV_NAME.test(n))
      if (secret.length)
        errors.push({
          path: at("diff"),
          message: `${k.path} の差分に ${secret.join("・")} の値が見えています。差分はそのまま HTML に入るので、= の後ろを xxx か *** に伏せてください(例: +API_KEY=xxx)。名前だけで判断できる差分なら値は要りません`,
        })
      if (other.length)
        warnings.push({
          path: at("diff"),
          message: `${k.path} の差分に ${other.join("・")} の値が見えています。差分はそのまま HTML に入ります。秘密の値なら = の後ろを xxx か *** に伏せてください`,
        })
    }
  }
  if (spec.review) {
    const seenTargets = new Map<string, number>()
    spec.review.items.forEach((r, i) => {
      // 照合は要素ごと(要素の印やカードに出す)なので、列ではなくそのテーブルに付ける
      need(
        all.has(r.target),
        `review.items.${i}.target`,
        columns.has(r.target)
          ? `"${r.target}" は列です。照合はテーブル "${r.target.slice(0, r.target.lastIndexOf("."))}" に付け、列のことは note に書いてください`
          : `参照 "${r.target}" がありません。target には照合する要素の ID を書いてください。${candidates(all, r.target)}`,
      )
      const prev = seenTargets.get(r.target)
      if (prev !== undefined)
        errors.push({
          path: `review.items.${i}.target`,
          message: `"${r.target}" の照合が review.items.${prev} と重なっています。1つの要素の照合は1つの行にまとめてください(note と code を足す)`,
        })
      else seenTargets.set(r.target, i)
      if (r.status !== "ok" && !r.note) warnings.push({ path: `review.items.${i}.note`, message: `${r.target} の note に、何が違うか・何が残っているかを書いてください` })
      // 削除するコンポーネントの「未実装」は、まだ消していないのか作っていないのかが重なって読めない。構成図にもこの印は出さない
      if (r.status === "missing" && spec.components.find((c) => c.id === r.target)?.change === "removed")
        warnings.push({
          path: `review.items.${i}.status`,
          message: `${r.target} は削除するコンポーネントなので、未実装(missing)では意味が重なります。まだ消していないなら diff にし、note に残っているものを書いてください`,
        })
    })
    const focusAt = new Map<string, string>()
    spec.review.focus.forEach((f, i) => {
      const prev = focusAt.get(f.id) ?? seen.get(f.id)
      if (prev)
        errors.push({
          path: `review.focus.${i}.id`,
          message: `ID "${f.id}" が ${prev} と レビューの注目点(review.focus.${i}.id)で重なっています。どちらかを別の名前にしてください`,
        })
      if (!focusAt.has(f.id)) focusAt.set(f.id, `レビューの注目点(review.focus.${i}.id)`)
      f.targets.forEach((t, j) => target(t, `review.focus.${i}.targets.${j}`))
      if (!f.code.length) warnings.push({ path: `review.focus.${i}.code`, message: `${f.id} に見るべきコード(code)がありません` })
    })
    if (spec.review.focus.length > MAX_FOCUS)
      warnings.push({ path: "review.focus", message: `レビューの注目点が ${spec.review.focus.length} 件あります。人が判断すべき所だけ、${MAX_FOCUS} 件までに絞ってください` })
  }

  // 図(view): 添付先が実在する図か、中身(ID の並びかスナップショットのどちらか)の参照が引けるか、どこかで使われているか
  {
    const views = new Map(spec.views.map((v) => [v.id, v]))
    const attached = attachments(spec, blocks)
    for (const a of attached)
      if (!a.doc)
        a.views.forEach((id) => need(views.has(id), a.path, `添付する図 "${id}" が views にありません。attach には views の id を書いてください。${candidates(views.keys(), id)}`))
    const used = new Set(attached.flatMap((a) => a.views))
    for (const b of allBlocks(blocks)) if (b.type === "embed") b.ids.forEach((id) => used.add(id))
    let drillAt: Map<string, string> | undefined
    const drills = () => (drillAt ??= drillPages(spec))
    spec.views.forEach((v, i) => {
      const p = `views.${i}`
      const snap = !!(v.tables || v.base || v.zones || v.components || v.connections)
      need(
        !!v.ids !== snap,
        p,
        v.ids
          ? `${v.id} は ids とスナップショット(tables・zones・components・connections)の両方を書いています。どちらか一方にしてください`
          : `${v.id} に中身がありません。見せる要素の ID を ids に並べるか、その段階のテーブル(tables)や構成(components)を書いてください`,
      )
      v.ids?.forEach((id, j) =>
        need(
          all.has(id) && !views.has(id),
          `${p}.ids.${j}`,
          views.has(id)
            ? `図の中に図 "${id}" は入れられません。ids には図ではない要素の ID を書いてください`
            : `参照 "${id}" がありません。ids には見せる要素の ID を書いてください。${candidates(
                [...all].filter((x) => !views.has(x)),
                id,
              )}`,
        ),
      )
      const vComps = new Set([...comps, ...(v.components ?? []).map((c) => c.id)])
      const vZones = new Set([...zones, ...(v.zones ?? []).map((z) => z.id)])
      // テーブルは、base を書いた図なら元の図に差を重ねた後のもので確かめる(場所は図の tables で示す)
      const issues: ViewIssue[] = []
      const vTables = v.tables || v.base ? viewTables(spec, v, issues) : undefined
      for (const x of issues) errors.push(x)
      vTables?.forEach((t, j) => {
        const at = v.base ? `${p}.tables.${t.name}` : `${p}.tables.${j}`
        checkTable(t, at)
        if (t.store)
          need(
            vComps.has(t.store),
            at + ".store",
            `ストア "${t.store}" がコンポーネントにありません(データの components か、この図の components に書いてください)。${candidates(vComps, t.store)}`,
          )
      })
      v.components?.forEach((c, j) => {
        need(!!c.name.trim(), `${p}.components.${j}.name`, "構成図の箱に表示する名前を書いてください")
        if (c.zone) need(vZones.has(c.zone), `${p}.components.${j}.zone`, noZone(c.zone, vZones))
      })
      // 段階の図も全体の図と同じく子を親の箱に畳む。降りる先はデータの親の中身の図(```devview <親>)なので、それがどのページにもない親の子は、どこにも描かれない
      parentIssues(v.components ?? [], `${p}.components`, warnings)
      const viewParents = parentIds({ components: v.components ?? [] })
      ;(v.components ?? []).forEach((c, j) => {
        if (!viewParents.has(c.id) || drills().has(c.id)) return
        warnings.push({
          path: `${p}.components.${j}`,
          message: `段階の図 ${v.id} の ${c.id} は子(parent が ${c.id} のコンポーネント)を持ちますが、中身の図(\`\`\`devview ${c.id})がどのページにもありません。この図では子が ${c.name} の箱に畳まれ、降りる印が出ず、子が描かれません。データの components にも ${c.id} の子を書き、中身の図を置いてください`,
        })
      })
      v.connections?.forEach((k, j) => {
        need(vComps.has(k.from), `${p}.connections.${j}.from`, noComp(k.from, "from", vComps))
        need(vComps.has(k.to), `${p}.connections.${j}.to`, noComp(k.to, "to", vComps))
      })
      if (vTables) {
        const names = new Set([...vTables.map((t) => t.name), ...tableNames])
        const cols = new Set([...vTables.flatMap((t) => t.columns.map((c) => `${t.name}.${c.name}`)), ...columns])
        const at = (j: number, k: number) => (v.base ? `${p}.tables` : `${p}.tables.${j}.columns.${k}`)
        vTables.forEach((t, j) =>
          t.columns.forEach((c, k) => {
            const r = columnRef(c)
            if (r)
              need(
                names.has(r) || cols.has(r),
                v.base ? at(j, k) : `${at(j, k)}.ref`,
                `参照先 "${r}" がありません(テーブル名か「テーブル名.列名」)。${candidates([...names, ...cols], r)}`,
              )
            if (c.change === "modified" && !c.before && !c.renamedFrom)
              warnings.push({ path: at(j, k), message: `${t.name}.${c.name} は変更(modified)ですが、変更前の値(before)がありません。何が変わったかを強調できません` })
          }),
        )
      }
      if (!used.has(v.id))
        warnings.push({ path: p, message: `${v.id} はどこにも添付されていません。手順やコンポーネントの attach に書くか、本文に [[${v.id}]] を書くか、データから消してください` })
    })
  }

  // 文書: 埋め込んだ ID が引けるか、地の文が1ページで読み切れる長さか、データに書いたことが文書に出てくるか。
  // データは文書の部品の材料なので網羅は求めない。代わりに、書いたのに文書で見せていないもの(とくに設計と違う実装)を注意する
  if (!spec.doc?.trim()) warnings.push({ path: "doc", message: "文書がありません。人に見せたいことを、同じ名前の .md に書いてください" })
  else {
    const focusIds = new Set(spec.review?.focus.map((f) => f.id))
    const columnIds = new Set(spec.data.tables.flatMap((t) => t.columns.map((c) => `${t.name}.${c.name}`)))
    // 前後の比較の左右に置いたブロックの番号。左右の幅は半分なので、幅の要る部品は外に出させる
    const inCompare = new Set(allBlocks(blocks).flatMap((b) => (b.type === "compare" ? allBlocks(b.parts.flat()) : [])))
    // 中の囲みの閉じで早く閉じた前後の比較の中は、閉じのない囲みがあって当然なので、その囲みの誤り(closedBy)だけを知らせる
    const clashed = new Set(
      allBlocks(blocks).flatMap((b) =>
        b.type === "compare" && b.closedBy ? allBlocks(b.parts.flat()) : b.type === "select" && b.closedBy ? allBlocks(b.items.flatMap((x) => x.parts)) : [],
      ),
    )
    // 見本・スライド・比較一覧の項目の中に置いたブロック。前提は本文の直下に置き、項目の入れ子を防ぐ
    const inSelect = new Set(allBlocks(blocks).flatMap((x) => (x.type === "select" ? allBlocks(x.items.flatMap((y) => y.parts)) : [])))
    // 画像の、ファイルを読まずにわかる誤り(ファイルがない・大きすぎるなどは、読み込む CLI が確かめる)
    for (const x of docImages(blocks)) {
      const problem = imageProblem(x)
      if (problem) errors.push({ path: `文書 ${x.line} 行目`, message: problem })
    }
    for (const x of cellImageProblems(blocks)) errors.push({ path: `文書 ${x.line} 行目`, message: x.message })
    // その場で書いた手順図の ID と、置いた囲みの行
    const inlineFlows = new Map<string, string>()
    // その場の手順図の ID(文のチップの案内に使う。チップは囲みより前の文にも書けるので先に集める。読めない囲みは下で知らせる)
    const inlineFlowIds = new Set(
      allBlocks(blocks).flatMap((b) => {
        if (b.type !== "arch" || b.inline === undefined) return []
        try {
          const f = (JSON.parse(b.inline) as { flows?: unknown } | null)?.flows
          return Array.isArray(f) ? f.map((x) => String((x as { id?: unknown } | null)?.id)) : []
        } catch {
          return []
        }
      }),
    )
    for (const b of allBlocks(blocks)) {
      const at = `文書 ${b.line} 行目`
      // 閉じのない囲みは、文書の終わりまでが囲みの中身になり、後ろの文や部品が黙って消える
      if (b.unclosed && !clashed.has(b))
        need(false, at, "この行で開いた囲みに、閉じの行がありません。開きと同じ数以上の ` だけの行(```)で閉じてください(中に囲みを置いたなら、外側の ` を中より多くします)")
      if (b.type === "arch" && !b.inline) need(spec.components.length > 0, at, "構成図に表示する components を指定してください")
      if (b.type === "list" && b.what !== "review") need(LIST_KINDS[b.what].ids(spec).length > 0, at, `${LIST_KINDS[b.what].label}の一覧に表示する項目がありません`)
      if (b.type === "code" && liveFence(b.lang)) need(!!b.text.trim(), at, "埋め込みに表示するコードを書いてください")
      if (b.type === "md")
        b.text.split("\n").forEach((line, i) => {
          if (/^\s*[-*+]\s+\[[ xX]\]\s*$/.test(line)) need(false, `文書 ${b.line + i} 行目`, "チェック項目に実施する作業を書いてください")
        })
      if (b.type === "code" && b.highlight) {
        const [start, end] = b.highlight
        need(start > 0 && start <= end && end <= b.text.split("\n").length, at, "コードの強調範囲は先頭を1行目として、コード内の行を順に指定してください")
      }
      if (b.type === "code" && removedPart("```" + b.lang)) need(false, at, removedPart("```" + b.lang)!)
      if (b.type === "code" && b.lang === "quadrant") warnings.push({ path: at, message: QUADRANT_GONE })
      if (
        inCompare.has(b) &&
        (b.type === "embed" ||
          b.type === "arch" ||
          b.type === "er" ||
          b.type === "list" ||
          b.type === "assumptions" ||
          b.type === "diff" ||
          b.type === "compare" ||
          b.type === "select" ||
          (b.type === "figure" && b.figure.kind === "calc"))
      )
        warnings.push({
          path: at,
          message:
            b.type === "diff"
              ? "差分はそれだけで左右に並ぶので、```compare の中ではなく外に置いてください"
              : "```compare の左右は幅が半分なので、構成図・ER図・要素のカード・一覧・前後の比較・項目の縦並び・試算は読める大きさになりません。前後の比較の外の、前か後ろに置いてください(前後の比較の中に置けるのは文と、trace・chart・stats・states・tree・timeline・コードの囲みです)",
        })
      // 引けない [[ ]] は、ビューアで名前もアイコンもない警告色のチップになり、何を指したかったのか読めない
      const chipSeen = new Set<string>()
      for (const c of chipRefs(b)) {
        if (chipSeen.has(`${c.id}\n${c.line}`)) continue
        chipSeen.add(`${c.id}\n${c.line}`)
        // その場の図の要素はデータにないので、チップの移る先・名前を引けない
        if (inlineFlowIds.has(c.id) && !all.has(c.id)) {
          need(
            false,
            `文書 ${c.line} 行目`,
            `[[${c.id}]] はその場で書いた手順図で、チップでは指せません(チップの名前と移る先はデータから引くため)。手順図の題を文で書くか、チップで指したいならデータ(<id>.json)の flows に書いて \`\`\`devview ${c.id} で置いてください`,
          )
          continue
        }
        need(
          all.has(c.id) || focusIds.has(c.id) || columnIds.has(c.id),
          `文書 ${c.line} 行目`,
          `[[${c.id}]] の参照先がありません。コンポーネント・テーブル・判断などの ID か、「テーブル名.列名」を書いてください。${candidates([...all, ...focusIds], c.id)}`,
        )
      }
      // ブロック図はなくした。箱と線の概念図を別に持つと、コンポーネントのつながりが構成図と二重になる
      if ((b.type === "code" && b.lang === "block") || (b.type === "embed" && b.ids.includes("block") && !all.has("block"))) {
        need(false, at, NO_BLOCK)
        continue
      }
      if (b.type === "embed") {
        need(b.ids.length > 0, at, "```devview の後ろに、出す要素の ID を書いてください")
        // 部品を選ぶ言葉はなくなった(ID の種類で決める)。前の書き方を知らせる
        const old = b.ids[0]
        if ((old === "arch" || old === "er" || old === "list") && !all.has(old)) {
          need(
            false,
            at,
            `「${old}」はなくなりました。\`\`\`devview の後ろには ID だけを書きます(どの部品で描くかは ID の種類で決まります)。全体の構成図は components、全テーブルの ER図は tables、一覧は ${Object.keys(LIST_KINDS).join(" / ")} と書きます`,
          )
          continue
        }
        // 小文字の語だけなら、種類の名前のつもりのことが多い。書ける種類を添える。
        // 種類の名前を ID と並べたとき(`devview E-1 tables`)は、種類の名前は1つだけで書くものなので、別の囲みに分けるよう案内する
        const kinds = ["components", "tables", "assumptions", ...Object.keys(LIST_KINDS)]
        b.ids.forEach((id) =>
          need(
            all.has(id) || focusIds.has(id),
            at,
            kinds.includes(id)
              ? `\`${id}\` は種類の名前なので、ID と並べて書けません。別の \`\`\`devview ${id}\`\`\` に分けてください`
              : /^[a-z]+$/.test(id)
                ? `参照 "${id}" がありません(種類の名前として書けるのは ${kinds.join(" / ")})`
                : `参照 "${id}" がありません。${candidates([...all, ...focusIds], id)}`,
          ),
        )
      }
      if (b.type === "arch" && b.inline !== undefined) {
        const r = parseInlineSpec(b.inline, spec)
        if ("error" in r) need(false, at, r.error)
        else if (r.kind === "flow") {
          for (const w of r.warnings) warnings.push({ path: at, message: `手順図の中身: ${w.path} ${w.message}` })
          // 文の [[F-1]] や devview image F-1 がどの手順図か決まるよう、その場の手順図の ID もデータの ID・ほかの囲みの手順図と重ねない
          for (const f of r.spec.flows) {
            const prev = inlineFlows.get(f.id)
            need(!all.has(f.id), at, `手順図の ID "${f.id}" はデータ(<id>.json)の ID と重なっています。その場の手順図には、データにない ID を付けてください`)
            need(prev === undefined, at, `手順図の ID "${f.id}" は ${prev} の囲みの手順図と重なっています。囲みごとに別の ID を付けてください`)
            inlineFlows.set(f.id, at)
          }
          const own = r.spec.flows.map((f) => f.id)
          b.ids.forEach((id) =>
            need(
              own.includes(id),
              at,
              `手順図 "${id}" がありません。手順図の囲みの \`\`\`devview の後ろには、描く手順図をこの囲みの flows の id で書きます(書かなければ全部を描きます)。${candidates(own, id)}`,
            ),
          )
        } else {
          for (const w of r.warnings) warnings.push({ path: at, message: `構成図の中身: ${w.path} ${w.message}` })
          const own = [...r.spec.components.map((c) => c.id), ...r.spec.zones.map((z) => z.id)]
          b.ids.forEach((id) =>
            need(
              own.includes(id),
              at,
              `コンポーネント "${id}" がありません。\`\`\`devview の後ろには、この囲みの JSON に書いたコンポーネント・ゾーンの id を書いてください(強調するコンポーネント)。${candidates(own, id)}`,
            ),
          )
        }
      } else if (b.type === "arch") b.ids.forEach((id) => need(comps.has(id) || zones.has(id), at, noComp(id, "```devview の後ろ", [...comps, ...zones])))
      if (b.type === "er") {
        b.ids.forEach((id) =>
          need(
            tableNames.has(id),
            at,
            id === "diff" && !tableNames.has(id)
              ? "`er diff` はなくなりました。変更(change)のあるテーブルは、いつも左右に分けて描きます。`diff` を消してください"
              : `テーブル "${id}" がありません。data.tables の name を書いてください。${candidates(tableNames, id)}`,
          ),
        )
        need(spec.data.tables.length > 0, at, "ER図に描くテーブルがありません。データの data.tables に書いてください")
        const drawn = b.ids.length ? spec.data.tables.filter((t) => b.ids.includes(t.name)) : spec.data.tables
        for (const t of drawn)
          for (const c of t.columns)
            if (c.change === "modified" && !c.before && !c.renamedFrom)
              warnings.push({ path: at, message: `${t.name}.${c.name} は変更(modified)ですが、変更前の値(before)がありません。何が変わったかを強調できません` })
      }
      if (b.type === "assumptions" && !spec.assumptions.length) warnings.push({ path: at, message: "```devview assumptions を置きましたが、データに前提(assumptions)がありません" })
      if (b.type === "diff") need(!!b.code.diff?.trim(), at, `${b.code.path} の差分が空です`)
      if (b.type === "states") {
        need(b.edges.length > 0, at, "```states の中に「状態 -> 状態: きっかけ」の行を書いてください")
        b.bad.forEach((k) =>
          warnings.push({
            path: `文書 ${b.line + k + 1} 行目`,
            message: "状態遷移の行は「状態 -> 状態: きっかけ」の形で書いてください(状態を持つ列は「column: テーブル名.列名」の行)",
          }),
        )
        b.edges.forEach(
          (e) =>
            e.from === STATE_EDGE_MARK &&
            e.to === STATE_EDGE_MARK &&
            errors.push({ path: at, message: "「[*] -> [*]」は書けません。[*] は始まり(左)か終わり(右)の片方に書いてください" }),
        )
        for (const e of b.edges)
          if (e.from !== STATE_EDGE_MARK && e.to !== STATE_EDGE_MARK) need(!!e.label.trim(), at, `${e.from} から ${e.to} に移るきっかけを「: 支払い完了」のように書いてください`)
        if (b.column) checkStatesColumn(spec, b.column, stateNames(b.edges), at, errors, warnings)
        // 列に結んだ図は列の値が状態なので、流用の疑いは見ない。手順図はデータがなくても囲みの JSON で書けるので、そちらへ案内する
        const acts = b.column ? [] : actionStates(b.edges)
        if (acts.length)
          warnings.push({
            path: at,
            message: `状態遷移図の状態 ${stateNames(b.edges).length} つのうち ${acts.length} つ(「${acts.slice(0, 2).join("」「")}」など)が、処理の段(動作)に見えます。状態遷移図は1つのものが取る状態(公開中・配信停止など)の移り変わりを描きます。コンポーネントどうしの処理の流れなら手順図にしてください(データの JSON を作らなくても、\`\`\`devview の囲みに components と flows の JSON を書けば、その場の手順図になります)`,
          })
      }
      if (b.type === "chart") {
        need(b.chart.series.length > 0 && b.chart.rows.length > 1, at, "```chart の1行目に「時刻 | 系列」の見出し、続けて「時刻 | 値」の行を2行以上書いてください")
        b.bad.forEach((k) =>
          warnings.push({ path: `文書 ${b.line + k + 1} 行目`, message: "グラフの行の値が数として読めません(値のない所はセルを空にすれば、その点を描かずに線を切ります)" }),
        )
        b.wide.forEach((k) =>
          warnings.push({
            path: `文書 ${b.line + k + 1} 行目`,
            message: `グラフの行のセルが、見出しの系列(${b.chart.series.length} つ)より多くあります。多い分は描かれません。見出しに系列を足すか、セルを減らしてください`,
          }),
        )
        b.badSide.forEach((k) =>
          warnings.push({
            path: `文書 ${b.line + k + 1} 行目`,
            message:
              "しきい値の4つ目は危険な側です。上回ったら危ないなら above、下回ったら危ないなら below と書いてください(系列を省くときは「= 98.5 | 下回ったら戻す | | below」)",
          }),
        )
        // しきい値を系列の列に書くと、データの線と同じ実線で描かれ、危険な側の網・超えた点の値・吹き出しの余裕が出ない
        b.chart.series.forEach((name, i) => {
          const vs = b.chart.rows.map((r) => r.values[i])
          need(hasSeriesUnit(name), at, `グラフの「${name}」に「売上(万円)」のように系列名と単位を書いてください。無次元の値は「指数(無次元)」のように書きます`)
          need(vs.some(Number.isFinite), at, `グラフの「${name}」に値がありません`)
          if (/しきい値|閾値|目標|上限|下限|SLO/i.test(name) && vs.length > 1 && vs.every((v) => v !== null && v === vs[0]))
            warnings.push({
              path: at,
              message: `系列「${name}」は全部の行が同じ値です。しきい値なら列ではなく「= ${vs[0]} | ラベル | | below」(上回ったら危ないなら above)の行で書いてください`,
            })
        })
        b.chart.events.forEach(
          (e) =>
            chartPos(b.chart, e.at) >= 0 ||
            warnings.push({ path: at, message: `出来事の時刻 "${e.at}" が、グラフの行の時刻の範囲にありません(読めないか、最初の行より前・最後の行より後)` }),
        )
        b.chart.rows.forEach((r) =>
          r.bands?.forEach((band, i) => {
            const v = r.values[i]
            if (band && (band[0] > band[1] || (v !== null && (v < band[0] || v > band[1]))))
              warnings.push({ path: at, message: `"${r.at}" の「${b.chart.series[i]}」の信頼区間 [${band[0]}..${band[1]}] は、下限・値・上限の順に並べてください` })
          }),
        )
        b.chart.ranges.forEach((r) => {
          const bad = [r.from, r.to].filter((t) => chartPos(b.chart, t) < 0)
          if (bad.length)
            warnings.push({
              path: at,
              message: `範囲の時刻 ${bad.map((t) => `"${t}"`).join("・")} が、グラフの行の時刻の範囲にありません(読めないか、最初の行より前・最後の行より後)`,
            })
          else if (chartPos(b.chart, r.from) >= chartPos(b.chart, r.to)) warnings.push({ path: at, message: `範囲 "${r.from}..${r.to}" は、開始を終了より前に書いてください` })
        })
        b.chart.limits.forEach((l) => {
          if (!l.series) return
          const hits = limitMatches(b.chart, l.series)
          if (!hits.length) warnings.push({ path: at, message: `しきい値の系列 "${l.series}" が見出しにありません(書けるのは ${b.chart.series.join(" / ")})` })
          else if (hits.length > 1)
            warnings.push({
              path: at,
              message: `しきい値の系列 "${l.series}" が ${hits.map((i) => b.chart.series[i]).join(" / ")} に当たります。どれか1つの名前を書いてください(今は ${b.chart.series[hits[0]]} のグラフに引きます)`,
            })
        })
        if (b.unknown.length)
          warnings.push({ path: at, message: `\`\`\`chart の後ろの ${b.unknown.map((w) => `"${w}"`).join("・")} は読めません(書けるのは ${CHART_WORDS.join(" / ")})` })
        if (b.chart.series.length > CHART_COLORS)
          warnings.push({
            path: at,
            message: `系列が ${b.chart.series.length} つあり、色が ${CHART_COLORS} つを超えて繰り返されます(7つ目からは同じ色の点線)。系列をまとめるか、グラフを分けてください`,
          })
        if (b.chart.stacked) {
          if (b.chart.series.length < 2) warnings.push({ path: at, message: "```chart stacked は内訳を積み上げる書き方です。系列を2つ以上書いてください" })
          if (b.chart.rows.some((r) => r.values.some((v) => v !== null && v < 0)))
            warnings.push({ path: at, message: "```chart stacked に負の値があります。積み上げでは負の値を正しく描けないので、stacked を外してください" })
          if (b.chart.rows.some((r) => r.bands)) warnings.push({ path: at, message: "```chart stacked では信頼区間の帯は描きません。帯を見せるなら stacked を外してください" })
          // 積み上げでは空のセルを 0 として積む(線を切ると上の系列が宙に浮く)。見込みの書き方は実績の最後の行を両方の列に書くので、その行が二重に積まれる
          if (b.chart.series.some((x) => SERIES_FORECAST.test(x)))
            warnings.push({
              path: at,
              message:
                "```chart stacked に「(見込み)」の系列があります。積み上げでは空のセルを 0 として積むので、実績と見込みの両方に書いた行が二重に数えられます。見込みは stacked を外したグラフで見せてください",
            })
        }
        if (b.chart.waterfall) {
          const c = b.chart
          if (c.stacked) warnings.push({ path: at, message: "```chart waterfall と stacked は一緒に書けません。増減の内訳なら waterfall だけにしてください" })
          if (c.series.length !== 1) warnings.push({ path: at, message: "```chart waterfall の値は1列です。1行目は「項目 | 値(万円)」のように2列で書いてください" })
          if (c.rows.length < 3)
            warnings.push({ path: at, message: "```chart waterfall は「開始 | 120」、増減の行(「NAT 削減 | -18」のように符号付き)、最後に「合計 | 102」の3行以上で書いてください" })
          if (c.limits.length || c.events.length || c.ranges.length || c.rows.some((r) => r.bands))
            warnings.push({ path: at, message: "```chart waterfall では、しきい値(=)・出来事と範囲(@)・信頼区間の帯は描きません" })
          // 知らせるのは最初に合わない行だけ。符号を落とした増減の行は途中の合計に読まれ、そこから後の合計がみな、書き手の書いていない数と比べて合わなくなる(警告が連鎖する)。
          // その行を増減として読めば後の合計まで合うなら、そう言う(どの数と比べたのかわからない警告より、直し方がそのまま読める)
          const mismatch = (cc: Chart) => waterfallBars(cc).find((w) => w.expected !== undefined && !sameSum(w.expected, w.value))
          const w = mismatch(c)
          if (w) {
            const r = c.rows[w.row]
            const path = r.k === undefined ? at : `文書 ${b.line + r.k + 1} 行目`
            const fix =
              w.row < c.rows.length - 1
                ? [-1, 1].find((sign) => !mismatch({ ...c, rows: c.rows.map((x, i) => (i === w.row ? { ...x, values: [sign * w.value], delta: true as const } : x)) }))
                : undefined
            warnings.push({
              path,
              message:
                fix !== undefined
                  ? `増減グラフの "${w.label}" の ${w.value} を増減(${signedNum(fix * w.value)})として読めば、後の合計まで合います。増減の行なら、値に符号を付けて ${signedNum(fix * w.value)} と書いてください`
                  : `増減グラフの "${w.label}" の ${w.value} は、ここまでの増減を足した ${+w.expected!.toFixed(6)} と合いません(増減の行のつもりなら、値に + か - の符号を付けてください)`,
            })
          }
        }
      }
      if (b.type === "trace") {
        need(b.spans.length > 0, at, "```trace の中に「区間 | 始まり | 長さ」の行を書いてください(数は ms。s・min を付けてもよい)")
        b.bad.forEach((k) =>
          warnings.push({
            path: `文書 ${b.line + k + 1} 行目`,
            message: "トレースの行は「区間 | 始まり | 長さ | slow」の形で数を書いてください。長さは0以上、単位は省略時に ms です(例: 500µs・120s・7min)",
          }),
        )
        for (const span of b.spans) if (span.colorWarning) warnings.push({ path: `文書 ${b.line + (span.row ?? 0) + 1} 行目`, message: span.colorWarning })
        // 入れ子の区間は親の区間の中で起きる。評価で、親(普通の日の全体)より後ろまで伸びる子を書き、材料の読み違いが図に出たまま気づかれなかった
        for (const x of traceOverflows(b.spans))
          warnings.push({
            path: `文書 ${b.line + (x.child.row ?? 0) + 1} 行目`,
            message: `トレースの区間 "${x.child.name}"(${spanRange(x.child)})が、親の "${x.parent.name}"(${spanRange(x.parent)})の範囲を超えています。始まり・長さか、字下げ(親子)を見直してください`,
          })
      }
      if (inSelect.has(b) && b.type === "select")
        need(false, at, (b.presentation ?? "select") + " はほかの項目の中に置けません。deck・directory・select は入れ子にせず分けてください")
      if (inSelect.has(b) && b.type === "assumptions")
        warnings.push({
          path: at,
          message: "前提は常に読めるように、項目の外に置いてください",
        })
      if (b.type === "select") {
        const kind = b.presentation ?? "select"
        if (b.closedBy)
          need(false, at, `${kind} の中の ${b.closedBy} の閉じで外側も閉じています。外側は \`\`\`\`${kind} のように内側より多いバッククォートで開き、同じ数で閉じてください`)
        else {
          if (b.columns)
            need(
              !!b.title && b.columns.length > 0 && new Set(b.columns).size === b.columns.length && b.columns.every(Boolean),
              at,
              "directory の題に続けて | で区切り、重複しない列名を指定してください",
            )
          need(!b.lead.trim(), at, kind + " の中身は「--- 項目の名前」の行から始めてください(最初の区切りより前の中身は、どの項目にも入りません)")
          need(b.items.length >= 2, at, kind + " には「--- 項目の名前」の行で項目を2つ以上書いてください")
          const names = new Set<string>()
          for (const x of b.items) {
            need(!!x.name.trim(), `文書 ${x.line} 行目`, `${kind} の項目に名前を書いてください`)
            need(!names.has(x.name), `文書 ${x.line} 行目`, `項目の名前「${x.name}」が同じ ${kind} の中で重なっています。項目ごとに違う名前にしてください`)
            names.add(x.name)
            if (b.columns)
              need(
                !!x.name && x.values?.length === b.columns.length && x.values.every(Boolean),
                `文書 ${x.line} 行目`,
                "directory の項目名と各列の値を | で区切り、列数を合わせてください",
              )
            if (x.split !== undefined) need(x.split > 0 && x.split < x.parts.length, `文書 ${x.line} 行目`, "スライドの --- の左右に内容を置いてください")
            need(x.parts.length > 0 || !!b.columns || !!x.contents, `文書 ${x.line} 行目`, `項目「${x.name}」に中身がありません。見せる部品か文を書いてください`)
          }
        }
      }
      if (b.type === "compare") {
        if (b.closedBy)
          need(
            false,
            at,
            `\`\`\`compare の中の \`\`\`${b.closedBy} の囲みの閉じの行で、前後の比較が閉じています。中に囲みを置くときは、前後の比較の外側を \`\`\`\`compare のように4つ以上の \` で囲み、閉じも同じ数にしてください`,
          )
        else {
          need(
            b.heads.every(Boolean) && b.heads[0] !== b.heads[1] && !!b.condition.trim(),
            at,
            "```compare 変更前 | 変更後 | 同じ写真を1枚送信 のように、異なる左右の見出しと共通の比較条件を書いてください",
          )
          need(
            b.sides.every((s) => !!s.trim()),
            at,
            "```compare の中を --- の行で分けて左右の両方に内容を書いてください",
          )
        }
      }
      if (b.type === "image-notes") {
        need(!!b.path, at, "```image の1行目に、注釈を付ける画像を ![説明](パス) で書いてください")
        for (const l of b.bad)
          need(false, `文書 ${l} 行目`, "注釈の行は「x y | 注釈」か「x y 幅 高さ | 注釈」で書いてください。x・y は指す所の、画像の左上からの位置(画像の幅・高さに対する %)です")
        for (const x of b.notes) {
          const where = `文書 ${x.line} 行目`
          const inside = (v: number) => v >= 0 && v <= 100
          need(inside(x.x) && inside(x.y), where, `注釈の位置 ${x.x} ${x.y} が画像の外です。画像の左上を 0 0、右下を 100 100 とする % で書いてください`)
          if (x.w !== undefined && x.h !== undefined)
            need(
              x.w > 0 && x.h > 0 && x.x + x.w <= 100 && x.y + x.h <= 100,
              where,
              `注釈の範囲(${x.x} ${x.y} から幅 ${x.w} 高さ ${x.h})が画像からはみ出すか、大きさが 0 です。範囲は画像の中に収めてください`,
            )
          need(x.text !== "", where, "注釈の文を | の後ろに書いてください")
          if (x.tone !== undefined)
            need(
              (IMAGE_NOTE_TONES as readonly string[]).includes(x.tone),
              where,
              `"${x.tone}" は注釈の色の言葉ではありません。| の前に ${IMAGE_NOTE_TONES.join("・")} のどれかを書くか、既定の色なら何も書かないでください`,
            )
        }
        // 注釈のない画像は、1行の ![説明](パス) で足りる(囲みにする理由がない)
        if (b.path && !b.notes.length && !b.bad.length)
          warnings.push({ path: at, message: "```image に注釈の行がありません。注釈を付けないなら、1行の ![説明](パス) で貼ってください" })
      }
      if (b.type === "preview") {
        const url = URL.parse(b.url)
        need(!!b.title, at, "preview の本文の1行目にサイトの名前を書いてください")
        need(url?.protocol === "https:" && !url.username && !url.password, at, "preview の後に HTTPS のサイトURLを指定してください")
      }
      if (b.type === "calendar" || b.type === "progress" || b.type === "flowchart") errors.push(...b.issues)
      if (isLane(b)) for (const x of laneWarnings(b)) (x.error ? errors : warnings).push({ path: x.path, message: x.message })
      if (b.type === "figure" && (b.figure.kind === "pie" || b.figure.kind === "sankey"))
        need(!!b.figure.unit, at, "量の列に「費用(万円)」のように単位を書いてください。円グラフの割合はすべての値に % を付けても表せます")
      if (b.type === "figure")
        for (const x of b.issues) (x.error ? errors : warnings).push({ path: x.line === undefined ? at : `文書 ${b.line + x.line + 1} 行目`, message: x.message })
      // 表の合計の行(最後の行の1列目が「合計」「計」)が、数値の列の和と合うか(ビューアが太字で区切って合計として見せるので、合わないと読み手が誤った合計を信じる)
      if (b.type === "md")
        for (const t of docTables(b))
          for (const g of tableSumGaps(t.rows.map((r) => r.cells)))
            warnings.push({
              path: `文書 ${t.line} 行目`,
              message: `表の「${g.column}」の合計 ${g.written} が、上の行の和 ${g.sum} と合いません(和を取らない列なら、合計の行のその列は空か - にしてください)`,
            })
      if (b.type === "tree" || b.type === "timeline" || b.type === "stats") need(b.items.length > 0, at, `${b.type} の中に表示する項目を書いてください`)
      if (b.type === "timeline")
        b.items.forEach(
          (x, k) =>
            (x.at.trim() && x.text.trim()) ||
            errors.push({
              path: `文書 ${b.line + (x.row ?? k) + 1} 行目`,
              message: "時系列の行に時刻か出来事がありません。行の頭に時刻を書き、「時刻 | 出来事」か「時刻 | 段階 | 出来事」の形にしてください",
            }),
        )
      if (b.type === "stats")
        b.items.forEach((x, k) => {
          const where = `文書 ${b.line + (x.row ?? k) + 1} 行目`
          if (!x.value.trim() || !x.label.trim()) errors.push({ path: where, message: "指標のカードの行は「値 | 説明 | 補足 | good/bad/warn」の形で、説明まで書いてください" })
          if (x.badTone)
            warnings.push({
              path: where,
              message: `良し悪しの「${x.badTone}」は読めないので、色が付きません。4つ目の欄は ${[...STAT_TONES].join(" / ")} のどれかにするか、空にしてください`,
            })
        })
    }
    // 段落ごと部品を繰り返していれば、その段落の数の読み上げ(statDuplicates・proseRepeats)は重ねて知らせない(段落を消せば全部が直る)
    const repeated = partRepeats(spec, blocks)
    const inRepeated = (line: number) => repeated.some((r) => r.line <= line && line <= r.end)
    for (const d of repeated)
      warnings.push({
        path: `文書 ${d.line} 行目`,
        message: `この${d.what}は直${d.side}の${d.part}と同じ内容を繰り返しています。${d.part}に任せて、${d.part}から読み取れない判断・理由だけを書いてください`,
      })
    // 指標のカードの値が、文書のほかの所かデータにも出ていれば知らせる(表の件数・影響・経緯に出る数をカードで数え直すと、
    // 同じ数を2か所で読ませる。グラフ・トレースは statDuplicates が照らさない)
    for (const d of statDuplicates(spec, blocks).filter((x) => !inRepeated(Number(/^文書 (\d+) 行目$/.exec(x.at)?.[1] ?? -1))))
      warnings.push({
        path: `文書 ${d.line} 行目`,
        message: `指標のカードの「${d.value}」が、${d.at}にも出ています。1つの数は1か所に置き、表・影響・未決事項に出る数はカードで数え直さないでください(グラフ・トレースとは重なってよい)`,
      })
    for (const d of proseRepeats(spec, blocks).filter((x) => !inRepeated(x.line)))
      warnings.push({
        path: `文書 ${d.line} 行目`,
        message: `地の文の「${d.values.join("」「")}」が、${d.at}にも出ています。部品の数は地の文で読み上げず、何を見るかだけを書いてください(結論で要るなら [[ID]] で部品を指す)`,
      })
    // 前提は1か所にまとめて出す。2つ目からは同じ前提が重ねて出るだけなので、ビューアは最初の所にだけ出す
    blocks
      .filter((b) => b.type === "assumptions")
      .slice(1)
      .forEach((b) => warnings.push({ path: `文書 ${b.line} 行目`, message: "```devview assumptions が2つ以上あります。前提は最初の所にだけ出るので、1つにしてください" }))
    // 文の中のリンク [文](#行き先) は、要素の ID か文書の見出し(ビューアが足す「決めてほしいこと」「前提」も含む)へ移る。
    // 見出しの id と照らし方はビューアと同じ(docHeadings・matchHeading)。どちらでもなければ押しても動かない
    // 見出しはページごと(ほかのページの見出しへは、そのページへのリンクの # で移る)。前提の節を終わりに足すのは最初のページだけ
    const elsewhere = byPage.slice(1).some((bl) => bl.some((b) => b.type === "assumptions"))
    const headsOf = byPage.map((bl, k) => docHeadings(spec, bl, [...all, ...focusIds], k === 0 && !elsewhere))
    const places = pagePlacements(spec)
    const pageIds = pages.map((p) => p.id)
    const known = pageIds.slice(1).map((p) => pageFile(spec.feature.id, p))
    byPage.forEach((bl, k) => {
      const toc = headsOf[k].filter(inToc)
      const labels = new Set(toc.length >= 2 ? toc.map((h) => h.text) : [])
      if (pages.length > 1) labels.add(pages[k].title)
      for (const label of labels) {
        if (longNavLabel(label))
          warnings.push({
            path: pageFile(spec.feature.id, pages[k].id),
            message: `目次「${label}」は全角${tocLimit}字（半角${tocLimit * 2}字）以内にしてください。見出しやページ名には話題だけを残し、説明は本文に移してください`,
          })
      }
      for (const l of docLinks(bl)) {
        const at = `文書 ${l.line} 行目`
        if (l.href.startsWith("#")) {
          let t = l.href.slice(1)
          try {
            t = decodeURIComponent(t)
          } catch {
            /* 手で書いた不正なエンコードはそのまま照らす */
          }
          if (!all.has(t) && !focusIds.has(t) && !matchHeading(headsOf[k], t))
            warnings.push({
              path: at,
              message: `リンクの行き先 "#${t}" が、要素の ID にも見出しにもありません(見出しへは、見出しの id(例: 手順-a)か、見出しの文字を空白・記号なしで書きます)`,
            })
          continue
        }
        const to = pageLink(spec.feature.id, l.href)
        // ページでも外の URL(ビューアがリンクにする https?://)でもない行き先(file://・絶対パス・~・../・ほかの .md やファイルへの相対パス・
        // vscode:// のようなエディタで手元のファイルを開く URL)は、HTML を渡した先にないファイルを指す。押しても開けないうえ手元のパスを人に見せるので誤りにする
        // メール(mailto:)・電話(tel:)は手元のファイルではない(ビューアはリンクにせず文字のまま出す)
        if (!to && !/^https?:\/\//i.test(l.href) && !/^(mailto|tel):/i.test(l.href))
          errors.push({
            path: at,
            message: `リンクの行き先 "${l.href}" は手元のファイルを指しています。HTML を渡した先では開けないので、文書の中(#要素の ID・#見出し・${pageFile(spec.feature.id, "<page>")} のページ)か外の URL(https://…)にしてください`,
          })
        if (!to) continue
        const j = pageIds.indexOf(to.page)
        if (j < 0) {
          errors.push({
            path: at,
            message: `リンク先のページ ${pageFile(spec.feature.id, to.page)} がありません。${known.length ? `この文書のページは ${[pageFile(spec.feature.id, ""), ...known].join(" / ")} です` : `ページは ${pageFile(spec.feature.id, "<page>")}(<page> は英小文字のスラッグ)のファイルに書きます`}`,
          })
          continue
        }
        if (to.hash && !places[j].placed.has(to.hash) && !places[j].drawn.has(to.hash) && !matchHeading(headsOf[j], to.hash))
          errors.push({
            path: at,
            message: `リンクの行き先 "${l.href}" の "#${to.hash}" が、${pageFile(spec.feature.id, to.page)} の見出しにも、そのページに置いた要素にもありません(要素は置いたページへ、見出しはそのページの見出しの id か文字で書きます)`,
          })
      }
    })
    // 本文の「手順 N」は、手順図の手順の数を超えない(再生の番号や図の線のラベルと照らして読まれるので、ずれると辿れない)
    const most = Math.max(0, ...spec.flows.map((f) => flowScenes(f.steps).scenes.length))
    if (spec.flows.length)
      for (const b of allBlocks(blocks))
        if (b.type === "md")
          b.text.split("\n").forEach((l, k) => {
            for (const m of l.matchAll(/手順\s*([0-9０-９]+)/g)) {
              const n = Number(m[1].replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)))
              if (n > most)
                warnings.push({
                  path: `文書 ${b.line + k} 行目`,
                  message: `文書の「${m[0]}」に当たる手順がありません(手順図の手順は多くて ${most} 個)。番号を直すか、再生の番号ではないなら「手順」と書かずに言い換えてください`,
                })
            }
          })
    // 字数の上限はページごと(ページに分けるのは、1ページの上限を越えるときと降りる先を作るときだけ)
    byPage.forEach((bl, k) => {
      const prose = docProse(pages[k].doc, bl)
      if (prose > MAX_DOC_CHARS)
        warnings.push({
          path: k ? pageFile(spec.feature.id, pages[k].id) : "doc",
          message: `${k ? "このページ" : "文書"}の全体(表・注記・チェックリストを含む)が ${prose} 字あります。結論を先に、${MAX_DOC_CHARS} 字までに絞り、細部は部品に任せてください(表・注記の補足から削る)${pages.length > 1 || prose > MAX_DOC_CHARS * 1.5 ? "。細部を読み手が自分で開いて読むなら、別のページ(<id>.<page>.md)に分けてリンクしてもよい" : ""}`,
        })
    })
    checkPages(spec, pages, places, warnings, errors)
    const shown = docMentions(spec, blocks)
    // 文書だけで全部わかるように、詳しい中身は押して開かせず、部品として文書に置く。[[ID]] のチップは名前だけなので、それだけでは中身が出ない
    const placed = docMentions(spec, blocks, false)
    // コンポーネント・ゾーンは構成図や手順図の材料なので、文書に名指しで出てこなくてよい。
    // ただしチップで名指ししたのにどの図にも描かれていなければ、ほかの要素と同じく知らせる(名前だけで、どこにあるか見せられない)
    const drawn = drawnComponents(spec, blocks, placed)
    // 結果の一覧は照合の行に名前と結果を出すだけで、API の項目やテーブルの列は出ない。評価で、データに書いた API・テーブルを一覧の行だけで済ませ、
    // 実装レビューの型が求める変更前後のカードが落ちた(どちらも「文書に出てきた」と数えて知らせなかった)
    const carded = docMentions(spec, blocks, false, false)
    // 種類の名前を1つだけ書いた囲みは一覧(や全体の図)として読むので、同じ名前の要素があっても、その要素の部品にはならない。
    // その要素がほかの所で出ていれば、書き手は一覧のつもりなので知らせない
    for (const b of allBlocks(blocks)) {
      const word =
        b.type === "list"
          ? b.what
          : b.type === "arch" && !b.inline && !b.ids.length
            ? "components"
            : b.type === "er" && !b.ids.length
              ? "tables"
              : b.type === "assumptions"
                ? "assumptions"
                : ""
      if (word && all.has(word) && !placed.has(word) && !drawn.has(word))
        warnings.push({
          path: `文書 ${b.line} 行目`,
          message: `\`\`\`devview ${word} は種類の名前として読まれ、要素 "${word}" の部品にはなりません。その要素の id を種類の名前と重ならない名前(例: ${word}-server)に変えてください`,
        })
    }
    for (const x of elements(spec)) {
      // 図(view)は段階に添付して使うので、文書に置かなくてよい(使われない図は上で知らせる)
      if (x.kind === "view") continue
      if (x.kind === "component" || x.kind === "zone") {
        if (shown.has(x.id) && !drawn.has(x.id))
          warnings.push({
            path: x.path,
            message: `${x.id} は文の中のチップで名前が出るだけで、文書のどの図にも描かれていません。構成図(\`\`\`devview components か \`\`\`devview ${x.id})を置いてください`,
          })
        continue
      }
      if (!shown.has(x.id)) warnings.push({ path: x.path, message: `${x.id} は文書に出てきません。文書に置くか、データから消してください` })
      else if (!placed.has(x.id))
        warnings.push({ path: x.path, message: `${x.id} は文の中のチップで名前が出るだけで、中身が文書にありません。読む流れの所に \`\`\`devview ${x.id} で置いてください` })
      // 消した API・テーブルは、一覧の行で消えたことが分かれば足りる
      else if ((x.kind === "endpoint" || x.kind === "table" || x.kind === "bucket") && x.change !== "removed" && !carded.has(x.id))
        warnings.push({
          path: x.path,
          message: `${x.id} は実装レビューの結果の一覧に行が出るだけで、${x.kind === "endpoint" ? "API の項目" : "列"}が文書にありません。変わった所が見えるよう、注目点の近くに \`\`\`devview ${x.id} で置いてください`,
        })
    }
    spec.review?.focus.forEach((f, i) => {
      if (!shown.has(f.id)) warnings.push({ path: `review.focus.${i}`, message: `${f.id} は文書に出てきません` })
      else if (!placed.has(f.id))
        warnings.push({
          path: `review.focus.${i}`,
          message: `${f.id} は文の中のチップで名前が出るだけで、中身が文書にありません。読む流れの所に \`\`\`devview ${f.id} で置いてください`,
        })
    })
    if (spec.review) {
      if (!blocks.some((b) => b.type === "list" && b.what === "review"))
        warnings.push({ path: "doc", message: "実装レビューの文書には、結果の一覧(```devview review)を入れてください" })
      spec.review.items.forEach((r, i) => {
        if ((r.status === "diff" || r.status === "missing") && !shown.has(r.target))
          warnings.push({ path: `review.items.${i}`, message: `${r.target} は${r.status === "diff" ? "設計と違います" : "未実装です"}が、文書に出てきません` })
      })
    }
  }

  // ページの行は全部を1つの並びで数えたので、知らせる文の「文書 N 行目」をそのページのファイルの行に戻す
  if (pages.length > 1) {
    const back = (t: string) =>
      t.replace(/文書 (\d+) 行目/g, (m, n: string) => {
        const k = Math.floor(Number(n) / PAGE_LINES)
        return k && pages[k] ? `${pageFile(spec.feature.id, pages[k].id)} ${Number(n) % PAGE_LINES} 行目` : m
      })
    for (const x of [...errors, ...warnings]) {
      x.path = back(x.path)
      x.message = back(x.message)
    }
  }
  return { ok: errors.length === 0, spec, errors, warnings }
}

/**
 * ページの確かめ。最初のページからたどれないページ(リンクも降りる印もない)は誤り(読み手が開けない)。
 * 同じカードを2つのページに置いたら注意(同じ中身が2か所に出て、どちらが正か迷う)。子を持つ親の中身の図をどこにも置いていなければ注意(降りる印が出ない)。
 * 未決事項は最初のページに置く(冒頭だけで、決めてほしいことが分かるように)
 */
function checkPages(spec: Spec, pages: DocPage[], places: ReturnType<typeof pagePlacements>, warnings: Issue[], errors: Issue[]) {
  const id = spec.feature.id
  pages.slice(1).forEach((p) => {
    if (!PAGE_ID.test(p.id)) errors.push({ path: pageFile(id, p.id), message: `ページの名前 "${p.id}" は英小文字で始まる英小文字・数字・- のスラッグにしてください` })
  })
  if (pages.length > 1)
    for (const p of pageOrder(spec).unreachable)
      errors.push({
        path: pageFile(id, p),
        message: `${pageFile(id, p)} は最初のページからたどれません。どこかのページに [文](${pageFile(id, p)}) のリンクを置くか、このページに親の中身の図(\`\`\`devview <親>)を置いてください`,
      })
  const comps = new Set([...spec.components.map((c) => c.id), ...spec.zones.map((z) => z.id)])
  const seen = new Map<string, string>()
  for (const x of places)
    for (const e of x.placed) {
      if (comps.has(e)) continue
      const prev = seen.get(e)
      if (prev === undefined) seen.set(e, x.page)
      else if (prev !== x.page)
        warnings.push({
          path: pageFile(id, x.page),
          message: `${e} が ${pageFile(id, prev)} と ${pageFile(id, x.page)} の両方に置かれています。カードは1つのページに置き、ほかのページからは [[${e}]] のチップで指してください`,
        })
    }
  const drills = drillPages(spec)
  const parents = parentIds(spec)
  spec.components.forEach((c, i) => {
    if (parents.has(c.id) && !drills.has(c.id))
      warnings.push({
        path: `components.${i}`,
        message: `${c.id} は子(parent が ${c.id} のコンポーネント)を持ちますが、中身の図(\`\`\`devview ${c.id})がどのページにもありません。全体の図の ${c.name} の箱に降りる印が出ず、子が描かれません。中身を見せるなら、置くページ(例: ${pageFile(id, c.id.replace(/[^a-z0-9-]/g, "") || "detail")})に \`\`\`devview ${c.id} を置いてください`,
      })
  })
  if (pages.length > 1)
    spec.questions.forEach((q, i) => {
      const at = places.filter((x) => x.placed.has(q.id)).map((x) => x.page)
      if (at.length && !at.includes(""))
        warnings.push({
          path: `questions.${i}`,
          message: `${q.id} は ${pageFile(id, at[0])} に置かれています。未決事項は最初のページ(${pageFile(id, "")})に置いてください(冒頭だけで、決めてほしいことが分かるように)`,
        })
    })
}
