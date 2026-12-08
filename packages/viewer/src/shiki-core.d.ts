// vite.config の shikiCore が返す、言語の文法本体だけのモジュール
declare module "@shikijs/langs/*?core" {
  import type { LanguageRegistration } from "shiki/core"
  const lang: LanguageRegistration[]
  export default lang
}
