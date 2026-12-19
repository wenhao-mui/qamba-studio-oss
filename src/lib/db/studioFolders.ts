// Nested folders for the prompt library and the Bible library. A folder
// groups rows; it does not own them. Deleting a folder moves its presets or
// entries up to the parent (or the root) and takes nested folders with it.
import { studioFind, studioInsert, studioRemove, studioRows, studioUpdate } from "../studioLibrary.ts";
import type { Row } from "../localStore.ts";

export type StudioLibraryKind = "prompts" | "bible";

export interface StudioFolder {
  id: string;
  parent_id: string | null;
  name: string;
  idx: number;
  created_at: string;
  updated_at: string;
}

const FOLDER_TABLE: Record<StudioLibraryKind, string> = {
  prompts: "prompt_folders",
  bible: "bible_folders",
};

const ITEM_TABLE: Record<StudioLibraryKind, string> = {
  prompts: "prompt_presets",
  bible: "library_bible_entries",
};

function asFolder(row: Row): StudioFolder {
  return {
    id: String(row.id),
    parent_id: (row.parent_id ?? null) as string | null,
    name: String(row.name ?? "Untitled"),
    idx: Number(row.idx ?? 0) || 0,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  };
}

export function folderParentId(f: Pick<StudioFolder, "parent_id">): string | null {
  return f.parent_id ?? null;
}

export function folderItemId(row: { folder_id?: string | null }): string | null {
  return row.folder_id ?? null;
}

export async function loadStudioFolders(library: StudioLibraryKind): Promise<StudioFolder[]> {
  return studioRows(FOLDER_TABLE[library]).map(asFolder)
    .sort((a, b) => a.idx - b.idx || a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name));
}

export async function createStudioFolder(
  library: StudioLibraryKind, name: string, parentId?: string | null,
): Promise<StudioFolder> {
  const parent = parentId ?? null;
  if (parent && !studioFind(FOLDER_TABLE[library], parent)) {
    throw new Error(`no folder ${parent}`);
  }
  const siblings = studioRows(FOLDER_TABLE[library]).filter((r) => (r.parent_id ?? null) === parent);
  const [row] = studioInsert(FOLDER_TABLE[library], [{
    name: name.trim() || "Untitled",
    parent_id: parent,
    idx: siblings.length,
  }]);
  return asFolder(row);
}

export async function renameStudioFolder(
  library: StudioLibraryKind, id: string, name: string,
): Promise<void> {
  const existing = studioFind(FOLDER_TABLE[library], id);
  if (!existing) throw new Error(`no folder ${id}`);
  studioUpdate(FOLDER_TABLE[library], [existing], { name: name.trim() || "Untitled" });
}

export function folderWouldCycle(
  all: StudioFolder[], id: string, newParentId: string | null,
): boolean {
  if (!newParentId) return false;
  if (newParentId === id) return true;
  const byId = new Map(all.map((f) => [f.id, f]));
  const seen = new Set<string>();
  let cur: string | null = newParentId;
  while (cur) {
    if (cur === id) return true;
    if (seen.has(cur)) return true;
    seen.add(cur);
    const row = byId.get(cur);
    cur = row ? folderParentId(row) : null;
  }
  return false;
}

export async function moveStudioFolder(
  library: StudioLibraryKind, id: string, parentId: string | null,
): Promise<void> {
  const all = await loadStudioFolders(library);
  if (folderWouldCycle(all, id, parentId)) throw new Error("A folder cannot sit inside itself.");
  if (parentId && !all.some((f) => f.id === parentId)) throw new Error(`no folder ${parentId}`);
  const existing = studioFind(FOLDER_TABLE[library], id);
  if (!existing) throw new Error(`no folder ${id}`);
  studioUpdate(FOLDER_TABLE[library], [existing], { parent_id: parentId });
}

export function folderChildren(all: StudioFolder[], parentId: string | null): StudioFolder[] {
  return all.filter((f) => folderParentId(f) === parentId);
}

export function folderPath(all: StudioFolder[], id: string): StudioFolder[] {
  const byId = new Map(all.map((f) => [f.id, f]));
  const self = byId.get(id);
  if (!self) return [];
  const chain: StudioFolder[] = [];
  const seen = new Set<string>([id]);
  let cur: StudioFolder | undefined = self;
  while (cur) {
    const pid = folderParentId(cur);
    if (!pid || seen.has(pid)) break;
    const parent = byId.get(pid);
    if (!parent) break;
    seen.add(pid);
    chain.push(parent);
    cur = parent;
  }
  return [...chain.reverse(), self];
}

export function folderSubtreeIds(all: StudioFolder[], id: string): Set<string> {
  const ids = new Set<string>([id]);
  const walk = (parentId: string) => {
    for (const child of folderChildren(all, parentId)) {
      if (ids.has(child.id)) continue;
      ids.add(child.id);
      walk(child.id);
    }
  };
  walk(id);
  return ids;
}

export type StudioFolderTreeRow = { folder: StudioFolder; depth: number; hasChildren: boolean };

export function flattenStudioFolderTree(
  all: StudioFolder[], expanded: ReadonlySet<string>,
): StudioFolderTreeRow[] {
  const known = new Set(all.map((f) => f.id));
  const roots = all.filter((f) => {
    const pid = folderParentId(f);
    return pid == null || !known.has(pid);
  });
  const out: StudioFolderTreeRow[] = [];
  const walk = (nodes: StudioFolder[], depth: number) => {
    for (const folder of nodes) {
      const kids = folderChildren(all, folder.id);
      out.push({ folder, depth, hasChildren: kids.length > 0 });
      if (kids.length && expanded.has(folder.id)) walk(kids, depth + 1);
    }
  };
  walk(roots, 0);
  return out;
}

/** File a preset or Bible entry into a folder. Null moves it to the root. */
export async function fileStudioItem(
  library: StudioLibraryKind, itemId: string, folderId: string | null,
): Promise<void> {
  const table = ITEM_TABLE[library];
  const existing = studioFind(table, itemId);
  if (!existing) throw new Error(`no ${library} item ${itemId}`);
  if (folderId && !studioFind(FOLDER_TABLE[library], folderId)) {
    throw new Error(`no folder ${folderId}`);
  }
  studioUpdate(table, [existing], { folder_id: folderId });
}

/** Drops the folder and nested folders. Items move to the deleted folder's parent. */
export async function deleteStudioFolder(library: StudioLibraryKind, id: string): Promise<void> {
  const all = await loadStudioFolders(library);
  const self = all.find((f) => f.id === id);
  if (!self) return;
  const gone = folderSubtreeIds(all, id);
  const liftTo = folderParentId(self);
  const items = studioRows(ITEM_TABLE[library]).filter((r) => gone.has(String(r.folder_id ?? "")));
  for (const item of items) studioUpdate(ITEM_TABLE[library], [item], { folder_id: liftTo });
  const folders = studioRows(FOLDER_TABLE[library]).filter((r) => gone.has(String(r.id)));
  if (folders.length) studioRemove(FOLDER_TABLE[library], folders);
}
