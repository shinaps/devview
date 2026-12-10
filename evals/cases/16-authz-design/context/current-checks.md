# いまの権限チェック(コードの抜粋)

## apps/api/src/routes/estimates.ts

```ts
router.get("/estimates/:id", async (req, res) => {
  const est = await db.estimate.find(req.params.id)
  if (!est || est.orgId !== req.user.orgId) return res.status(404).end()
  res.json(est)
})

router.delete("/estimates/:id", async (req, res) => {
  if (req.user.role !== "admin") return res.status(403).end()
  // ↓ orgId の確認がない(管理者なら他社の見積も消せる?)
  await db.estimate.delete(req.params.id)
  res.status(204).end()
})
```

## apps/api/src/routes/projects.ts

```ts
router.patch("/projects/:id", async (req, res) => {
  const p = await db.project.find(req.params.id)
  if (p.orgId !== req.user.orgId) return res.status(404).end()
  if (req.user.role !== "admin" && p.ownerId !== req.user.id) return res.status(403).end()
  ...
})
```

## apps/api/src/routes/export.ts

```ts
router.get("/export/estimates.csv", async (req, res) => {
  // 全メンバーが全見積を CSV で出せる(単価・原価の列を含む)
  const rows = await db.estimate.findMany({ where: { orgId: req.user.orgId } })
  ...
})
```

## 数

- `req.user.role` の比較: 47 か所。`orgId` の比較: 112 か所。どちらもないルート: 6 か所(うち 3 か所は公開の見積のプレビュー用で意図的)。
- 共有リンク(`/share/:token`)は見積の PDF だけ。期限なし。発行は誰でも。
