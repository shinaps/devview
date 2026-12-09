/**
 * 設定(テーマ・本文の列の幅)の保存先。
 * 同一オリジンを許さない埋め込みの枠(サンドボックスの iframe)では localStorage に触れるだけで例外になり、画面ごと落ちる。
 * そこではこのページを開いている間だけ覚える入れ物に切り替える。
 */
function pick(): Pick<Storage, "getItem" | "setItem"> {
  try {
    const s = window.localStorage
    s.getItem("devview:probe")
    return s
  } catch {
    const m = new Map<string, string>()
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)) }
  }
}

export const storage = pick()
