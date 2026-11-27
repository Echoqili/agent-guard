#!/usr/bin/env node
/**
 * npx installer for an Antigravity plugin.
 *   npx @echoqili/agent-guard
 *   npx @echoqili/agy-doctor
 *
 * Copies the packaged plugin files into ~/.gemini/config/plugins/<name>,
 * then runs every scripts/*.test.mjs as a self-check.
 * Zero dependencies, Node.js 20+.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(PKG_ROOT, 'plugin.json'), 'utf8'));
const name = manifest.name;
// AGY_PLUGINS_DIR overrides the plugins root (used for testing / custom layouts).
const pluginsRoot = process.env.AGY_PLUGINS_DIR
  ? resolve(process.env.AGY_PLUGINS_DIR)
  : join(homedir(), '.gemini', 'config', 'plugins');
const dest = join(pluginsRoot, name);

// Never overwrite a live git checkout's own metadata or npm internals.
const SKIP = new Set(['node_modules', '.git', '.github', 'package.json', 'package-lock.json']);

try {
  mkdirSync(dest, { recursive: true });
  let copied = 0;
  for (const entry of readdirSync(PKG_ROOT)) {
    if (SKIP.has(entry)) continue;
    cpSync(join(PKG_ROOT, entry), join(dest, entry), { recursive: true, force: true });
    copied++;
  }

  const scriptsDir = join(dest, 'scripts');
  const tests = existsSync(scriptsDir)
    ? readdirSync(scriptsDir).filter((f) => f.endsWith('.test.mjs'))
    : [];
  for (const t of tests) {
    const r = spawnSync(process.execPath, [join(scriptsDir, t)], { stdio: 'inherit' });
    if (r.status !== 0) {
      console.error(`\n[${name}] self-test FAILED: ${t}`);
      process.exit(1);
    }
  }

  console.log(`\n[${name}] installed -> ${dest}`);
  console.log(`[${name}] ${copied} entries copied, ${tests.length} self-test(s) passed.`);
  console.log(`[${name}] enable it:  agy plugin enable ${name}`);
  if (existsSync(join(dest, '.git'))) {
    console.log(`[${name}] note: an existing git checkout was kept; run 'git -C "${dest}" status' to review local changes.`);
  }
} catch (err) {
  console.error(`\n[${name}] install failed: ${err.message}`);
  process.exit(1);
}
