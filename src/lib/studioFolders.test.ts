import assert from "node:assert/strict";
import test from "node:test";

import { __resetStudioPlane } from "./studioPlane.ts";
import { savePromptPreset } from "./db/promptPresets.ts";
import {
  createStudioFolder, deleteStudioFolder, fileStudioItem, folderPath,
  folderWouldCycle, loadStudioFolders, moveStudioFolder,
} from "./db/studioFolders.ts";
import { studioFind, studioInsert } from "./studioLibrary.ts";

test("prompt folders nest, refuse a cycle, and lift items when a folder is deleted", async () => {
  __resetStudioPlane();
  const refs = await createStudioFolder("prompts", "Refs");
  const night = await createStudioFolder("prompts", "Night", refs.id);
  const preset = await savePromptPreset({ name: "Rain", prompt: "wet glass", folder_id: night.id });
  assert.equal(preset.folder_id, night.id);
  const kept = await savePromptPreset({ id: preset.id, name: "Rain", prompt: "wet glass at night" });
  assert.equal(kept.folder_id, night.id, "an update that omits folder_id keeps the preset filed");
  assert.deepEqual(folderPath(await loadStudioFolders("prompts"), night.id).map((f) => f.name), ["Refs", "Night"]);

  await assert.rejects(() => moveStudioFolder("prompts", refs.id, night.id), /cannot sit inside itself/);
  assert.equal(folderWouldCycle(await loadStudioFolders("prompts"), refs.id, night.id), true);

  await deleteStudioFolder("prompts", refs.id);
  assert.equal((await loadStudioFolders("prompts")).length, 0);
  assert.equal(studioFind("prompt_presets", preset.id)?.folder_id, null,
    "deleting a folder unfiles the preset rather than deleting it");
});

test("bible folders stay separate from prompt folders", async () => {
  __resetStudioPlane();
  const chars = await createStudioFolder("bible", "Characters");
  studioInsert("library_bible_entries", [{ id: "e1", kind: "character", name: "Rei" }]);
  await fileStudioItem("bible", "e1", chars.id);
  assert.equal(studioFind("library_bible_entries", "e1")?.folder_id, chars.id);
  assert.equal((await loadStudioFolders("prompts")).length, 0);
  assert.equal((await loadStudioFolders("bible")).length, 1);
});
