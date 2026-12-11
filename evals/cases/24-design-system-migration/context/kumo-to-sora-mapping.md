# Kumo UI → Sora の対応表(デザインシステムチーム、2026-11 版)

| Kumo UI | Sora | 移すときの注意 |
|---|---|---|
| KHeader(色は各画面で直に指定) | AppBar | 色は `color.brand.primary` のトークンだけ。画面ごとの直の色は消す |
| KTabs | Tabs | 選択中の下線の太さ 3px → 2px。キーボードの左右で移れるようになる |
| KTextField | TextField | ラベルは必須。高さ 26px → 36px(押しやすさの基準 36px 以上) |
| KDatePicker(自前のカレンダー) | DateField | 和暦の表示はなくなる。入力の形式は YYYY-MM-DD |
| KSwitch | Switch | 補足の文は `description` に。薄い灰色の補足は文字のコントラスト 4.5:1 を満たさないので使えない |
| KButton primary | Button(variant=primary) | 角の丸み 2px → 6px |
| KButton secondary | Button(variant=outline) | |
| 削除のリンク(各画面で赤い文字を直に指定) | Button(variant=danger-ghost) + 確認のダイアログ | 削除は確認のダイアログを必須にする |
| KToast(左下に固定) | Toast(右下、ボタンに重ならない位置) | 左下の固定は、狭い幅で主のボタンに重なる不具合がある(Issue #2211) |

- Sora のトークンの名前は `color.*`・`space.*`・`radius.*`。
- Kumo と Sora の部品は同じ画面に混ぜて置ける(見た目は少し揃わない)。
