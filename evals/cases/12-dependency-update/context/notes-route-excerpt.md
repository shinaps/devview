# apps/api/src/routes/notes.ts(抜粋)

```ts
// 84行目〜
app.delete("/notes/:id", { schema: { params: NoteIdParams } }, async (req, reply) => {
  await notes.softDelete(req.user.orgId, req.params.id)
  reply.code(204)
  return reply.send()
})
```

# apps/api/src/hooks/auth.ts(抜粋)

```ts
// 15行目〜
app.addHook("onRequest", (req, reply, done) => {
  const token = req.headers.authorization?.replace(/^Bearer /, "")
  if (!token) {
    reply.code(401).send({ code: "unauthorized" })
    return
  }
  req.user = verify(token)
  done()
})
```
