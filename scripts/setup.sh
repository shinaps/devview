#!/usr/bin/env bash
# 一般利用向け。既存の開発用 checkout や別のツールのリンクは変更しない。
set -euo pipefail
command -v bun >/dev/null || { echo "先に Bun をインストールしてください https://bun.com" >&2; exit 1; }

root="$HOME/.local/share/devview"
bin="${DEVVIEW_BIN_DIR:-$HOME/.local/bin}"
mkdir -p "$root" "$bin"
stage=$(mktemp -d "$root/install.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
if [ "$#" -eq 0 ]; then
  curl -fsSL https://github.com/shinaps/devview/releases/latest/download/devview.tar.gz -o "$stage/archive"
  archive="$stage/archive"
else
  archive="$1"
fi
mkdir "$stage/app"
tar -xzf "$archive" -C "$stage/app"
version=$("$stage/app/devview" --version)
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "配布ファイルの版を確認できません" >&2; exit 1; }

# すべての配置先を照合してから更新する。実体を置き換える間も既存のリンクを有効に保つ。
links=("$bin/devview")
targets=("devview")
dirs=("$HOME/.claude/skills" "$HOME/.agents/skills")
if [ -n "${DEVVIEW_SKILLS_DIR:-}" ]; then dirs=("$DEVVIEW_SKILLS_DIR"); fi
for dir in "${dirs[@]}"; do
  for skill in devview devview-review devview-pr; do
    links+=("$dir/$skill")
    targets+=(".claude/skills/$skill")
  done
done
for i in "${!links[@]}"; do
  path=${links[i]}
  target=${targets[i]}
  test -e "$stage/app/$target"
  if [ -L "$path" ] && [ "$(readlink "$path")" = "$root/current/$target" ]; then continue; fi
  if [ -e "$path" ] || [ -L "$path" ]; then
    echo "既存の $path は変更しません。開発版を利用中ならそのまま利用できます。" >&2
    exit 1
  fi
done
if [ -e "$root/current" ] && [ ! -L "$root/current" ]; then echo "$root/current が既にあります" >&2; exit 1; fi
for skill in devview devview-review devview-pr; do
  test -f "$stage/app/.claude/skills/$skill/SKILL.md"
  test -f "$stage/app/.claude/skills/$skill/catalog.md"
done
# リリース済みの版は不変。同じ版の再実行では不足しているリンクだけを補う。
if [ ! -e "$root/$version" ]; then mv "$stage/app" "$root/$version"; fi
ln -s "$version" "$stage/current"
bun -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$stage/current" "$root/current"
for i in "${!links[@]}"; do
  path=${links[i]}
  mkdir -p "$(dirname "$path")"
  if [ ! -L "$path" ]; then ln -s "$root/current/${targets[i]}" "$path"; fi
done
echo "devview $version をインストールしました。新しいセッションで「devview でこのプロジェクトの構成を図にして」と依頼してください。"
case ":$PATH:" in *":$bin:"*) ;; *) echo "CLI を使う場合は $bin を PATH に加えてください。";; esac
