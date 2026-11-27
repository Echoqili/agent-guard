<div align="center">
  <img src="assets/logo.svg" width="84" alt="Agent Guard logo" />
  <h1>Agent Guard</h1>
  <p><b>面向 Google Antigravity 的零依赖安全护栏与每轮自动 Git 快照插件</b></p>
  <p><a href="README.md">English</a> · 简体中文</p>
</div>

---

**Agent Guard** 为 **Google Antigravity**（Desktop 2.0、IDE 与 `agy` CLI）提供零侵入的操作保护与无感代码后悔药——**零外部 `npm` 依赖，不修改 `app.asar`**。

## 核心功能

- **危险命令分级门禁 (`PreToolUse`)**
  - **硬拦截 (`deny`)**：禁止强杀 `Antigravity` 宿主进程、递归删除根目录/主目录/系统盘（`/`、`~`、`C:\`、`C:\Windows`、`$env:USERPROFILE`）、格式化或覆写磁盘（`format`、`mkfs`、`diskpart`、`dd of=/dev/`）。
  - **强制确认 (`force_ask`)**：`git push --force`、`git reset --hard`、`git clean -f`、`git checkout .`、`git branch -D`、`DROP TABLE`、`npm/cargo/twine publish`、修改系统策略或关机。
  - **常规确认 (`ask`)**：递归删除普通目录（`rm -rf`、`Remove-Item -Recurse`）与远程脚本管道执行（`curl | sh`、`irm | iex`）。
  - **沙箱感知**：自动放行沙箱内安全命令，同时严格保留沙箱外（`BypassSandbox`）原生审批策略。
- **每轮无感 Git 快照 (`PreInvocation`)**
  - 每轮对话首次调用前，自动将工作区全量状态（含未跟踪文件，自动排除 `.gitignore`）存入 `refs/agent-guard/<时间戳>`。
  - 绝不污染当前分支、暂存区（Index）与 `git stash`；无改动自动去重，默认保留最近 50 个快照。
- **可撤销的无损回滚 (`agent-guard` Skill + CLI)**
  - 执行 `restore` 前会自动备份当前状态，回滚本身也可一键反悔。

## 一键安装

**环境要求：** Node.js >= 20、Git。

**Windows (PowerShell)：**
```powershell
irm https://raw.githubusercontent.com/Echoqili/agent-guard/main/install.ps1 | iex
```

**macOS / Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/Echoqili/agent-guard/main/install.sh | sh
```

**npm / npx**（无需 Git，安装到 `~/.gemini/config/plugins` 并自动跑自测）：
```bash
npx -y @echoqili/agent-guard
agy plugin enable agent-guard
```

> **macOS 注意**：若从 Dock/Finder 启动客户端，而 Node.js 由 Homebrew / NVM 安装，GUI 进程的 PATH 里可能没有 `node`，钩子会静默失效。请从终端启动 Antigravity，或执行 `launchctl setenv PATH "/opt/homebrew/bin:/usr/local/bin:$PATH"` 后重启客户端。

## 使用方法

在 Antigravity 对话中直接说：
- *“这一轮你改了哪些文件？”*
- *“把刚才这一轮的改动全部回滚”*
- *“列出 agent-guard 的所有快照”*

或在任意 Git 仓库终端直接调用：
```bash
node ~/.gemini/config/plugins/agent-guard/scripts/guard.mjs list
node ~/.gemini/config/plugins/agent-guard/scripts/guard.mjs diff 1
node ~/.gemini/config/plugins/agent-guard/scripts/guard.mjs restore 1
```

## 开源协议

[MIT](LICENSE)
