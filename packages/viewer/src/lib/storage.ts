/**
 * 設定(テーマ・パネル幅・エディタ)の保存先。
 * 同一オリジンを許さない埋め込みの枠(サンドボックスの iframe)では localStorage に触れるだけで例外になり、画面ごと落ちる。
 * そこではこのページを開いている間だけ覚える入れ物に切り替える。
 */
function pick(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  try {
    const s = window.localStorage
    s.getItem("specview:probe")
    return s
  } catch {
    const m = new Map<string, string>()
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }
  }
}

export const storage = pick()
