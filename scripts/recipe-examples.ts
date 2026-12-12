// 公開する作例は意図的に更新した時点の Git の集計。ビルドする人の履歴をサイトに混ぜない。
import { mkdirSync, writeFileSync } from "node:fs"
import { recipes } from "../packages/cli/src/recipes/menu.ts"
import { recipe } from "../packages/cli/src/recipes/index.ts"

mkdirSync("catalog/recipes", { recursive: true })
for (const { key } of recipes) writeFileSync("catalog/recipes/" + key + ".md", recipe(key))
