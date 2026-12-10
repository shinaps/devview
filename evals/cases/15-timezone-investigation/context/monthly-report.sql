-- apps/batch/sql/monthly_sales.sql
-- 毎月 1 日 12:00(日本時間。店舗の朝の締めを待つ)に前月分を集計して monthly_sales に書く
INSERT INTO monthly_sales (shop_id, month, orders, amount)
SELECT
  shop_id,
  date_trunc('month', sold_at)::date AS month,
  count(*)                           AS orders,
  sum(total_yen)                     AS amount
FROM sales
WHERE sold_at >= date_trunc('month', now() - interval '1 month')
  AND sold_at <  date_trunc('month', now())
GROUP BY shop_id, date_trunc('month', sold_at)
ON CONFLICT (shop_id, month) DO UPDATE
  SET orders = EXCLUDED.orders, amount = EXCLUDED.amount;

-- sales.sold_at は timestamptz(UTC で保存)。
