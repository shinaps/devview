import { prepare } from "./report.js"
import type { RenderInput } from "./render-types.js"
type Session<T> = { draw(request: ReturnType<typeof prepare>): Promise<T>; close(): Promise<void> }

// 同じページを共有できるのは描画と撮影が直列の間だけ。失敗したページは次の画像に使わない。
export function renderQueue<T>(start: () => Promise<Session<T>>) {
  let session: Session<T> | undefined
  let queue = Promise.resolve()
  let closed = false
  async function draw({ report, format }: ReturnType<typeof prepare>) {
    try {
      session ??= await start()
      return await session.draw({ report, format })
    } catch (error) {
      await dispose()
      throw error
    }
  }
  async function dispose() {
    const previous = session
    session = undefined
    await previous?.close()
  }
  return {
    async render(input: RenderInput): Promise<T> {
      if (closed) throw new Error("レンダラーは終了しました")
      const request = prepare(input)
      // 同じタブで次のデータを描くのは撮影が終わった後。並列呼び出しでもブラウザは1つ。
      const result = queue.then(() => draw(request))
      queue = result.then(
        () => {},
        () => {},
      )
      return result
    },
    close() {
      if (!closed) {
        closed = true
        queue = queue.then(dispose)
      }
      return queue
    },
  }
}
