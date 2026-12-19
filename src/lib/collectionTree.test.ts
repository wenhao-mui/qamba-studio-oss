import assert from "node:assert/strict";
import test from "node:test";
import type { Collection } from "./db/types.ts";
import {
  collectionAncestors, collectionChildren, collectionParentId, collectionPath,
  collectionSubtreeIds, collectionWouldCycle, flattenCollectionTree,
} from "./collectionTree.ts";

const col = (id: string, parent_id: string | null = null, name = id): Collection => ({
  id, parent_id, name, project_id: null, color: null, hidden: false, idx: 0,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
});

const tree = [
  col("refs"),
  col("plates", "refs"),
  col("night", "plates"),
  col("audio"),
];

test("a missing parent_id is a root, the way a pre-nesting row reads", () => {
  assert.equal(collectionParentId({ parent_id: null }), null);
  assert.equal(collectionParentId({} as Collection), null);
  assert.deepEqual(collectionChildren(tree, null).map((c) => c.id), ["refs", "audio"]);
  assert.deepEqual(collectionChildren(tree, "refs").map((c) => c.id), ["plates"]);
});

test("the breadcrumb walks from the root down to the open folder", () => {
  assert.deepEqual(collectionPath(tree, "night").map((c) => c.id), ["refs", "plates", "night"]);
  assert.deepEqual(collectionAncestors(tree, "refs"), []);
  assert.deepEqual(collectionPath(tree, "gone"), []);
});

test("a folder cannot move into itself or into one of its descendants", () => {
  assert.equal(collectionWouldCycle(tree, "refs", null), false);
  assert.equal(collectionWouldCycle(tree, "plates", "audio"), false);
  assert.equal(collectionWouldCycle(tree, "refs", "refs"), true);
  assert.equal(collectionWouldCycle(tree, "refs", "night"), true);
  assert.equal(collectionWouldCycle(tree, "plates", "plates"), true);
});

test("deleting a folder names every nested folder that goes with it", () => {
  assert.deepEqual([...collectionSubtreeIds(tree, "refs")].sort(), ["night", "plates", "refs"]);
  assert.deepEqual([...collectionSubtreeIds(tree, "audio")], ["audio"]);
});

test("the sidebar hides descendants of a collapsed folder", () => {
  const open = flattenCollectionTree(tree, new Set(["refs", "plates"]));
  assert.deepEqual(open.map((r) => [r.collection.id, r.depth]), [
    ["refs", 0], ["plates", 1], ["night", 2], ["audio", 0],
  ]);
  const shut = flattenCollectionTree(tree, new Set());
  assert.deepEqual(shut.map((r) => r.collection.id), ["refs", "audio"]);
  assert.equal(shut[0].hasChildren, true);
  assert.equal(shut[1].hasChildren, false);
});

test("an orphan whose parent is missing still shows as a root", () => {
  const orphan = [col("lost", "missing")];
  assert.deepEqual(flattenCollectionTree(orphan, new Set()).map((r) => r.collection.id), ["lost"]);
});
