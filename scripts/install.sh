#!/usr/bin/env bash
# devview の CLI とスキル(devview-design・devview-review)を、origin main の最新版でインストールする。何度実行してもよく、2回目以降は最新版への更新になる。
# CLI とスキルはこのリポジトリへのリンクなので、リポジトリを最新にしてビルドすれば、両方とも最新版になる。
# 既にある別のファイル・別の場所へのリンクは上書きせず、知らせて止まる(利用者が自分で置いたものを壊さない)。
set -euo pipefail

# 既定の置き場所。スキルと README も、DEVVIEW_HOME がないときはここを見る
default_home="$HOME/shinaps/specview-project/specview"
home="${DEVVIEW_HOME:-$default_home}"
bin_dir="${DEVVIEW_BIN_DIR:-$HOME/.local/bin}"
skills_dir="${DEVVIEW_SKILLS_DIR:-$HOME/.claude/skills}"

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
link "$home/packages/cli/bin/devview.js" "$bin_dir/devview"
link "$home/.claude/skills/devview-design" "$skills_dir/devview-design"
link "$home/.claude/skills/devview-review" "$skills_dir/devview-review"

# 改名前の名前(specview・design-spec)のリンクは、このリポジトリを指すものだけ外す(利用者が置いた別物は触らない)
for old in "$bin_dir/specview" "$skills_dir/design-spec"; do
  if [ -L "$old" ] && case "$(readlink "$old")" in "$home"/*) true ;; *) false ;; esac; then rm "$old" && echo "古いリンク $old を外しました"; fi
done

# 別のディレクトリから呼べるか確かめる
(cd /tmp && node "$bin_dir/devview" check "$home/examples" >/dev/null)
case ":$PATH:" in *":$bin_dir:"*) ;; *) echo "注意: $bin_dir が PATH にありません。シェルの設定で PATH に足してください(スキルは PATH になくても DEVVIEW_HOME から呼べます)。" >&2 ;; esac
[ "$home" = "$default_home" ] || echo "注意: 既定と別の場所なので、シェルの設定で DEVVIEW_HOME=$home を入れてください。" >&2
echo "devview $(git -C "$home" rev-parse --short HEAD) をインストールしました(CLI: $bin_dir/devview、スキル: $skills_dir/devview-design・devview-review)"
