-- Nested collection folders. A collection can sit inside another the way a
-- folder sits inside a folder. Existing rows stay roots (`parent_id` null).
--
-- Deleting a folder takes its nested folders with it. The media stays: a
-- collection is still membership only (invariant #2), and the membership rows
-- cascade off each deleted folder on their own.
--
-- A folder cannot be its own parent. Deeper cycles are refused in the app
-- (`moveCollection` walks ancestors); the database still catches the trivial
-- case.

alter table collections
  add column if not exists parent_id uuid references collections(id) on delete cascade;

create index if not exists collections_parent_idx
  on collections (parent_id, idx, created_at);

alter table collections drop constraint if exists collections_parent_not_self;
alter table collections add constraint collections_parent_not_self
  check (parent_id is null or parent_id <> id);
