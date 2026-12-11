# 差分の折り返し

長い SQL のマイグレーション。境目は真ん中で、どの見出しも行の頭から見える。「折り返す」を押すと長い行も全部見える。

```diff packages/database/migrations/0075_buddy_stop_old_writes.sql:4
@@ -2,3 +2,23 @@
 -- マイグレーションは Worker のデプロイより先に流れ、その間は前の版のコードがこれらの列に書くので、列はこのマイグレーションでは消さない。
--- このマイグレーションの後にデプロイする版のコードは書かない。
+-- 旧列に書かない版をデプロイできるよう、旧列に掛かる制約と既定値を外す。列自体は別のマイグレーションで削除する。
+-- 提供を終えたビルトインも、過去の応答から実際に話した相棒を参照できるよう台帳に残す。
+INSERT INTO "buddy_builtins" ("id", "deleted_at")
+VALUES ('tori', now()), ('ami', now()), ('shish', now()), ('pon', now()), ('kap', now())
+ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
+INSERT INTO "buddies" ("id", "user_id", "builtin_id")
+SELECT gen_random_uuid(), speakers."user_id", speakers."buddy_key"
+FROM (
+    SELECT DISTINCT m."user_id", m."buddy_key"
+    FROM "ai_chat_messages" m
+    JOIN "buddy_builtins" bb ON bb."id" = m."buddy_key"
+    WHERE m."role" = 'assistant' AND m."buddy_id" IS NULL AND bb."deleted_at" IS NOT NULL
+) speakers
+ON CONFLICT ("user_id", "builtin_id") DO NOTHING;--> statement-breakpoint
+UPDATE "ai_chat_messages" m
+SET "buddy_id" = b."id"
+FROM "buddies" b
+JOIN "buddy_builtins" bb ON bb."id" = b."builtin_id"
+WHERE m."role" = 'assistant' AND m."buddy_id" IS NULL AND bb."deleted_at" IS NOT NULL
+  AND m."user_id" = b."user_id" AND m."buddy_key" = b."builtin_id";--> statement-breakpoint
 ALTER TABLE "ai_topic_quips" DROP CONSTRAINT "ai_topic_quips_topic_id_buddy_key_uq";--> statement-breakpoint
@@ -12,2 +31,3 @@
 ALTER TABLE "neighbors_verdicts" ALTER COLUMN "buddy_key" DROP NOT NULL;--> statement-breakpoint
-ALTER TABLE "daily_letters" ALTER COLUMN "buddy_key" DROP NOT NULL;
+ALTER TABLE "daily_letters" ALTER COLUMN "buddy_key" DROP NOT NULL;--> statement-breakpoint
+ALTER TABLE "ai_chat_messages" ADD CONSTRAINT "ai_chat_messages_assistant_buddy_id_required" CHECK ("role" <> 'assistant' OR "buddy_id" IS NOT NULL);
```

足しただけの見出しと、離れた見出しのある差分。

```diff packages/database/src/schema/ai-chat.ts:127
@@ -1,2 +1,4 @@
+import { sql } from 'drizzle-orm'
 import {
+  check,
   foreignKey,
@@ -97,3 +99,3 @@
     // 発言した相棒の本人の行。`(buddy_id, user_id)` の複合外部キーで本人の相棒だけを指せるようにし、相棒を消しても発言は残す。
-    // user 行と、提供を終えたキャラなど話者を相棒の行に結び付けられない assistant 行は null。
+    // assistant 行は提供を終えた相棒の応答も含めて必須。user 行は null。
     buddyId: uuid('buddy_id'),
@@ -125,2 +127,7 @@
     index('ai_chat_messages_user_id_buddy_id_idx').on(table.userId, table.buddyId, table.createdAt.desc()),
+    check(
+      'ai_chat_messages_assistant_buddy_id_required',
+      sql`${table.role} <> 'assistant' OR ${table.buddyId} IS NOT NULL`,
+    ),
   ],
```
