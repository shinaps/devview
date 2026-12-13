import { test, expect } from "bun:test"
import { verifyVersion } from "./npm-release.ts"
test("再開で配布物を取り違えたり latest を巻き戻したりしない", () => {
  expect(verifyVersion("0.9.0", "0.10.0", undefined, "a")).toBe("publish")
  expect(verifyVersion("0.10.0", "0.10.0", "a", "a")).toBe("done")
  expect(verifyVersion("0.9.0", "0.10.0", "a", "a")).toBe("pending")
  expect(verifyVersion("0.10.0", "0.10.0", undefined, "a")).toBe("pending")
  expect(() => verifyVersion("0.10.0", "0.10.0", "b", "a")).toThrow()
  expect(() => verifyVersion("0.10.0", "0.9.0", undefined, "a")).toThrow()
})
