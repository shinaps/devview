import ELK from "elkjs/lib/elk.bundled.js"

/** 主スレッドで動く ELK(テスト用。ビューアは lib/elkWorker の Worker で動かし、この 1.6MB を画面の JS に入れない) */
export const elkOnMainThread = () => new ELK()
