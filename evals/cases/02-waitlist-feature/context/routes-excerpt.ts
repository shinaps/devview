// apps/api/src/routes/bookings.ts(抜粋) Hono on ECS Fargate
import { Hono } from "hono"
import { requireMember, requireStaff } from "../auth"
import { enqueue } from "../queue" // SQS: kanade-jobs

export const bookings = new Hono()

// 空き枠の一覧(予約画面)。status = 'open' の枠だけ返す
bookings.get("/studios/:studioId/slots", async (c) => {
  const { from, to, roomId } = c.req.query()
  const rows = await db.slots.findOpen({ studioId: c.req.param("studioId"), from, to, roomId })
  return c.json({ slots: rows.map(({ id, roomId, startsAt, endsAt, priceYen, version }) => ({ id, roomId, startsAt, endsAt, priceYen, version })) })
})

// 予約する。枠の version で楽観ロック
bookings.post("/bookings", requireMember, async (c) => {
  const { slotId, version } = await c.req.json()
  const member = c.get("member")
  const ok = await db.tx(async (tx) => {
    const n = await tx.slots.update({ id: slotId, version, status: "open" }, { status: "booked", version: version + 1 })
    if (n === 0) return false
    await tx.bookings.insert({ slotId, memberId: member.id })
    return true
  })
  if (!ok) return c.json({ code: "slot_taken" }, 409)
  await enqueue("notify", { kind: "booking_confirmed", memberId: member.id, slotId })
  return c.json({ ok: true }, 201)
})

// キャンセル。枠を open に戻す
bookings.post("/bookings/:id/cancel", requireMember, async (c) => {
  const id = c.req.param("id")
  await db.tx(async (tx) => {
    const b = await tx.bookings.cancel(id, c.get("member").id)
    await tx.slots.update({ id: b.slotId }, { status: "open" })
  })
  await enqueue("notify", { kind: "cancelled", memberId: c.get("member").id, bookingId: id })
  return c.json({ ok: true })
})

// 管理画面: 日ごとの枠と予約
bookings.get("/admin/studios/:studioId/day", requireStaff, async (c) => {
  /* 省略 */
})
