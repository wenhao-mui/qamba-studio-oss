// Sidebar tree for prompt-library or Bible-library folders. Same gestures as
// collection folders: click to open, drag to nest, drop an item to file it.
import React, { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, FolderOpen, FolderPlus, Plus, X } from "lucide-react";
import {
  createStudioFolder, deleteStudioFolder, fileStudioItem, flattenStudioFolderTree,
  folderPath, folderSubtreeIds, folderWouldCycle, moveStudioFolder, renameStudioFolder,
  type StudioFolder, type StudioLibraryKind,
} from "../../lib/db/studioFolders";

const ITEM_MIME: Record<StudioLibraryKind, string> = {
  prompts: "application/x-qamba-preset",
  bible: "application/x-qamba-bible",
};
const FOLDER_MIME = "application/x-qamba-studio-folder";

export function studioItemMime(library: StudioLibraryKind): string {
  return ITEM_MIME[library];
}

export function startStudioItemDrag(e: React.DragEvent, library: StudioLibraryKind, id: string) {
  e.dataTransfer.setData(ITEM_MIME[library], id);
  e.dataTransfer.effectAllowed = "move";
}

export function startStudioFolderDrag(e: React.DragEvent, library: StudioLibraryKind, id: string) {
  e.dataTransfer.setData(FOLDER_MIME, id);
  e.dataTransfer.setData("application/x-qamba-studio-library", library);
  e.dataTransfer.effectAllowed = "move";
}

