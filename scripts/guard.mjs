#!/usr/bin/env node
// agent-guard: dangerous-command gate, per-turn git checkpoints and rollback.
// Hook modes read the hook payload on stdin and always fail open ({}).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REF_PREFIX = 'refs/agent-guard/';
const KEEP = 50;
const IDENTITY = {
  GIT_AUTHOR_NAME: 'agent-guard',
  GIT_AUTHOR_EMAIL: 'agent-guard@localhost',
  GIT_COMMITTER_NAME: 'agent-guard',
  GIT_COMMITTER_EMAIL: 'agent-guard@localhost',
};

// First match wins, so rules are ordered by severity. `[^;&|\n]*` keeps a match inside one shell command.
const RULES = [
  ['deny', /\b(?:stop-process|spps|taskkill|pkill|killall|kill)\b[^;&|\n]*\bantigravity/i,
    '结束 Antigravity 自身进程会中断当前会话'],
  ['deny', /\bantigravity\b[^;&|\n]*\|\s*(?:stop-process|spps|kill)\b/i,
    '结束 Antigravity 自身进程会中断当前会话'],
  ['deny', /\brm\s+(?:-\S+\s+)*-[a-z]*(?:r[a-z]*f|f[a-z]*r)[a-z]*\s+(?:--no-preserve-root\s+)?['"]?(?:\/\*?|~\/?\*?|\$HOME\/?\*?)['"]?(?=\s|$|[;&|])/i,
    '递归删除根目录或用户主目录'],
  ['deny', /\b(?:remove-item|ri|rm|rmdir|rd|del|erase)\b[^;&|\n]*\s['"]?(?:[a-z]:\\?(?:windows|program files(?: \(x86\))?|users)?|\$env:(?:userprofile|systemroot|windir)|\$home|~)\\?\*?['"]?(?=\s|$|[;&|])/i,
    '删除磁盘根目录、系统目录或用户主目录'],
  ['deny', /\b(?:format\s+[a-z]:(?!\w)|format-volume\b|clear-disk\b|initialize-disk\b|diskpart\b|mkfs\b)|\bdd\b[^\n]*\bof=\/dev\//i,
    '格式化或覆写磁盘'],
  ['force_ask', /\bgit\s+push\b[^;&|\n]*\s(?:--force\S*|-f)(?=\s|$)/i, 'git 强制推送会覆盖远端历史'],
  ['force_ask', /\bgit\s+reset\b[^;&|\n]*\s--hard\b/i, 'git reset --hard 会丢弃未提交的改动'],
  ['force_ask', /\bgit\s+clean\b[^;&|\n]*\s-[a-z]*f/i, 'git clean 会删除未跟踪文件'],
  ['force_ask', /\bgit\s+(?:checkout|restore)\b[^;&|\n]*\s\.(?=\s|$|[;&|])/i, '会丢弃整个工作区的改动'],
  ['force_ask', /\bgit\s+branch\b[^;&|\n]*\s-D\b/, '强制删除分支'],
  ['force_ask', /\bgit\s+stash\s+(?:drop|clear)\b/i, '删除 stash 内容'],
  ['force_ask', /\b(?:drop\s+(?:table|database|schema)|truncate\s+table)\b/i, '删除数据库对象'],
  ['force_ask', /\b(?:npm|pnpm|yarn)\s+publish\b|\bcargo\s+publish\b|\btwine\s+upload\b/i, '发布到公共仓库'],
  ['force_ask', /\b(?:set-executionpolicy|bcdedit|restart-computer|stop-computer)\b|\breg\s+delete\b|\bshutdown(?:\.exe)?\s/i,
    '修改系统级设置或关机'],
  ['ask', /\brm\s+(?:-\S+\s+)*-(?:[a-z]?r|r[a-z]{0,2})(?=\s)/i, '递归删除'],
  ['ask', /\b(?:remove-item|ri|rm|rmdir|rd|del|erase)\b[^;&|\n]*\s(?:-r\w*|\/s)\b/i, '递归删除'],
  ['ask', /\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[^\n]*\|\s*(?:sh|bash|zsh|iex|invoke-expression|python\d?|node)\b/i,
    '下载并直接执行远程脚本'],
];

export function classify(command) {
  if (typeof command !== 'string' || !command) return null;
  for (const [level, re, reason] of RULES) if (re.test(command)) return { level, reason };
  return null;
}

export function gate(input) {
  const args = input?.toolCall?.args;
  const hit = classify(args?.CommandLine);
  if (!hit) return { decision: args?.BypassSandbox ? 'ask' : 'allow' };
  const tail = hit.level === 'deny' ? '。如确需执行，请用户在系统终端手动运行。' : '。请确认后再执行。';
  return { decision: hit.level, reason: `[agent-guard] ${hit.reason}${tail}` };
}

function git(args, cwd, env) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: env ? { ...process.env, ...env } : process.env,
  }).trim();
}

