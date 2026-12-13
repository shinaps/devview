import { expect, test } from "bun:test"
import { renderQueue } from "../packages/cli/src/render-queue.ts"

test("一つのページで撮影を直列化し、描画失敗後は新しいページを使う", async () => {
  let opened = 0,
    active = 0,
    closed = 0
  const queue = renderQueue(async () => {
    const id = ++opened
    return {
      async close() {
        closed++
      },
      async draw({ report }) {
        expect(++active).toBe(1)
        await Promise.resolve()
        active--
        if (report.title === "error") throw Error("撮影失敗")
        return id
      },
    }
  })
  const submit = (title: string) => queue.render({ type: "stats", data: [{ label: "件数", value: 1 }], title })
  await expect(submit("")).rejects.toThrow()
  expect(opened).toBe(0)
  const pending = Promise.all(["a", "b", "error", "d"].map((t) => submit(t).catch((e) => e.message)))
  await Promise.all([queue.close(), queue.close()])
  expect(await pending).toEqual([1, 1, "撮影失敗", 2])
  expect(closed).toBe(2)
  await expect(submit("e")).rejects.toThrow("終了")
})
