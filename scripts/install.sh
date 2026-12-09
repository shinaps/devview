#!/usr/bin/env bash
# specview の CLI とスキル design-spec を、origin main の最新版でインストールする。何度実行してもよく、2回目以降は最新版への更新になる。
# CLI とスキルはこのリポジトリへのリンクなので、リポジトリを最新にしてビルドすれば、両方とも最新版になる。
# 既にある別のファイル・別の場所へのリンクは上書きせず、知らせて止まる(利用者が自分で置いたものを壊さない)。
set -euo pipefail

# 既定の置き場所。スキルと README も、SPECVIEW_HOME がないときはここを見る
default_home="$HOME/shinaps/specview-project/specview"
home="${SPECVIEW_HOME:-$default_home}"
bin_dir="${SPECVIEW_BIN_DIR:-$HOME/.local/bin}"
skills_dir="${SPECVIEW_SKILLS_DIR:-$HOME/.claude/skills}"

if [ -d "$home/.git" ]; then
  # 手元の未コミットの変更やコミットは消さない。早送りできなければ止まる
  git -C "$home" pull --ff-only origin main
else
  mkdir -p "$(dirname "$home")"
  gh repo clone shinaps/specview "$home" || git clone git@github.com:shinaps/specview.git "$home"
fi

pnpm --dir "$home" install --frozen-lockfile
pnpm --dir "$home" build

# リンクを置く。同じ場所を指すリンクが既にあれば何もしない
link() {
  local target="$1" dest="$2"
  mkdir -p "$(dirname "$dest")"
  if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$target" ]; then return; fi
  if [ -e "$dest" ] || [ -L "$dest" ]; then
    echo "既に $dest があります(→ $(readlink "$dest" 2>/dev/null || echo 'リンクではないファイル'))。上書きしないので、確かめてから消して実行し直してください。" >&2
    exit 1
  fi
  ln -s "$target" "$dest"
}
link "$home/packages/cli/bin/specview.js" "$bin_dir/specview"
link "$home/.claude/skills/design-spec" "$skills_dir/design-spec"

# 別のディレクトリから呼べるか確かめる
(cd /tmp && node "$bin_dir/specview" check "$home/examples" >/dev/null)
case ":$PATH:" in *":$bin_dir:"*) ;; *) echo "注意: $bin_dir が PATH にありません。シェルの設定で PATH に足してください(スキルは PATH になくても SPECVIEW_HOME から呼べます)。" >&2 ;; esac
[ "$home" = "$default_home" ] || echo "注意: 既定と別の場所なので、シェルの設定で SPECVIEW_HOME=$home を入れてください。" >&2
echo "specview $(git -C "$home" rev-parse --short HEAD) をインストールしました(CLI: $bin_dir/specview、スキル: $skills_dir/design-spec)"
