-- db/schema.sql(抜粋) カナデ予約 本番 Aurora PostgreSQL 16
-- 最終更新: 2026-10-14 migration 20261014_add_room_equipment

CREATE TABLE studios (
  id            BIGSERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  timezone      TEXT NOT NULL DEFAULT 'Asia/Tokyo',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE rooms (
  id            BIGSERIAL PRIMARY KEY,
  studio_id     BIGINT NOT NULL REFERENCES studios(id),
  name          TEXT NOT NULL,          -- 例: Aスタ(20畳)
  capacity      INT NOT NULL,
  equipment     JSONB NOT NULL DEFAULT '{}'
);

-- 予約できる枠。営業時間から日次バッチ(03:00)で 60 日先まで作る
CREATE TABLE slots (
  id            BIGSERIAL PRIMARY KEY,
  room_id       BIGINT NOT NULL REFERENCES rooms(id),
  starts_at     TIMESTAMPTZ NOT NULL,
  ends_at       TIMESTAMPTZ NOT NULL,
  price_yen     INT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'open',   -- open / booked / closed
  version       INT NOT NULL DEFAULT 0,         -- 楽観ロック
  UNIQUE (room_id, starts_at)
);
CREATE INDEX slots_room_starts_idx ON slots (room_id, starts_at);

CREATE TABLE members (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  push_token    TEXT,                 -- アプリ未導入なら NULL
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE bookings (
  id            BIGSERIAL PRIMARY KEY,
  slot_id       BIGINT NOT NULL REFERENCES slots(id),
  member_id     BIGINT NOT NULL REFERENCES members(id),
  status        TEXT NOT NULL DEFAULT 'confirmed',  -- confirmed / cancelled / no_show
  cancelled_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- 1 枠に有効な予約は 1 件
CREATE UNIQUE INDEX bookings_active_slot_uq ON bookings (slot_id) WHERE status = 'confirmed';

-- 通知の送信履歴(メール・プッシュ)
CREATE TABLE notifications (
  id            BIGSERIAL PRIMARY KEY,
  member_id     BIGINT NOT NULL REFERENCES members(id),
  kind          TEXT NOT NULL,     -- booking_confirmed / reminder / cancelled
  channel       TEXT NOT NULL,     -- email / push
  sent_at       TIMESTAMPTZ,
  payload       JSONB NOT NULL
);
