import { attachIds, flowScenes, type Flow } from "@shinaps/devview-schema"

// 図のラベルと同じ内容の吹き出しは出さない。読み上げには代わりに手順名を渡す。
export function labelOnly(steps: Flow["steps"], scene: number[]) {
  const first = steps[scene[0]]
  return scene.length === 1 && !first.say && !first.when && !attachIds(first).length
}

// 1場面の下限は線上を点が約1周半する時間。長い説明は日本語の黙読時間に合わせる。
const STEP_MS = 1800
const CHAR_MS = 110
const MAX_MS = 8000

export function flowPlayback(steps: Flow["steps"]) {
  const layout = flowScenes(steps)
  const starts: number[] = []
  let total = 0
  const durs = layout.scenes.map((scene) => {
    starts.push(total)
    const chars = scene.reduce((n, i) => n + (steps[i].say?.length ?? 0), 0)
    const duration = Math.min(MAX_MS, Math.max(STEP_MS, chars * CHAR_MS))
    total += duration
    return duration
  })
  return { ...layout, starts, durs, total }
}
