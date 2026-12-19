// The Prompts and Bible library tabs inside Library view.
import React, { useMemo, useState } from "react";
import { Film, FolderOpen, Image as ImageIcon, Plus, Trash2 } from "lucide-react";
import VideoPreviewThumb from "../ui/VideoPreviewThumb";
import { assetUrl } from "../../lib/db/assets";
import { deletePromptPreset, loadPresetSamples, loadPromptPresets } from "../../lib/db/promptPresets";
import type { PresetSample } from "../../lib/db/promptPresets";
import { loadLibraryBible } from "../../lib/db/libraryBible";
import {
  createStudioFolder, deleteStudioFolder, fileStudioItem, folderChildren, folderItemId,
  folderPath, folderWouldCycle, loadStudioFolders, moveStudioFolder, renameStudioFolder,
  type StudioFolder, type StudioLibraryKind,
} from "../../lib/db/studioFolders";
import { presetToGenPreset } from "../../lib/genRecipe";
import { studioRows } from "../../lib/studioLibrary";
import type { Asset, LibraryBibleEntry, PromptPreset } from "../../lib/db/types";
import { useLiveQuery } from "../../hooks/useLiveQuery";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";
import { startStudioFolderDrag, startStudioItemDrag, studioItemMime } from "./StudioFolderNav";

const FOLDER_MIME = "application/x-qamba-studio-folder";

function useStudioFolders(library: StudioLibraryKind) {
  return useLiveQuery(
    () => loadStudioFolders(library),
    [library === "prompts" ? "prompt_folders" : "bible_folders"],
  );
}

