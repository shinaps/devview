-- バッチの実行の記録(scheduler が書く)
CREATE TABLE job_runs (
  id            BIGSERIAL PRIMARY KEY,
  pipeline      TEXT        NOT NULL,              -- 'nightly-sales'
  run_date      DATE        NOT NULL,              -- 対象の営業日
  job_id        TEXT        NOT NULL,              -- 'clean' など
  attempt       INT         NOT NULL DEFAULT 1,
  status        TEXT        NOT NULL,              -- 下のコメント
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ,
  rows_in       BIGINT,
  rows_out      BIGINT,
  error         TEXT,
  triggered_by  TEXT        NOT NULL DEFAULT 'schedule'  -- 'schedule' / 'retry' / 'manual:<名前>'
);
-- status の値:
--   waiting   依存するジョブの完了を待っている
--   running   実行中
--   succeeded 成功
--   failed    失敗(retries を使い切った)
--   retrying  自動の再試行を待っている
--   skipped   上流が failed のため実行しなかった
--   timed_out timeout に達した(retries が残っていれば retrying へ)
-- 手で再実行すると、同じ job_id の新しい行(attempt + 1、triggered_by = manual:...)を足す。
-- skipped になったジョブは、上流を手で再実行しても自動では動かない(手で1つずつ流す)。
CREATE INDEX job_runs_date_job ON job_runs (run_date, job_id);
