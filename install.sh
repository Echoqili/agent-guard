#!/usr/bin/env sh
set -eu
DEST="${HOME}/.gemini/config/plugins/agent-guard"

# Locate node: PATH first, then the Homebrew/NVM locations a GUI process
# (Antigravity launched from Dock) typically misses.
find_node() {
  if command -v node >/dev/null 2>&1; then
    printf '%s\n' 'node'
    return 0
  fi
  for candidate in \
    /opt/homebrew/bin/node \
    /usr/local/bin/node \
    "${HOME}/.nvm/current/bin/node" \
    "${HOME}/.local/bin/node" \
    /usr/bin/node; do
    [ -x "$candidate" ] && { printf '%s\n' "$candidate"; return 0; }
  done
  if [ -d "${HOME}/.nvm/versions/node" ]; then
    for d in "${HOME}"/.nvm/versions/node/*/bin/node; do
      [ -x "$d" ] && { printf '%s\n' "$d"; return 0; }
    done
  fi
  return 1
}

NODE_BIN=$(find_node) || {
  printf 'Error: Node.js >= 20 not found.\n  macOS: brew install node  or  https://nodejs.org\n  Linux: https://nodejs.org  or install nvm\n' >&2
  exit 1
}
case "$NODE_BIN" in
  */*) PATH="${NODE_BIN%/*}:$PATH"; export PATH ;;
esac

mkdir -p "$(dirname "$DEST")"
if [ -d "$DEST/.git" ]; then
  git -C "$DEST" pull --ff-only
else
  rm -rf "$DEST"
  git clone --depth 1 https://github.com/Echoqili/agent-guard.git "$DEST"
fi
"$NODE_BIN" "$DEST/scripts/guard.test.mjs"
printf 'Installed agent-guard -> %s\n' "$DEST"
