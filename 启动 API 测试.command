#!/bin/zsh
set -eu
cd -- "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ -x .venv/bin/python ]]; then
  exec .venv/bin/python -m apitest web
elif command -v uv >/dev/null; then
  exec uv run --locked apitest web
else
  echo "请先安装 uv，或在项目目录创建 .venv 并安装项目依赖。"
  exit 1
fi
