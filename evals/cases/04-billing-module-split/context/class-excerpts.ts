// apps/core/src/billing/BillingService.ts(抜粋)
export class BillingService {
  constructor(
    private db: Db,
    private contracts: ContractRepository, // 契約のテーブルを直接読む
    private members: MemberRepository,
    private gateway: PaymentGatewayClient,
    private proration: ProrationCalculator,
    private usage: UsageAggregator,
  ) {}

  /** 契約から請求書を作る。ContractService からも呼ばれる */
  async createInvoice(contractId: number, period: Period, opts?: { prorate?: boolean }): Promise<Invoice> {
    const c = await this.contracts.findRaw(contractId) // discount_rate, plan_id, started_on などの列をそのまま
    const lines = [this.planLine(c, period), ...(await this.usage.linesFor(c.member_id, period))]
    if (opts?.prorate) lines.push(...this.proration.adjust(c, period))
    /* ... 120 行 ... */
  }

  /** プラン変更。契約の更新と請求の調整を同じトランザクションで */
  async changePlan(contractId: number, newPlanId: number, at: Date) {
    await this.db.tx(async (tx) => {
      await tx.query(sql`UPDATE contracts SET plan_id = ${newPlanId} WHERE id = ${contractId}`) // 契約を billing が直接書く
      await this.createInvoice(contractId, periodOf(at), { prorate: true })
    })
  }

  async recordPayment(invoiceId: number, amount: Money) { /* 入金の消し込み */ }
  async sendDunning(invoiceId: number) { /* 督促 */ }
}

// apps/core/src/contracts/ContractService.ts(抜粋)
export class ContractService {
  constructor(private db: Db, private billing: BillingService, private repo: ContractRepository) {}

  async cancel(contractId: number, on: Date) {
    await this.repo.update(contractId, { status: "cancelling", ends_on: on })
    await this.billing.createInvoice(contractId, finalPeriod(on), { prorate: true }) // 最終月の日割り
  }

  async changePlan(contractId: number, newPlanId: number, at: Date) {
    // BillingService.changePlan と処理がほぼ同じ。管理画面はこちら、入居者向け API は billing の方を呼ぶ
    await this.repo.update(contractId, { plan_id: newPlanId })
    await this.billing.createInvoice(contractId, periodOf(at), { prorate: true })
  }
}

// apps/core/src/billing/types.ts(抜粋)
export type Invoice = {
  id: number
  contractId: number
  memberId: number
  lines: InvoiceLine[]
  total: Money
  status: "draft" | "issued" | "paid" | "overdue" | "void"
}
export type InvoiceLine = { kind: "plan" | "usage" | "proration" | "adjustment"; description: string; amount: Money }

// apps/core/src/contracts/types.ts(抜粋)
export type Contract = {
  id: number
  memberId: number
  planId: number
  discountRate: number // billing が直接読む
  status: "active" | "cancelling" | "ended"
  startedOn: string
  endsOn?: string
}
