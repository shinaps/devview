-- つむぎチャット 本番 PostgreSQL 15(プライマリ 1 + 読み取りレプリカ 2)
-- pg_dump --schema-only の抜粋 2026-12-08

CREATE TABLE messages (
  id           SERIAL PRIMARY KEY,            -- int4。シーケンス messages_id_seq
  channel_id   INT NOT NULL REFERENCES channels(id),
  author_id    INT NOT NULL REFERENCES users(id),
  body         TEXT NOT NULL,
  thread_root  INT REFERENCES messages(id),   -- スレッドの親(自分自身への外部キー)
  edited_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX messages_channel_created_idx ON messages (channel_id, created_at DESC);
CREATE INDEX messages_thread_root_idx ON messages (thread_root) WHERE thread_root IS NOT NULL;

CREATE TABLE reactions (
  message_id   INT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id      INT NOT NULL REFERENCES users(id),
  emoji        TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE attachments (
  id           BIGSERIAL PRIMARY KEY,
  message_id   INT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  storage_key  TEXT NOT NULL,
  size_bytes   BIGINT NOT NULL
);
CREATE INDEX attachments_message_idx ON attachments (message_id);

-- 検索のインデクサ(別サービス)は messages を論理レプリケーションで購読している
CREATE PUBLICATION search_pub FOR TABLE messages;
