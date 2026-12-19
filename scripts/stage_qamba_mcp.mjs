#!/usr/bin/env node
// Copy the just-built `qamba-mcp` binary to the sidecar name Tauri's bundler
// looks for. Preferences tells Cursor and T3 Code to run the helper that sits
// next to the desktop executable, so the installed app has to carry both.
//
// Tauri's `externalBin` wants `binaries/qamba-mcp-<target-triple>[.exe]`.
// Cargo writes `target/release/qamba-mcp`, or `target/<triple>/release/` when
// `--target` was passed. This script is `beforeBundleCommand`, so both cargo
// outputs already exist and `TAURI_ENV_TARGET_TRIPLE` names the one being
// packed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const tauriDir = path.join(root, "src-tauri");
const debug = process.env.TAURI_ENV_DEBUG === "true";
const profile = debug ? "debug" : "release";
const exe = process.platform === "win32" ? ".exe" : "";

function hostTriple() {
  const r = spawnSync("rustc", ["-vV"], { encoding: "utf8" });
  const line = (r.stdout || "").split("\n").find((l) => l.startsWith("host:"));
  if (!line) {
    console.error("stage_qamba_mcp: rustc -vV did not print a host triple");
    process.exit(1);
  }
  return line.slice("host:".length).trim();
}

const triple = process.env.TAURI_ENV_TARGET_TRIPLE || hostTriple();
const targetDir = process.env.CARGO_TARGET_DIR
  ? path.resolve(process.env.CARGO_TARGET_DIR)
  : path.join(tauriDir, "target");

const candidates = [
  path.join(targetDir, triple, profile, `qamba-mcp${exe}`),
  path.join(targetDir, profile, `qamba-mcp${exe}`),
];
const src = candidates.find((p) => fs.existsSync(p));
if (!src) {
  console.error(
    "stage_qamba_mcp: qamba-mcp was not built. Looked in:\n"
    + candidates.map((p) => `  ${p}`).join("\n"));
  process.exit(1);
}

const destDir = path.join(tauriDir, "binaries");
const dest = path.join(destDir, `qamba-mcp-${triple}${exe}`);
fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(src, dest);
if (process.platform !== "win32") fs.chmodSync(dest, 0o755);
console.log(`• staged ${path.relative(root, src)} as ${path.relative(root, dest)}`);
