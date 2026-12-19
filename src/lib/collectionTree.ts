// Nested collection folders. Membership is still a view over `assets`; this
// file is only the tree: who sits under whom, and whether a move would loop.
import type { Collection } from "./db/types";

/** A row written before nesting has no `parent_id`; that is a root. */
export function collectionParentId(c: Pick<Collection, "parent_id">): string | null {
  return c.parent_id ?? null;
}

export function collectionById(all: Collection[], id: string): Collection | undefined {
  return all.find((c) => c.id === id);
}

/** Direct children, in the same order `loadCollections` already uses. */
export function collectionChildren(all: Collection[], parentId: string | null): Collection[] {
  return all.filter((c) => collectionParentId(c) === parentId);
}

/** Ancestors from the root down to (but not including) `id`. Empty for a root
 *  or a missing row. Stops if the stored tree is already cyclic. */
export function collectionAncestors(all: Collection[], id: string): Collection[] {
  const byId = new Map(all.map((c) => [c.id, c]));
  const chain: Collection[] = [];
  const seen = new Set<string>([id]);
  let cur = byId.get(id);
  while (cur) {
    const pid = collectionParentId(cur);
    if (!pid || seen.has(pid)) break;
    const parent = byId.get(pid);
    if (!parent) break;
    seen.add(pid);
    chain.push(parent);
    cur = parent;
  }
  return chain.reverse();
}

/** Root-to-self path, for a breadcrumb. Empty if `id` is missing. */
export function collectionPath(all: Collection[], id: string): Collection[] {
  const self = collectionById(all, id);
  if (!self) return [];
  return [...collectionAncestors(all, id), self];
}

/** True when parenting `id` under `newParentId` would make a loop, including
 *  parenting a folder under itself. A null parent is always a root. */
export function collectionWouldCycle(
  all: Collection[], id: string, newParentId: string | null,
): boolean {
  if (!newParentId) return false;
  if (newParentId === id) return true;
  const byId = new Map(all.map((c) => [c.id, c]));
  const seen = new Set<string>();
  let cur: string | null = newParentId;
  while (cur) {
    if (cur === id) return true;
    if (seen.has(cur)) return true;
    seen.add(cur);
    const row = byId.get(cur);
    cur = row ? collectionParentId(row) : null;
  }
  return false;
}

/** `id` and every folder nested under it. Used when a delete cascades so the
 *  open view can leave a folder that no longer exists. */
export function collectionSubtreeIds(all: Collection[], id: string): Set<string> {
  const ids = new Set<string>([id]);
  const walk = (parentId: string) => {
    for (const child of collectionChildren(all, parentId)) {
      if (ids.has(child.id)) continue;
      ids.add(child.id);
      walk(child.id);
    }
  };
  walk(id);
  return ids;
}

export type CollectionTreeRow = { collection: Collection; depth: number; hasChildren: boolean };

/** Depth-first sidebar order. A collapsed folder hides its descendants. Roots
 *  whose parent is missing (orphaned by a partial load) still appear, at depth 0. */
export function flattenCollectionTree(
  all: Collection[], expanded: ReadonlySet<string>,
): CollectionTreeRow[] {
  const known = new Set(all.map((c) => c.id));
  const roots = all.filter((c) => {
    const pid = collectionParentId(c);
    return pid == null || !known.has(pid);
  });
  const out: CollectionTreeRow[] = [];
  const walk = (nodes: Collection[], depth: number) => {
    for (const collection of nodes) {
      const kids = collectionChildren(all, collection.id);
      out.push({ collection, depth, hasChildren: kids.length > 0 });
      if (kids.length && expanded.has(collection.id)) walk(kids, depth + 1);
    }
  };
  walk(roots, 0);
  return out;
}
