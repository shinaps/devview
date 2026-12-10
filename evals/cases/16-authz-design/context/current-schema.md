# いまのテーブル(抜粋)

```sql
CREATE TABLE organizations (id bigint PRIMARY KEY, name text NOT NULL, plan text NOT NULL);
CREATE TABLE users (
  id bigint PRIMARY KEY,
  org_id bigint NOT NULL REFERENCES organizations(id),
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('admin', 'member')),
  deactivated_at timestamptz
);
CREATE TABLE projects (id bigint PRIMARY KEY, org_id bigint NOT NULL, owner_id bigint NOT NULL REFERENCES users(id), name text NOT NULL);
CREATE TABLE estimates (id bigint PRIMARY KEY, org_id bigint NOT NULL, project_id bigint NOT NULL REFERENCES projects(id), cost_total bigint, price_total bigint);
CREATE TABLE share_links (token text PRIMARY KEY, estimate_id bigint NOT NULL, created_by bigint NOT NULL, created_at timestamptz NOT NULL);
```

- 組織 2,300、ユーザー 4.1 万(admin 3,900・member 3.7 万)、案件 61 万、見積 340 万、共有リンク 18 万(期限なし)。
- いま member は組織のすべての案件を見られる(案件のメンバーという概念がない)。
