// 対象は各 rubric の一部だけ。言い換えの意味まで推測せず、根拠の組を拾えなければ人に戻す。
const rules = [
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
