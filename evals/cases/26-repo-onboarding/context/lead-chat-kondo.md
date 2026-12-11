# 近藤(リード)のチャットから(#hakobi-dev、11 月〜12 月)

- 新人にはまず packages/domain の `slot.ts` と `booking.ts` を読んでもらうのがいい。配送の枠と予約の決まりが全部ここにある。画面や API はこれを呼んでいるだけ。
- その次は services/booking の `routes/bookings.ts` → `usecases/createBooking.ts`。予約が1件できるまでを追うと全体がつながる。
- dispatch が Go なのは、割り当ての計算(数千台のドライバー × 数万件の配送の組み合わせ)が重くて、2024 年に TypeScript から書き直したから。ADR-014 に経緯がある。
- モノレポにしたのは、packages/domain の型を web・admin・driver・booking で共有したかったから(ADR-003)。枠の決まりがアプリごとにずれて事故になったことがある。
- booking と dispatch は直接呼び合わず、予約ができたら Redis Streams にイベントを積み、dispatch が拾う。
- legacy/ は読まなくていい。消し忘れ。
- main に直接 PR。develop はもうない。
