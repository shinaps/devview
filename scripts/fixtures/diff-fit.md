# 差分の変わった所まで動かす

行の後ろの方で引数を差し替えた差分は、最初から変わった所が見える位置まで横に動いている。

```diff app/controllers/orders_controller.rb:3
@@ -3,5 +3,5 @@ class OrdersController < ApplicationController
   def index
-    result = OrderHistoryQuery.new(current_user, page: params[:page]).call
+    result = OrderHistoryQuery.new(current_user, cursor: params[:cursor], limit: params[:limit]).call
     render json: result
   end
```

引数を足した行と、行を分けた差分も、変わった所が見える。

```diff apps/admin-api/src/invoices/repo.ts:38
@@ -38,7 +38,8 @@
-export function listInvoices(db: Db, q: ListQuery) {
-  return db.selectFrom("invoices").where("status", "=", q.status)
+export function listInvoices(db: Db, tenantId: TenantId, q: ListQuery) {
+  return db.selectFrom("invoices")
+    .where("tenant_id", "=", tenantId)
+    .where("status", "=", q.status)
```

見出しが2つある差分は、見出しごとに動かす。行の頭の近くが変わった見出しは動かさない。

```diff app/queries/order_history_query.rb:10
@@ -10,3 +10,3 @@ class OrderHistoryQuery
   def call
-    scope = @user.orders.order(created_at: :desc).where(status: [:paid, :shipped, :delivered]).includes(:order_items)
+    query = @user.orders.order(created_at: :desc).where(status: [:paid, :shipped, :delivered]).includes(:order_items)
   end
@@ -40,3 +40,3 @@ class OrderHistoryQuery
   def serialize(order, items)
-    { id: order.id, created_at: order.created_at.iso8601, total: order.total_cents, currency: order.currency, items: items.map { |i| { name: i.product_name, quantity: i.quantity } } }
+    { id: order.id, created_at: order.created_at.iso8601, total: order.total_cents, currency: order.currency, items: items.map { |i| { name: i.product_name, quantity: i.quantity, unit_price: i.unit_price_cents } } }
   end
```
