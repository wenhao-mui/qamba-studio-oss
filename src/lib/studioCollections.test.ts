// Library collections live in the studio document so /library can create a
// folder with no project open. Writes used to refuse with "a row belongs to
// a project", which made New folder look like it did nothing.
import assert from "node:assert/strict";
import test from "node:test";

import { localFrom } from "./localQuery.ts";
import { LOCAL_TABLE_SET } from "./localSchema.ts";
import { LocalStore } from "./localStore.ts";
import { installPlane, planeFrom } from "./planeRouter.ts";
import { __resetStudioPlane, setStudioProjectSource, studioFrom, studioRpc } from "./studioPlane.ts";
import {
  __resetStudioLibrary, adoptProjectCollections, studioInsert, studioRemove,
  studioRows, STUDIO_TABLE_SET,
} from "./studioLibrary.ts";

function install(store: LocalStore | null) {
  installPlane({
    from(table: string) {
      if (STUDIO_TABLE_SET.has(table)) return studioFrom(table);
      if (!store || !LOCAL_TABLE_SET.has(table)) return null;
      return localFrom(store, table);
    },
    mediaUrl: () => null,
    ownerId: () => (store ? "owner" : null),
    rpc: () => null,
  });
}

test("a collection folder can be created with no project open", async () => {
  __resetStudioPlane();
  __resetStudioLibrary();
  install(null);

  const created = await studioFrom("collections").insert({ name: "Plates" }).select("*").single();
  assert.equal(created.error, null);
  assert.equal(created.data.name, "Plates");
  assert.equal(created.data.parent_id, null);

  const nested = await studioFrom("collections")
    .insert({ name: "Night", parent_id: created.data.id }).select("*").single();
  assert.equal(nested.error, null);
  assert.equal(nested.data.parent_id, created.data.id);

  const listed = await studioFrom("collections").select("*");
  assert.equal(listed.data.length, 2);

  installPlane(null);
  __resetStudioPlane();
  __resetStudioLibrary();
});

test("deleting a collection drops nested folders and memberships, not the media", () => {
  __resetStudioLibrary();
  const [root] = studioInsert("collections", [{ name: "Refs" }]);
  const [child] = studioInsert("collections", [{ name: "Plates", parent_id: root.id }]);
  studioInsert("collection_assets", [{ collection_id: child.id, asset_id: "asset-1" }]);
  studioRemove("collections", [root]);
  assert.equal(studioRows("collections").length, 0);
  assert.equal(studioRows("collection_assets").length, 0);
  __resetStudioLibrary();
});

test("project collections are copied into the studio document once", () => {
  __resetStudioLibrary();
  const store = new LocalStore("11111111-1111-4111-8111-111111111111", "owner");
  store.insert("collections", [{
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    name: "Refs",
    parent_id: null,
  }]);
  store.insert("assets", [{
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    b2_key: "images/a.png", kind: "image",
  }]);
  store.insert("collection_assets", [{
    collection_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    asset_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  }]);

  assert.equal(adoptProjectCollections([store]), 2);
  assert.equal(studioRows("collections").length, 1);
  assert.equal(studioRows("collection_assets").length, 1);
  assert.equal(adoptProjectCollections([store]), 0);
  __resetStudioLibrary();
});

test("collection counts read studio memberships, including with a project open", async () => {
  __resetStudioPlane();
  __resetStudioLibrary();
  const store = new LocalStore("11111111-1111-4111-8111-111111111111", "owner");
  store.insert("projects", [{ id: store.projectId, title: "A", medium: "film" }]);
  store.insert("assets", [{
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    b2_key: "images/a.png", kind: "image", project_id: store.projectId,
  }]);
  install(store);
  setStudioProjectSource(() => [store]);
  const folder = studioInsert("collections", [{ name: "Plates" }])[0];
  await studioFrom("collection_assets").upsert({
    collection_id: folder.id,
    asset_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  });

  const counted = await studioRpc("collection_counts");
  assert.equal(counted.error, null);
  const row = ((counted.data ?? []) as { collection_id: string; n: number }[])
    .find((r) => r.collection_id === folder.id);
  assert.equal(row?.n, 1);

  const viaPlane = await planeFrom("collections")!.select("*");
  assert.equal(viaPlane.data.length, 1);

  installPlane(null);
  __resetStudioPlane();
  __resetStudioLibrary();
});