function FolderCrumb({
  root, folders, folderId, onOpen,
}: {
  root: string;
  folders: StudioFolder[];
  folderId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const path = folderId ? folderPath(folders, folderId) : [];
  return (
    <span className="ws-collcrumb">
      <button type="button" onClick={() => onOpen(null)}>{root}</button>
      {path.map((f, i) => (
        <span key={f.id}>
          <span className="ws-collcrumbsep">/</span>
          {i === path.length - 1
            ? <span>{f.name}</span>
            : <button type="button" onClick={() => onOpen(f.id)}>{f.name}</button>}
        </span>
      ))}
    </span>
  );
}

function FolderTile({
  library, folder, count, over, onOpen, onOver, onDropItem, onDropFolder, onRename, onDelete,
}: {
  library: StudioLibraryKind;
  folder: StudioFolder;
  count: number;
  over: boolean;
  onOpen: () => void;
  onOver: (id: string | null) => void;
  onDropItem: (itemId: string) => void;
  onDropFolder: (folderId: string) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const itemMime = studioItemMime(library);
  return (
    <div className={"ws-libfolder" + (over ? " over" : "")}
         draggable
         onDragStart={(e) => startStudioFolderDrag(e, library, folder.id)}
         onClick={onOpen}
         onDoubleClick={(e) => { e.stopPropagation(); onRename(); }}
         onDragOver={(e) => {
           const types = Array.from(e.dataTransfer.types);
           if (!types.includes(itemMime) && !types.includes(FOLDER_MIME)) return;
           e.preventDefault();
           e.dataTransfer.dropEffect = "move";
           onOver(folder.id);
         }}
         onDragLeave={(e) => {
           if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
           onOver(null);
         }}
         onDrop={(e) => {
           e.preventDefault();
           e.stopPropagation();
           onOver(null);
           const itemId = e.dataTransfer.getData(itemMime);
           if (itemId) { onDropItem(itemId); return; }
           const dragged = e.dataTransfer.getData(FOLDER_MIME);
           if (dragged && dragged !== folder.id) onDropFolder(dragged);
         }}
         title={`Open ${folder.name} — drag items or folders onto it to file them here`}>
      <span className="ws-libfoldericon"><FolderOpen size={18} /></span>
      <span className="ws-libfoldername">{folder.name}</span>
      <span className="mono">{count}</span>
      <button type="button" className={"ws-libfolderdel" + (armed ? " armed" : "")}
              title={armed
                ? "Click again to delete this folder — nested folders go with it, the items stay"
                : "Delete this folder — nested folders go with it, the items stay"}
              onClick={(e) => {
                e.stopPropagation();
                if (!armed) { setArmed(true); return; }
                setArmed(false);
                onDelete();
              }}
              onBlur={() => setArmed(false)}>
        <Trash2 size={12} />
      </button>
    </div>
  );
}

function FolderMove({
  folders, value, onMove,
}: {
  folders: StudioFolder[];
  value: string | null;
  onMove: (folderId: string | null) => void;
}) {
  return (
    <select className="ws-input ws-foldermove" value={value ?? ""}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onMove(e.target.value || null)}
            title="Move to folder">
      <option value="">Root</option>
      {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
    </select>
  );
}

export function PromptLibraryPanel({
  projectId, folderId, onOpenFolder,
}: {
  projectId: string | null;
  folderId: string | null;
  onOpenFolder: (id: string | null) => void;
}) {
  const ws = useWorkspaceStore();
  const [kind, setKind] = useState<"" | "image" | "video">("");
  const [tag, setTag] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const { data: folders } = useStudioFolders("prompts");
  const { data: allRows } = useLiveQuery(
    () => loadPromptPresets({
      projectId, kind: kind || undefined, tag: tag || undefined, search: search || undefined,
    }),
    ["prompt_presets"],
    [projectId, kind, tag, search],
  );
  const { data: samples } = useLiveQuery(
    async () => loadPresetSamples((allRows ?? []).map((p) => p.id)),
    ["prompt_preset_samples", "studio_assets"],
    [(allRows ?? []).map((p) => p.id).join(",")],
  );
  const searching = !!(search || tag || kind);
  const kids = folderChildren(folders ?? [], folderId);
  const rows = (allRows ?? []).filter((p) => searching || folderItemId(p) === folderId);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of allRows ?? []) {
      const id = folderItemId(p);
      if (!id) continue;
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [allRows]);

  const commitNew = async () => {
    const name = (newName ?? "").trim();
    setNewName(null);
    if (!name) return;
    const folder = await createStudioFolder("prompts", name, folderId);
    onOpenFolder(folder.id);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="ws-libfilters">
        <FolderCrumb root="Prompt presets" folders={folders ?? []} folderId={folderId} onOpen={onOpenFolder} />
        <span style={{ flex: 1 }} />
        <button className="ws-ghost" onClick={() => setNewName("")}><Plus size={13} /> New folder</button>
        <button className="ws-primary" onClick={() => ws.openModal({ kind: "promptPreset", projectId, folderId })}>
          <Plus size={14} /> New preset
        </button>
      </div>
      {newName !== null && (
        <input className="ws-collinput" autoFocus value={newName} placeholder="Folder name…"
               onChange={(e) => setNewName(e.target.value)}
               onBlur={() => void commitNew()}
               onKeyDown={(e) => {
                 if (e.key === "Enter") void commitNew();
                 if (e.key === "Escape") setNewName(null);
               }} />
      )}
      <div className="ws-libfilters">
        <input className="ws-input" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <input className="ws-input" placeholder="Tag" value={tag} onChange={(e) => setTag(e.target.value)} />
        {(["", "image", "video"] as const).map((k) => (
          <button key={k || "all"} className={"ws-ghost" + (kind === k ? " on" : "")} onClick={() => setKind(k)}>{k || "All"}</button>
        ))}
      </div>
      <div className="ws-libgrid">
        {!searching && kids.map((f) => (
          renaming?.id === f.id ? (
            <input key={f.id} className="ws-collinput" autoFocus value={renaming.name}
                   onChange={(e) => setRenaming({ id: f.id, name: e.target.value })}
                   onBlur={() => {
                     const name = renaming.name.trim();
                     setRenaming(null);
                     if (name) void renameStudioFolder("prompts", f.id, name);
                   }}
                   onKeyDown={(e) => {
                     if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                     if (e.key === "Escape") setRenaming(null);
                   }} />
          ) : (
            <FolderTile key={f.id} library="prompts" folder={f} count={counts.get(f.id) ?? 0}
                        over={over === f.id} onOpen={() => onOpenFolder(f.id)} onOver={setOver}
                        onDropItem={(id) => void fileStudioItem("prompts", id, f.id)}
                        onDropFolder={(id) => {
                          if (folderWouldCycle(folders ?? [], id, f.id)) return;
                          void moveStudioFolder("prompts", id, f.id);
                        }}
                        onRename={() => setRenaming({ id: f.id, name: f.name })}
                        onDelete={() => void deleteStudioFolder("prompts", f.id)} />
          )
        ))}
        {rows.map((p) => {
          const mine = samples?.get(p.id) ?? [];
          const cover = mine.find((s) => s.role === "cover") ?? mine[0];
          const url = cover ? assetUrl(cover.asset) : null;
          const video = cover && (cover.asset.kind === "video" || cover.asset.kind === "render");
          return (
            <div key={p.id} className="ws-libcard" style={{ textAlign: "left" }}
                 draggable
                 onDragStart={(e) => startStudioItemDrag(e, "prompts", p.id)}>
              <button className="ws-libthumb" onClick={() => setOpen(open === p.id ? null : p.id)} style={{ display: "block", width: "100%" }}>
                {cover && video ? <VideoPreviewThumb src={url ?? undefined} />
                  : url ? <img src={url} alt="" /> : <ImageIcon size={20} />}
                <span className="ws-badge">{p.kind}</span>
                {mine.length > 1 && <span className="ws-badge" style={{ left: 8 }}>+{mine.length - 1}</span>}
              </button>
              <div className="ws-presetcard-body">
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div className="mono" style={{ fontSize: 10.5, color: "var(--low)" }}>{p.tags.join(" · ")}</div>
              </div>
              {open === p.id && (
                <div className="ws-presetcard-open">
                  <div style={{ fontSize: 12.5, lineHeight: 1.5 }}>{p.prompt}</div>
                  <div style={{ display: "flex", gap: 8, overflow: "auto" }}>
                    {mine.map((s) => {
                      const u = assetUrl(s.asset);
                      const v = s.asset.kind === "video" || s.asset.kind === "render";
                      return (
                        <div key={s.asset.id} style={{ width: 80, flex: "none" }}>
                          {v ? <VideoPreviewThumb src={u ?? undefined} /> : u ? <img src={u} alt="" style={{ width: 80, height: 54, objectFit: "cover", borderRadius: 8 }} /> : null}
                        </div>
                      );
                    })}
                  </div>
                  <div className="ws-chiprow">
                    <button className="ws-ghost" onClick={() => void presetToGenPreset(p).then((g) => ws.reuseGeneration(g))}>Apply in composer</button>
                    <button className="ws-ghost" onClick={() => ws.openModal({ kind: "promptPreset", presetId: p.id, projectId, draft: p })}>Edit</button>
                    <FolderMove folders={folders ?? []} value={folderItemId(p)}
                                onMove={(id) => void fileStudioItem("prompts", p.id, id)} />
                    <button className="ws-ghost" onClick={() => void deletePromptPreset(p.id)}><Trash2 size={12} /></button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!kids.length && !rows.length && (
        <div className="ws-empty">{searching ? "No prompt presets match." : folderId ? "This folder is empty." : "No prompt presets yet."}</div>
      )}
    </div>
  );
}

export function BibleLibraryPanel({
  projectId, folderId, onOpenFolder,
}: {
  projectId: string | null;
  folderId: string | null;
  onOpenFolder: (id: string | null) => void;
}) {
  const ws = useWorkspaceStore();
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [over, setOver] = useState<string | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const { data: folders } = useStudioFolders("bible");
  const { data: allRows } = useLiveQuery(
    () => loadLibraryBible({
      kind: kind ? kind as LibraryBibleEntry["kind"] : undefined,
      search: search || undefined,
    }),
    ["library_bible_entries"],
    [kind, search],
  );
  const searching = !!(search || kind);
  const kids = folderChildren(folders ?? [], folderId);
  const rows = (allRows ?? []).filter((e) => searching || folderItemId(e) === folderId);
  const links = studioRows("library_bible_assets");
  const assets = new Map(studioRows("studio_assets").map((a) => [String(a.id), a as Asset]));
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of allRows ?? []) {
      const id = folderItemId(e);
      if (!id) continue;
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [allRows]);

  const commitNew = async () => {
    const name = (newName ?? "").trim();
    setNewName(null);
    if (!name) return;
    const folder = await createStudioFolder("bible", name, folderId);
    onOpenFolder(folder.id);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="ws-libfilters">
        <FolderCrumb root="Bible library" folders={folders ?? []} folderId={folderId} onOpen={onOpenFolder} />
        <span style={{ flex: 1 }} />
        <button className="ws-ghost" onClick={() => setNewName("")}><Plus size={13} /> New folder</button>
        {projectId && (
          <button className="ws-primary" onClick={() => ws.openModal({ kind: "libraryImport", projectId, bibleKind: kind || undefined })}>
            Add to this project
          </button>
        )}
      </div>
      {newName !== null && (
        <input className="ws-collinput" autoFocus value={newName} placeholder="Folder name…"
               onChange={(e) => setNewName(e.target.value)}
               onBlur={() => void commitNew()}
               onKeyDown={(e) => {
                 if (e.key === "Enter") void commitNew();
                 if (e.key === "Escape") setNewName(null);
               }} />
      )}
      <div className="ws-libfilters">
        <input className="ws-input" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        {["", "character", "environment", "prop", "style", "lore"].map((k) => (
          <button key={k || "all"} className={"ws-ghost" + (kind === k ? " on" : "")} onClick={() => setKind(k)}>{k || "All"}</button>
        ))}
      </div>
      <div className="ws-entrygrid">
        {!searching && kids.map((f) => (
          renaming?.id === f.id ? (
            <input key={f.id} className="ws-collinput" autoFocus value={renaming.name}
                   onChange={(e) => setRenaming({ id: f.id, name: e.target.value })}
                   onBlur={() => {
                     const name = renaming.name.trim();
                     setRenaming(null);
                     if (name) void renameStudioFolder("bible", f.id, name);
                   }}
                   onKeyDown={(e) => {
                     if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                     if (e.key === "Escape") setRenaming(null);
                   }} />
          ) : (
            <FolderTile key={f.id} library="bible" folder={f} count={counts.get(f.id) ?? 0}
                        over={over === f.id} onOpen={() => onOpenFolder(f.id)} onOver={setOver}
                        onDropItem={(id) => void fileStudioItem("bible", id, f.id)}
                        onDropFolder={(id) => {
                          if (folderWouldCycle(folders ?? [], id, f.id)) return;
                          void moveStudioFolder("bible", id, f.id);
                        }}
                        onRename={() => setRenaming({ id: f.id, name: f.name })}
                        onDelete={() => void deleteStudioFolder("bible", f.id)} />
          )
        ))}
        {rows.map((e) => {
          const sheet = links.filter((l) => l.entry_id === e.id).map((l) => assets.get(String(l.asset_id))).filter(Boolean) as Asset[];
          const cover = sheet[0];
          return (
            <div key={e.id} className="ws-entrycard"
                 draggable
                 onDragStart={(ev) => startStudioItemDrag(ev, "bible", e.id)}>
              <div style={{ height: 120, background: "rgba(255,255,255,.04)" }}>
                {cover && assetUrl(cover) ? <img src={assetUrl(cover) ?? ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Film size={18} />}
              </div>
              <div style={{ padding: "12px 14px 14px" }}>
                <div style={{ fontWeight: 600 }}>{e.name}</div>
                <div className="mono" style={{ fontSize: 10.5, marginTop: 4 }}>{e.kind}{sheet.length ? ` · ${sheet.length} refs` : ""}</div>
                <FolderMove folders={folders ?? []} value={folderItemId(e)}
                            onMove={(id) => void fileStudioItem("bible", e.id, id)} />
              </div>
            </div>
          );
        })}
      </div>
      {!kids.length && !rows.length && (
        <div className="ws-empty">{searching ? "No Bible entries match." : folderId ? "This folder is empty." : "The global Bible is empty."}</div>
      )}
    </div>
  );
}
