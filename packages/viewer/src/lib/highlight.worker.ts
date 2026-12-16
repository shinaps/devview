import type { LanguageRegistration } from "shiki/core"
import { tokenizer } from "./highlightCore"

/*
 * コードの色付けを画面の描画と別のスレッドで行う(lib/highlight)。文法の読み込みと照合は、コードと文法の多い文書では読み込みの
 * たびに 100ms ほど主スレッドを使い、その間は本文の描画と図の配置が進まない。
 * 受け取る: { grammars }(文法を足す)と { key, text, lang }(色付けして { key, lines } を返す)。
 * 最初の文法と依頼は、作るときに名前(self.name)の JSON で受け取る
 */
type Message = { grammars?: LanguageRegistration[]; key?: string; text?: string; lang?: string }
const t = tokenizer()
function answer({ grammars, key, text, lang }: Message) {
  if (grammars?.length) t.add(grammars)
  if (key === undefined) return
  self.postMessage({ key, lines: t.tokens(text!, lang!) })
}
self.onmessage = (e: MessageEvent<Message>) => answer(e.data)
if (self.name) {
  const init = JSON.parse(self.name) as { grammars: LanguageRegistration[]; requests: Message[] }
  answer({ grammars: init.grammars })
  for (const r of init.requests) answer(r)
}
