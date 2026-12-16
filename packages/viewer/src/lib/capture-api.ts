/** 書き出す形式。png は画像をコピーと、devview image -o に .png を書いたとき(貼る先が WebP を受けないとき) */
export type ImageType = "webp" | "png"
/** 画像の向き。auto は縦・横のうち 16:10 の枠に大きく入るほう。down は本文と同じ縦に流す配置、right は横に流す配置 */
export type CaptureOrient = "auto" | "down" | "right"
/** CLI(devview image)とテストが、画面と同じ作り方で画像を取り出す入口。data は base64、type は作れた形式 */
export type Encoded = { name: string; data: string; type: string; w: number; h: number }
declare global {
  interface Window {
    __devviewCapture?: {
      fit: (el: HTMLElement) => Promise<void>
      /** shell は図1点の書き出し(?only=)で、中身(か中の部品)を描かなかった図 */
      list: () => { name: string; ids: string[]; title: string; heading: string; item: string; width: number; pick: string; shell: boolean }[]
      image: (index: number, orient?: CaptureOrient, type?: ImageType) => Promise<Encoded>
      page: (type?: ImageType) => Promise<Encoded[]>
      /** 節の画像にできる見出しの文字(書いた文字) */
      sections: () => string[]
      /** 見出し(# のリンクと同じ照らし方。文字か id)の節の画像。当たる見出しがなければ null */
      section: (target: string, type?: ImageType) => Promise<Encoded[] | null>
      /** 一番外の select ごとの項目の数 */
      selects: () => number[]
      /** 一番外の select の項目を選ぶ。選べたら true */
      choose: (select: number, item: number) => boolean
    }
  }
}
