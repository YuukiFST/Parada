#!/usr/bin/env node
// sync-skills.mjs — `pnpm skills:sync`: mirrors `.agents/skills/` (the source of truth) into
// `.claude/skills/`, where Claude Code discovers project skills. Other agents (Codex, Cursor, pi,
// OpenCode) read `.agents/skills/` directly.
//
// The mirror is a byte copy: files missing or different in `.claude/skills/` are written, files
// that no longer exist in `.agents/skills/` are deleted, identical files are left alone. Running it
// twice changes nothing the second time. A plain copy, not a symlink: symlinks on Windows need
// Developer Mode or an elevated shell.
//
// Usage: node scripts/sync-skills.mjs           (sync, prints what changed)
//        node scripts/sync-skills.mjs --check   (changes nothing; exit 1 when the mirror differs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, '.agents', 'skills');
const DST = path.join(ROOT, '.claude', 'skills');
const check = process.argv.includes('--check');

/** Relative paths (forward slashes) of every file under `dir`; empty when `dir` does not exist. */
function files(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
}

if (!fs.existsSync(SRC)) {
  console.error(`✖ skills:sync: ${path.relative(ROOT, SRC)} does not exist; nothing to mirror.`);
  process.exit(2);
}

const src = files(SRC);
const srcSet = new Set(src);
const changes = [];

for (const rel of src) {
  const from = path.join(SRC, rel);
  const to = path.join(DST, rel);
  const same = fs.existsSync(to) && fs.readFileSync(from).equals(fs.readFileSync(to));
  if (same) continue;
  changes.push(`${fs.existsSync(to) ? 'update' : 'add'} ${rel}`);
  if (!check) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

for (const rel of files(DST)) {
  if (srcSet.has(rel)) continue;
  changes.push(`delete ${rel}`);
  if (!check) fs.rmSync(path.join(DST, rel));
}

// Directories left empty by deletions go too, deepest first.
if (!check && fs.existsSync(DST)) {
  const dirs = fs
    .readdirSync(DST, { recursive: true, withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(e.parentPath, e.name))
    .sort((a, b) => b.length - a.length);
  for (const d of dirs) if (fs.readdirSync(d).length === 0) fs.rmdirSync(d);
}

for (const c of changes) console.log(c);
if (check) {
  if (changes.length) {
    console.error(
      `✖ .claude/skills differs from .agents/skills in ${changes.length} file(s); run pnpm skills:sync.`,
    );
    process.exit(1);
  }
  console.log(`✓ .claude/skills matches .agents/skills (${src.length} files).`);
} else {
  console.log(
    `✓ .claude/skills mirrors .agents/skills: ${src.length} files, ${changes.length} changed.`,
  );
}