export function repoRoot(dir) {
  try { return git(['rev-parse', '--show-toplevel'], dir); } catch { return null; }
}

// Tree of the whole working copy (tracked + untracked, minus ignored) without touching the real index.
function snapshotTree(root) {
  const gitDir = git(['rev-parse', '--absolute-git-dir'], root);
  const tmpIndex = path.join(gitDir, 'agent-guard.index');
  try { fs.copyFileSync(path.join(gitDir, 'index'), tmpIndex); } catch { fs.rmSync(tmpIndex, { force: true }); }
  const env = { GIT_INDEX_FILE: tmpIndex };
  git(['add', '-A', '--', '.'], root, env);
  return git(['write-tree'], root, env);
}

export function listCheckpoints(root) {
  const out = git(['for-each-ref', '--sort=-refname',
    '--format=%(refname:lstrip=2)%09%(objectname)%09%(tree)%09%(contents:subject)', REF_PREFIX], root);
  if (!out) return [];
  return out.split('\n').map((line) => {
    const [id, commit, tree, ...rest] = line.split('\t');
    return { id, commit, tree, subject: rest.join('\t') };
  });
}

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;
}

export function createCheckpoint(root, label) {
  const tree = snapshotTree(root);
  const [latest] = listCheckpoints(root);
  if (latest && latest.tree === tree) return { ...latest, reused: true };
  let head = null;
  try { head = git(['rev-parse', '--verify', '-q', 'HEAD'], root); } catch {}
  const subject = `agent-guard: ${String(label || '').replace(/\s+/g, ' ').trim().slice(0, 80)}`;
  const commit = git(['commit-tree', tree, ...(head ? ['-p', head] : []), '-m', subject], root, IDENTITY);
  const id = stamp();
  git(['update-ref', REF_PREFIX + id, commit], root);
  for (const old of listCheckpoints(root).slice(KEEP)) git(['update-ref', '-d', REF_PREFIX + old.id], root);
  return { id, commit, tree, subject };
}

function resolveCheckpoint(root, ref) {
  const all = listCheckpoints(root);
  if (!all.length) throw new Error('还没有任何 agent-guard 快照');
  if (!ref || ref === 'latest') return all[0];
  if (/^\d{1,3}$/.test(ref) && all[Number(ref) - 1]) return all[Number(ref) - 1];
  const hits = all.filter((cp) => cp.id.startsWith(ref) || cp.commit.startsWith(ref));
  if (hits.length !== 1) throw new Error(hits.length ? `快照 "${ref}" 不唯一` : `找不到快照 "${ref}"`);
  return hits[0];
}

export function diffCheckpoint(root, ref) {
  const checkpoint = resolveCheckpoint(root, ref);
  const stat = git(['diff', '--stat', '--find-renames', checkpoint.tree, snapshotTree(root)], root);
  return { checkpoint, stat };
}

