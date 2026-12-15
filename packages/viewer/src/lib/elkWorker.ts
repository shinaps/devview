import ELK from "elkjs/lib/elk-api.js"

/*
 * 図の配置(ELK)を Worker で動かす。ELK は 1.6MB あり、画面の JS に入れると読み込みのたびにコンパイルと初期化で最初の描画が遅れ、
 * 配置の計算(図の多い文書で 60ms ほど)の間は本文の描画も止まる。ELK のソースは HTML の <script type="text/plain" id="elk-source"> に持ち(vite.config。main.tsx が文字列で渡す)、
 * Worker はその文字列から作る。Worker を作れない・失敗した・応答しないとき(Worker を禁じる CSP など)は、同じ文字列を主スレッドで評価し、
 * ELK が用意する主スレッド用の偽の Worker で配置する(返事のない依頼を送り直す。結果は同じ)。
 */

/** Worker から最初の返事(ELK を作ると送る登録への返事)が来るまでの待ち(ms)。来なければ主スレッドに切り替える。
 * 返事は ELK の初期化(遅い端末でも1秒ほど)の後に来る。一度返事があれば、配置に時間がかかっても待つ */
const NO_REPLY = 5000

/**
 * Worker の中で、ELK を読み込んだ直後に小さな図を1つ配置しておく(結果は捨てる。ELK の返事も送らない)。最初の配置は ELK のコードが
 * まだ最適化されておらず、写真の文書では最初の返事が次の返事より約20ms遅い。Worker は本文の最初の描画の間は依頼がなく空いているので、
 * その間に済ませる。後の配置の座標は変わらない(ELK は配置ごとに状態を作り直す)。登録は ELK の API が後で送るものと同じ。
 * 温めに失敗しても Worker は止めない(温めないのと同じ)
 */
const WARM = `\n;{const h=self.onmessage,p=self.postMessage;self.postMessage=()=>{};try{${[
  { cmd: "register", algorithms: ["layered", "stress", "mrtree", "radial", "force", "disco", "sporeOverlap", "sporeCompaction", "rectpacking"], id: 0 },
  {
    cmd: "layout",
    id: 0,
    graph: {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": "RIGHT",
        "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.json.edgeCoords": "ROOT",
      },
      children: [
        {
          id: "zone",
          children: [
            { id: "a", width: 80, height: 40 },
            { id: "b", width: 80, height: 40 },
          ],
        },
        { id: "c", width: 80, height: 40 },
      ],
      edges: [
        { id: "ab", sources: ["a"], targets: ["b"], labels: [{ id: "l", text: "x", width: 30, height: 20 }] },
        { id: "bc", sources: ["b"], targets: ["c"] },
        { id: "ca", sources: ["c"], targets: ["a"] },
      ],
    },
  },
]
  .map((m) => `h({data:${JSON.stringify(m)}})`)
  .join(";")}}catch{}finally{self.postMessage=p}}`

type Port = { postMessage(message: unknown): void; terminate?(): void; onmessage: ((e: { data: unknown }) => void) | null }

export function elkInWorker(source: string) {
  return new ELK({ workerFactory: () => fallbackWorker(source) as unknown as Worker })
}

function fallbackWorker(source: string): Port {
  // 返事のまだない依頼(id → 依頼)。Worker が失敗したら、主スレッドの ELK に送り直す
  const open = new Map<number, unknown>()
  const port: Port = {
    onmessage: null,
    postMessage(message) {
      open.set((message as { id: number }).id, message)
      target.postMessage(message)
    },
    terminate: () => target.terminate?.(),
  }
  let silence: ReturnType<typeof setTimeout> | undefined
  const answer = (e: { data: unknown }) => {
    clearTimeout(silence)
    open.delete((e.data as { id: number }).id)
    port.onmessage?.(e)
  }
  // 主スレッドの ELK。それも作れないとき(Worker もインラインのスクリプトも禁じる CSP)は、依頼を誤りで返して図の配置を終わらせる
  // (返さないと、図は配置中のまま表示の完了と撮影が待ち続ける)
  const local = (): Port => {
    try {
      const w = new (onMainThread(source))()
      w.onmessage = answer
      return w
    } catch (error) {
      const refuse = (message: unknown) => answer({ data: { id: (message as { id: number }).id, error } })
      for (const message of open.values()) refuse(message)
      return { onmessage: null, postMessage: refuse }
    }
  }
  let target: Port
  try {
    // URL は Worker が読み込んでから、Worker の中で破棄する(作った直後に破棄すると、読み込みと競合するブラウザがある)
    const url = URL.createObjectURL(new Blob(["URL.revokeObjectURL(self.location.href);\n", source, WARM], { type: "text/javascript" }))
    const worker = new Worker(url)
    const giveUp = () => {
      clearTimeout(silence)
      if (target !== (worker as unknown as Port)) return
      worker.terminate()
      target = local()
      for (const message of open.values()) target.postMessage(message)
    }
    worker.onmessage = answer
    worker.onerror = giveUp
    silence = setTimeout(giveUp, NO_REPLY)
    target = worker as unknown as Port
  } catch {
    target = local()
  }
  return port
}

/** ELK のソースを主スレッドで評価し、主スレッド用の偽の Worker を返す(ソースは module.exports があればそこに Worker を置く) */
function onMainThread(source: string): new () => Port {
  const w = window as unknown as { __devviewElk?: new () => Port }
  if (!w.__devviewElk) {
    // 文書の HTML 本体と同じく、インラインのスクリプトとして評価する(eval を禁じる CSP でも動く)
    const script = document.createElement("script")
    // nonce で許す CSP なら、ページのスクリプトと同じ nonce を付ける
    script.nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ?? ""
    // ELK は Worker では strict で動くので、主スレッドでも包む関数の先頭で strict にする
    script.textContent = `window.__devviewElk=(function(){"use strict";var module={exports:{}},exports=module.exports;\n${source}\n;return module.exports.Worker})()`
    document.head.append(script)
    script.remove()
  }
  if (!w.__devviewElk) throw new Error("図の配置(ELK)を読み込めません")
  return w.__devviewElk
}
