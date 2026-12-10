# (旧)ACL テーブルの設計案(2023-05、採用されず)

```
acl_entries
  id           bigint PK
  subject_type text     -- 'user' | 'group'
  subject_id   bigint
  object_type  text     -- 'estimate' | 'project' | 'folder' | 'file'
  object_id    bigint
  permission   text     -- 'read' | 'write' | 'delete' | 'share' | 'admin'
  granted_by   bigint
```

- 見積 1 件ごとに行を作る設計。見積が 1 社 5 万件 × 人数で行が爆発する試算になり、見送り。
- 当時は「フォルダ」機能があったが、2024 年に廃止済み。