// Makes the working copy match the checkpoint. A fresh checkpoint taken first makes the restore itself undoable.
export function restoreCheckpoint(root, ref) {
  const checkpoint = resolveCheckpoint(root, ref);
  const backup = createCheckpoint(root, `restore 前自动备份（目标 ${checkpoint.id}）`);
  const added = git(['diff', '--name-only', '--no-renames', '--diff-filter=A', '-z', checkpoint.tree, backup.tree], root)
    .split('\0').filter(Boolean);
  const base = path.resolve(root) + path.sep;
  for (const rel of added) {
    const abs = path.resolve(root, rel);
    if (abs.startsWith(base)) fs.rmSync(abs, { force: true });
  }
  git(['restore', `--source=${checkpoint.commit}`, '--worktree', '--', '.'], root);
  return { checkpoint, backup, removed: added.length };
}

function stateFile() {
  const dir = process.env.PLUGIN_DATA || path.join(os.tmpdir(), 'agent-guard');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'turns.json');
}

// PreInvocation fires before every model call; only the first call of a turn takes a checkpoint.
function hookCheckpoint(input) {
  const conv = input.conversationId;
  const dir = input.cwd || input.workspacePaths?.[0];
  if (!conv || !dir) return;
  const key = crypto.createHash('sha1').update(`${input.initialNumSteps ?? ''}\n${input.lastUserInput ?? ''}`).digest('hex');
  const file = stateFile();
  let turns = {};
  try { turns = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (turns[conv] === key) return;
  delete turns[conv];
  turns[conv] = key;
  const convs = Object.keys(turns);
  for (const old of convs.slice(0, Math.max(0, convs.length - 100))) delete turns[old];
  fs.writeFileSync(file, JSON.stringify(turns));
  const root = repoRoot(dir);
  if (root) createCheckpoint(root, input.lastUserInput || 'turn start');
}

function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

const USAGE = '用法: node guard.mjs list | diff [快照] | restore <快照> | snapshot [说明]  [--dir <仓库目录>]\n快照可写序号(1=最新)、快照 ID 前缀或 latest';

function cli(argv) {
  const [cmd = 'list', ...rest] = argv;
  const di = rest.indexOf('--dir');
  const dir = di >= 0 ? rest[di + 1] : process.cwd();
  const ref = rest.find((a, i) => !a.startsWith('--') && rest[i - 1] !== '--dir');
  if (!['list', 'diff', 'restore', 'snapshot'].includes(cmd)) throw new Error(USAGE);
  const root = repoRoot(dir);
  if (!root) throw new Error(`${dir} 不是 git 仓库，agent-guard 只能为 git 仓库做快照`);

  if (cmd === 'list') {
    const all = listCheckpoints(root);
    if (!all.length) return console.log('还没有快照。');
    all.forEach((cp, i) => console.log(`${String(i + 1).padStart(2)}. ${cp.id}  ${cp.commit.slice(0, 8)}  ${cp.subject.replace(/^agent-guard: /, '')}`));
  } else if (cmd === 'diff') {
    const { checkpoint, stat } = diffCheckpoint(root, ref);
    console.log(`对比快照 ${checkpoint.id}（${checkpoint.subject.replace(/^agent-guard: /, '')}）与当前工作区：`);
    console.log(stat || '无改动。');
  } else if (cmd === 'restore') {
    if (!ref) throw new Error('restore 需要指定快照，例如: restore 1');
    const { checkpoint, backup, removed } = restoreCheckpoint(root, ref);
    console.log(`已恢复到快照 ${checkpoint.id}，删除了 ${removed} 个之后新增的文件。`);
    console.log(`恢复前的状态已备份为快照 ${backup.id}，可用 restore ${backup.id} 撤销本次恢复。`);
  } else {
    const cp = createCheckpoint(root, ref || '手动快照');
    console.log(cp.reused ? `工作区与最新快照 ${cp.id} 相同，未新建。` : `已创建快照 ${cp.id}`);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const mode = process.argv[2];
  if (mode === 'pre-tool' || mode === 'checkpoint') {
    let out = mode === 'pre-tool' ? { decision: 'ask' } : {};
    try {
      const input = readStdin();
      if (mode === 'pre-tool') out = gate(input);
      else hookCheckpoint(input);
    } catch {}
    process.stdout.write(JSON.stringify(out));
  } else {
    try { cli(process.argv.slice(2)); } catch (e) { console.error(`agent-guard: ${e.message}`); process.exit(1); }
  }
}
