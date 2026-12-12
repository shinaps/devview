# 変更が集中したファイル

直近のコミットで繰り返し変わったファイルから、変更の理由を調べる候補を探せます。頻度だけでは不具合の多さや修正の必要性は分かりません。

```stats
256件 | 変更したパス
100件 | 対象コミット
```

## 変更回数の上位

| パス | 変更したコミット数 |
| --- | --- |
| CHANGELOG.md | 57 |
| scripts/smoke.mjs | 29 |
| package.json | 27 |
| packages/schema/package.json | 24 |
| packages/cli/package.json | 23 |
| packages/viewer/package.json | 23 |
| catalog/parts.md | 17 |
| .claude/skills/devview/SKILL.md | 16 |
| .claude/skills/devview/devview.md | 16 |
| README.md | 13 |
| packages/schema/src/index.ts | 12 |
| packages/viewer/src/doc/Doc.tsx | 12 |

マージを除く直近最大100コミットを対象に、1コミットにつき同じパスを1回数えます。削除を含み、改名の前後は別のパスとして扱います。

集計対象は Git の `29138cd54fd7` です。