export default function StudioFolderNav({
  library, label, folders, counts, openId, active, onOpen,
}: {
  library: StudioLibraryKind;
  label: string;
  folders: StudioFolder[];
  counts: Map<string | null, number>;
  openId: string | null;
  active: boolean;
  onOpen: (folderId: string | null) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [newName, setNewName] = useState<string | null>(null);
  const [newParent, setNewParent] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const tree = flattenStudioFolderTree(folders, expanded);
  const itemMime = ITEM_MIME[library];
  useEffect(() => {
    if (!openId) return;
    const ancestors = folderPath(folders, openId).slice(0, -1);
    if (!ancestors.length) return;
    setExpanded((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const a of ancestors) if (!next.has(a.id)) { next.add(a.id); changed = true; }
      return changed ? next : prev;
    });
  }, [openId, folders]);

  const carriesItem = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(itemMime);
  const carriesFolder = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes(FOLDER_MIME);

  const dropTarget = (
    key: string,
    folderId: string | null,
  ) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!carriesItem(e) && !carriesFolder(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(key);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setOver((o) => (o === key ? null : o));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      const itemId = e.dataTransfer.getData(itemMime);
      if (itemId) { void fileStudioItem(library, itemId, folderId); return; }
      const dragged = e.dataTransfer.getData(FOLDER_MIME);
      const from = e.dataTransfer.getData("application/x-qamba-studio-library");
      if (!dragged || (from && from !== library) || dragged === folderId) return;
      if (folderWouldCycle(folders, dragged, folderId)) return;
      void moveStudioFolder(library, dragged, folderId).then(() => {
        if (folderId) setExpanded((prev) => new Set(prev).add(folderId));
      });
    },
  });

  const startNew = (parentId: string | null) => {
    setNewParent(parentId);
    setNewName("");
    if (parentId) setExpanded((prev) => new Set(prev).add(parentId));
    onOpen(parentId);
  };
  const commitNew = async () => {
    const name = (newName ?? "").trim();
    const parentId = newParent;
    setNewName(null);
    setNewParent(null);
    if (!name) return;
    const folder = await createStudioFolder(library, name, parentId);
    if (parentId) setExpanded((prev) => new Set(prev).add(parentId));
    onOpen(folder.id);
  };
  const commitRename = async () => {
    const r = renaming;
    setRenaming(null);
    if (r && r.name.trim()) await renameStudioFolder(library, r.id, r.name);
  };
  const dropFolder = async (id: string) => {
    const parent = folders.find((f) => f.id === id)?.parent_id ?? null;
    const gone = folderSubtreeIds(folders, id);
    await deleteStudioFolder(library, id);
    if (openId && gone.has(openId)) onOpen(parent);
  };

  return (
    <>
      <div className={"ws-libsechead" + (over === "root" ? " over" : "")}
           {...dropTarget("root", null)}
           title="Drop a folder here to move it to the top level">
        <button className={"ws-studioroot" + (active && openId == null ? " on" : "")}
                onClick={() => onOpen(null)}>
          <span>{label}</span>
          <span className="mono">{counts.get(null) ?? 0}</span>
        </button>
        <button className="ws-collnew" title={openId ? "New folder inside this folder" : "New folder"}
                onClick={() => startNew(active ? openId : null)}>
          <Plus size={12} />
        </button>
      </div>
      {newName !== null && newParent === null && (
        <input className="ws-collinput" autoFocus value={newName} placeholder="Folder name…"
               onChange={(e) => setNewName(e.target.value)}
               onBlur={() => void commitNew()}
               onKeyDown={(e) => {
                 if (e.key === "Enter") void commitNew();
                 if (e.key === "Escape") { setNewName(null); setNewParent(null); }
               }} />
      )}
      {tree.map(({ folder: f, depth, hasChildren }) => (
        <div key={f.id}>
          {renaming?.id === f.id ? (
            <input className="ws-collinput" autoFocus value={renaming.name}
                   style={{ marginLeft: depth * 12 }}
                   onChange={(e) => setRenaming({ id: f.id, name: e.target.value })}
                   onBlur={() => void commitRename()}
                   onKeyDown={(e) => {
                     if (e.key === "Enter") void commitRename();
                     if (e.key === "Escape") setRenaming(null);
                   }} />
          ) : (
            <div className={"ws-collrow" + (over === f.id ? " over" : "")}
                 style={{ paddingLeft: depth * 12 }}
                 draggable
                 onDragStart={(e) => startStudioFolderDrag(e, library, f.id)}
                 {...dropTarget(f.id, f.id)}>
              <button className={"ws-colltwist" + (hasChildren ? "" : " leaf")}
                      title={hasChildren
                        ? (expanded.has(f.id) ? "Collapse folder" : "Expand folder")
                        : undefined}
                      tabIndex={hasChildren ? 0 : -1}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!hasChildren) return;
                        setExpanded((prev) => {
                          const next = new Set(prev);
                          if (next.has(f.id)) next.delete(f.id); else next.add(f.id);
                          return next;
                        });
                      }}>
                {expanded.has(f.id) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </button>
              <button className={"ws-collpick" + (active && openId === f.id ? " on" : "")}
                      onClick={() => onOpen(f.id)}
                      onDoubleClick={() => setRenaming({ id: f.id, name: f.name })}
                      title="Drag items onto this folder to file them — double-click to rename">
                <span className="ws-collname"><FolderOpen size={12} />{f.name}</span>
                <span className="mono">{counts.get(f.id) ?? 0}</span>
              </button>
              <button className="ws-collnest"
                      title={`New folder inside ${f.name}`}
                      onClick={() => startNew(f.id)}>
                <FolderPlus size={11} />
              </button>
              <button className={"ws-colldrop" + (armed === f.id ? " armed" : "")}
                      title={armed === f.id
                        ? "Click again to delete this folder — nested folders go with it, the items stay in the library"
                        : "Delete this folder — nested folders go with it, the items stay in the library"}
                      onClick={() => {
                        if (armed !== f.id) { setArmed(f.id); return; }
                        setArmed(null);
                        void dropFolder(f.id);
                      }}
                      onBlur={() => setArmed((a) => (a === f.id ? null : a))}>
                {armed === f.id ? <Check size={11} /> : <X size={11} />}
              </button>
            </div>
          )}
          {newName !== null && newParent === f.id && (
            <input className="ws-collinput" autoFocus value={newName} placeholder="Folder name…"
                   style={{ marginLeft: (depth + 1) * 12 }}
                   onChange={(e) => setNewName(e.target.value)}
                   onBlur={() => void commitNew()}
                   onKeyDown={(e) => {
                     if (e.key === "Enter") void commitNew();
                     if (e.key === "Escape") { setNewName(null); setNewParent(null); }
                   }} />
          )}
        </div>
      ))}
    </>
  );
}
