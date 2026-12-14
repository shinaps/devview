import type { LanguageRegistration } from "shiki/core"
import { tokenizer } from "./highlightCore"

/*
 * コードの色付けを画面の描画と別のスレッドで行う(lib/highlight)。文法の読み込みと照合は、コードと文法の多い文書では読み込みの
 * たびに 100ms ほど主スレッドを使い、その間は本文の描画と図の配置が進まない。
 * 受け取る: { grammars }(文法を足す)と { key, text, lang }(色付けして { key, lines } を返す)
 */
const t = tokenizer()
self.onmessage = (e: MessageEvent<{ grammars?: LanguageRegistration[]; key?: string; text?: string; lang?: string }>) => {
  const { grammars, key, text, lang } = e.data
  if (grammars?.length) t.add(grammars)
  if (key === undefined) return
  self.postMessage({ key, lines: t.tokens(text!, lang!) })
}
