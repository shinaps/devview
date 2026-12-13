import { expect, test } from "bun:test"
import { imageLevel } from "../packages/viewer/src/lib/imageLevel"
test("明るくても色や階調のある画像は保ち、白い地が広いほど減光する", () => {
  const sample = (color: (i: number) => number[]) => imageLevel(new Uint8ClampedArray(Array.from({ length: 1024 }, (_, i) => color(i)).flat()))
  expect(sample(() => [204, 237, 255, 255])).toBe(100)
  expect(sample((i) => [...Array(3).fill(210 + (i % 46)), 255])).toBe(100)
  const screen = (n: number) => sample((i) => [255, 255, 255, i < n ? 255 : 0])
  expect([screen(200), screen(512), screen(900)]).toEqual([100, 83, 65])
})
