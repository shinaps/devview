import { flowScenes, type Flow } from "@shinaps/devview-schema"

/** 表だけで読んでも、再生バーを読み上げても、条件と結末を取り違えないようにする。 */
export function stepParts(step: Flow["steps"][number]) {
  const condition = step.parallel ? "並列" : step.when
  const prefix = (condition ? condition + "：" : "") + (step.timer ? step.timer + " " : "")
  const action = step.label + (step.type === "async" ? "（非同期）" : "") + (step.end ? "（終了）" : "")
  return { prefix, action }
}

export function stepCaption(step: Flow["steps"][number]) {
  const { prefix, action } = stepParts(step)
  return prefix + action
}

// 1場面の下限は線上を点が約1周半する時間。長い説明は日本語の黙読時間に合わせる。
const STEP_MS = 1800
const CHAR_MS = 110
const MAX_MS = 8000

export function flowPlayback(steps: Flow["steps"]) {
  const layout = flowScenes(steps)
  // 同じ場面の枝はすべて光らせる。注釈は書かれた手順だけに結び、番号と位置を元の手順から引けるようにする。
  const notes = layout.scenes.map((scene) =>
    scene.flatMap((i) => {
      const text = steps[i].say
      return text ? [{ i, text }] : []
    }),
  )
  const starts: number[] = []
  let total = 0
  const durs = layout.scenes.map((scene) => {
    starts.push(total)
    const chars = scene.reduce((n, i) => n + (steps[i].say ?? stepCaption(steps[i])).length, 0)
    const duration = Math.min(MAX_MS, Math.max(STEP_MS, chars * CHAR_MS))
    total += duration
    return duration
  })
  return { ...layout, notes, starts, durs, total }
}
