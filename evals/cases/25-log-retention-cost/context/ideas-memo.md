# 案のメモ(SRE 佐藤)

- 案A: 全部のホットを 30 → 14 日。月 約 70 万円減るはず。
- 案B: ログの種類ごとに決める。検索されないもの(cdn-access・k8s-events)はホット 7 日、lb-access は api-access と同じなので取り込まない、app-debug は DEBUG を止める。
- 案C: アーカイブを全部 Glacier に。
- 試算はまだざっくり。security-ids は検索が一番多いので一番長く残すべき?
- 9 月の跳ね(app-debug の DEBUG の出しっぱなし)はまだ直っていない。直すだけで 月 約 30 万円は戻るはず。
