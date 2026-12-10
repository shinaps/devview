# ADR 0021(下書き): 請求を core の中のモジュールとして境界づける

状態: 下書き / 作成: 吉川 / 2026-11-26

## 背景

- 2026-11 の二重請求(入居者 37 社、計 412 万円を二重に請求し返金)。管理画面のプラン変更(ContractService.changePlan)と、入居者向け API のプラン変更(BillingService.changePlan)が別々の実装で、両方から日割りの請求書が作られた。
- billing ⇄ contracts の相互の import が 85。テーブルも互いに直接読み書きしている。

## 決めること

core を 1 つのデプロイのまま(モジュラーモノリス)、`contracts` と `billing` の境界をはっきりさせる。別サービスへの切り出しはこの ADR では扱わない。

## 案

- 請求は「契約」の内部の列を読まない。contracts が `ContractSnapshot`(請求に要る値だけ: 契約 ID・会員・プラン・単価・割引・期間)を公開し、billing はそれだけを受け取る。
- プラン変更・解約は contracts だけが行い、変わったことを `ContractChanged`(同じプロセスの中のイベント)で billing に知らせる。billing が日割りの請求を作る。
- 利用の記録(会議室・ロッカー)は facilities が `UsageRecorded` を出し、billing が自分の `usage_records` に書く(facilities は billing のテーブルを書かない)。
- 決済代行のクライアントは billing の中の `payments` に寄せる。

## 段階(案)

1. 二重のプラン変更を 1 つにまとめる(BillingService.changePlan を消して ContractService に寄せる)
2. ContractSnapshot を作り、billing の contracts の直接参照を置き換える
3. facilities の usage_records への直接 INSERT をイベントに置き換える
4. import の向きを lint(依存のルール)で強制する

## 未決

- 同じプロセスの中のイベントを、同期で呼ぶか、トランザクションの後(outbox)に流すか。同期だと今と同じく 1 トランザクションで済むが、billing の失敗で契約の変更も巻き戻る。
- shared/utils.ts をどうするか。
