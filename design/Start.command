#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")/.."
for tool in git gh node npm; do
  if ! command -v "$tool" >/dev/null; then
    echo "Не установлен $tool. Нужны Git, GitHub CLI, Node.js 22+ и npm."
    exit 1
  fi
done
node -e 'if(parseInt(process.versions.node)<22){console.error("Нужен Node.js 22+");process.exit(1)}'
if [ "$(git branch --show-current)" != "codex/figma-studio" ]; then
  echo 'Запусти Studio из отдельного клона ветки codex/figma-studio.'
  exit 1
fi
if ! gh auth status --hostname github.com >/dev/null 2>&1; then
  gh auth login --hostname github.com --git-protocol https --web
fi
login=$(gh api --hostname github.com user --jq '.login')
id=$(gh api --hostname github.com user --jq '.id')
export GIT_AUTHOR_NAME="$login" GIT_COMMITTER_NAME="$login"
export GIT_AUTHOR_EMAIL="$id+$login@users.noreply.github.com" GIT_COMMITTER_EMAIL="$id+$login@users.noreply.github.com"
if [ ! -x apps/web/node_modules/.bin/next ]; then
  echo 'Первая настройка. Устанавливаю зависимости только для apps/web.'
  (cd apps/web && npm install --prefix . --workspaces=false --no-audit --no-fund --legacy-peer-deps --package-lock=false)
fi
node --test design/studio.test.mjs
if [ "$(uname -s)" = Darwin ] && [ ! -f .git/site-history/studio.json ]; then
  open -R "$PWD/design/plugin/manifest.json"
fi
exec node design/start.mjs
