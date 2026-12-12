import type { Impact } from "@shinaps/devview-schema"
import { Card, chipsClass, ItemHead, itemBody, RefChip } from "../components/parts"
import { impactFacts } from "../lib/model"
import { cn } from "../lib/utils"
import { Prose } from "../components/Markdown"

/**
 * 影響1件のカード。一覧の1行に詰めると、きっかけ・起きること・性質の区別がつかないので、1件ずつ場所を取る。
 * 左に「何をすると何が起きるか」、右に判断の材料(元に戻せるか・費用・範囲)を1文ずつ並べ、関係する要素は左右の下に全幅で並べる
 * (右の列に入れると、広い画面でも列が狭くチップが折れる)。
 * 戻せない・一部しか戻せないものは、見出しの右端の赤い字1つだけで知らせる(縁・札・ID・本文まで赤くすると、どれが大事か分からなくなる)。
 * 右の列ではそれを繰り返さず、どこまで戻せるかの説明(reversibleWhy)だけを出す。
 * 性質の文の頭は太字にしない(戻せる・費用・範囲を同じ重さの太字で積むと、判断の材料が平らになり、赤い字の意味が弱まる)。
 * 戻せるもの(yes)は「元に戻せる」と書く(書かなければ不明なので、戻せることも判断の材料になる)。
 * 費用の増加は本文の文で読めるので、見出しには出さない(戻せない影響ほど急がない)。各文の頭が何の答えかを言うので、文の前にアイコンを置かない
 */
export function ImpactCard({ impact: x }: { impact: Impact }) {
  const facts = impactFacts(x)
  const severe = facts.find((f) => f.severe)
  return (
    <Card data-ref={x.id} data-severe={severe ? "" : undefined} className="@container">
      <ItemHead
        id={x.id}
        aside={
          severe?.short && (
            <span data-severe-label className="ml-auto flex h-6 flex-none items-center text-sm font-semibold text-err">
              {severe.short}
            </span>
          )
        }
      >
        {x.when}
      </ItemHead>
      <div className={cn(itemBody, "grid gap-y-4")}>
        {/* 左右に並べるのはカードが広いときだけ(狭いと両方が細く折り返して読みにくい) */}
        <div className="grid gap-x-8 gap-y-4 @min-[720px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid content-start gap-3">
            <p className="text-base leading-relaxed">
              <Prose text={x.then} />
            </p>
            {x.why && (
              <p className="text-sm text-muted-foreground">
                <Prose text={x.why} />
              </p>
            )}
          </div>
          <div className="grid content-start gap-2.5 text-sm">
            {facts.map((f) =>
              f.severe ? (
                f.detail && (
                  <p key={f.key} data-fact={f.key} className="text-muted-foreground">
                    {f.detail}
                  </p>
                )
              ) : (
                <p key={f.key} data-fact={f.key}>
                  {f.lead}
                  {f.detail && <span className="text-muted-foreground">。{f.detail}</span>}
                </p>
              ),
            )}
          </div>
        </div>
        {x.targets.length > 0 && (
          <div className={chipsClass}>
            {x.targets.map((t) => (
              <RefChip key={t} id={t} />
            ))}
          </div>
        )}
      </div>
    </Card>
  )
}
