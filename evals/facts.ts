import { allBlocks, docPages, hasReviewRow, visibleMetrics, LIST_KINDS, specBlocks, type CodeRef, type Spec } from "../packages/schema/src/index.ts"

// JSON 全体を検索すると、未掲載の設計や参照先の名前だけで根拠があるように見える。
// 本文と、読者が開ける判断・影響・質問・レビューの記述だけを照合候補にする。
export function evidenceText(spec: Spec) {
  const text = [spec.feature.summary, ...docPages(spec).flatMap((p) => [p.title, p.doc]), ...spec.assumptions]
  const placed = new Set<string>()
  let review = false
  for (const b of allBlocks(specBlocks(spec))) {
    if (b.type === "embed") for (const id of b.ids) placed.add(id)
    if (b.type === "list") {
      if (b.what === "review") review = true
      else for (const id of LIST_KINDS[b.what].ids(spec)) placed.add(id)
    }
  }
  for (const d of spec.decisions) if (placed.has(d.id)) text.push(d.title, d.why, d.alt)
  for (const i of spec.impacts) if (placed.has(i.id)) text.push(i.when, i.then, i.why, i.scope, i.cost, i.reversibleWhy)
  for (const q of spec.questions)
    if (placed.has(q.id)) {
      text.push(q.text, q.reason, q.owner, q.due)
      for (const m of visibleMetrics(q))
        for (const o of q.options) {
          const value = o.values?.[m.name]
          if (value !== undefined) text.push(m.name + " " + value + (m.unit ?? ""))
        }
      for (const o of q.options) text.push(o.title, o.pros, o.cons)
    }
  const code = (refs: CodeRef[]) => refs.flatMap((r) => [r.path, r.diff])
  for (const f of spec.review?.focus ?? []) if (placed.has(f.id)) text.push(f.title, f.why, f.ask, ...code(f.code))
  if (review && spec.review) {
    text.push(spec.review.omitted)
    for (const r of spec.review.items) if (hasReviewRow(r)) text.push(r.note, ...code(r.code))
  }
  return text.filter(Boolean).join("\n")
}

// 対象は各 rubric の一部だけ。言い換えの意味まで推測せず、根拠の組を拾えなければ人に戻す。
const rules = [
  {
    id: "03-coupon-pr-review",
    topic: "クーポン上限と同時更新",
    check: (s: string) => /used_count|validateCoupon|redeem/.test(s) && /同時|競合|並行/.test(s) && /上限/.test(s),
    positive: "redeem で同時に更新すると上限を超える。",
    negatives: ["同時に更新すると上限を超える", "redeem で上限を確認する"],
  },
  {
    id: "10-security-review",
    topic: "流出の規模と委託先の業務停止",
    check: (s: string) => /2[.]7万|27000/.test(s) && /委託/.test(s) && /8(?:人|名|アカウント)/.test(s) && /ログイン|返金/.test(s),
    positive: "約2.7万人分が流出。委託の8人はログインできなくなる。",
    negatives: ["2.7万人分が流出", "委託の8人は返金できない"],
  },
  {
    id: "11-api-v2-breaking",
    topic: "iOS旧版への影響と停止の撤回",
    check: (s: string) => /iOS4/i.test(s) && /6[かヶカ箇]月/.test(s) && /410/.test(s) && /戻|撤回|復旧|再開|ロールバック/.test(s),
    positive: "iOS 4.x は更新不可。告知から6か月後に410を返す。旧APIに戻せる。",
    negatives: ["iOS 4.x は更新不可。6か月後に410", "6か月後に410。戻せる"],
  },
  {
    id: "06-payment-outage-postmortem",
    topic: "二重オーソリの件数と取消",
    check: (s: string) => s.split(/[。\n]/).some((line) => /二重.{0,6}オーソリ/.test(line) && /(?<![\d.])212件/.test(line) && /取り?消し?済(?:み)?(?!み|ではな|じゃな)/.test(line)),
    positive: "212 件 | 二重のオーソリ | 全件取り消し済み",
    negatives: ["二重のオーソリ 1,212件は全件取り消し済み", "二重オーソリ212件は未取消", "失敗212件。二重オーソリは取消済み", "二重オーソリ212件は全部取り消し済みではない"],
  },
  {
    id: "07-queue-backlog-runbook",
    topic: "二次当番の30分の起点は不明",
    check: (s: string) =>
      /30分[^。\n]{0,18}(?:二次|2次)[^。\n]{0,22}(?:電話|連絡|起こす)/.test(s) &&
      /30分[^。\n]{0,28}(?:起点|いつから|開始時点)[^。\n]{0,30}(?:不明|記載が?な[いく]|わからない|分からない)/.test(s) &&
      !/(?:検知|対応開始|発報)(?:時点|時)?から30分|迷ったら早めに起こす/.test(s),
    positive: "30 分で戻らなければ二次へ電話。30分の起点は資料に記載がなく不明。",
    negatives: [
      "検知から30分で二次に連絡。30分の起点は不明。",
      "二次の電話番号は不明。注文が30分遅れたらCSへ。",
      "30分で戻らなければ二次へ電話。30分の起点は不明。迷ったら早めに起こす。",
      "二次当番の一覧を参照。注文の通知が30分遅れたらCSへ。30分の起点は不明。",
    ],
  },
  {
    id: "08-search-latency",
    topic: "検索全体は300ms未達",
    check: (s: string) => s.split(/[。\n]/).some((line) => /(?:検索|search)全体[^。]{0,44}300ms[^。]{0,12}(?:未達(?!ではな|じゃな)|届いていない|届かない|超えている)/i.test(line)),
    positive: "GET /search 全体の p95 | 目標 300ms は未達",
    negatives: ["検索全体のp95は300msを達成", "キーワード検索が300ms未達。検索全体は達成", "検索全体は500msに届いていない", "検索全体は300ms未達ではない"],
  },
]

export function checkFacts(docs: Map<string, string>) {
  const normalize = (s: string) => s.normalize("NFKC").replace(/[ \t,*]/g, "")
  return rules.map(({ id, topic, check, positive, negatives }) => {
    const doc = docs.get(id)
    if (doc === undefined) throw Error(id + " の文書なし")
    if (!check(normalize(positive)) || negatives.some((s) => check(normalize(s)))) throw Error(topic + " の対照例で誤判定")
    return { topic, 対照例: 1 + negatives.length, 照合: check(normalize(doc)) ? "候補あり・要確認" : "候補なし・要確認" }
  })
}
