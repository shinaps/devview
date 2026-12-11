#!/usr/bin/env bash
# devview の CLI とスキル(devview・devview-review)を、origin main の最新版でインストールする。何度実行してもよく、2回目以降は最新版への更新になる。
# CLI とスキルはこのリポジトリへのリンクなので、リポジトリを最新にしてビルドすれば、両方とも最新版になる。
# 別の場所の devview(フォルダを移した・別の clone)を指すリンクは張り替え、前の名前(前身)のリンクは外す。
# それ以外の既にあるファイル・リンクは上書きせず、知らせて止まる(利用者が自分で置いたものを壊さない)。
set -euo pipefail

# 既定の置き場所。スキルと README も、DEVVIEW_HOME がないときはここを見る
default_home="$HOME/shinaps/devview-project/devview"
home="${DEVVIEW_HOME:-$default_home}"
bin_dir="${DEVVIEW_BIN_DIR:-$HOME/.local/bin}"
skills_dir="${DEVVIEW_SKILLS_DIR:-$HOME/.claude/skills}"

if [ -d "$home/.git" ]; then
  # 手元の未コミットの変更やコミットは消さない。早送りできなければ止まる
  git -C "$home" pull --ff-only origin main
else
  mkdir -p "$(dirname "$home")"
  gh repo clone shinaps/devview "$home" || git clone git@github.com:shinaps/devview.git "$home"
fi

pnpm --dir "$home" install --frozen-lockfile
pnpm --dir "$home" build

# リンクを置く。同じ場所を指すリンクが既にあれば何もしない。
# 別の場所の devview(同じファイル名で終わるリンク。フォルダを移した・別の clone)を指すリンクは張り替える。それ以外の既存のものは利用者のものなので止まる
ours() { [ -L "$1" ] && case "$(readlink "$1")" in */"$2") true ;; *) false ;; esac; }
link() {
  local rel="$1" dest="$2" target="$home/$1"
  mkdir -p "$(dirname "$dest")"
  if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$target" ]; then return; fi
  if ours "$dest" "$rel"; then
    rm "$dest"
  elif [ -e "$dest" ] || [ -L "$dest" ]; then
    echo "既に $dest があります(→ $(readlink "$dest" 2>/dev/null || echo 'リンクではないファイル'))。上書きしないので、確かめてから消して実行し直してください。" >&2
    exit 1
  fi
  ln -s "$target" "$dest"
}
link packages/cli/bin/devview.js "$bin_dir/devview"
link .claude/skills/devview "$skills_dir/devview"
link .claude/skills/devview-review "$skills_dir/devview-review"

# 前の名前(specview・design-spec・devview-design・devview-doctor)のリンクは、devview の前身を指すものだけ外す(利用者が置いた別物は触らない)
for old in "$bin_dir/specview:packages/cli/bin/specview.js" "$skills_dir/design-spec:.claude/skills/design-spec" "$skills_dir/devview-design:.claude/skills/devview-design" "$skills_dir/devview-doctor:.claude/skills/devview-doctor"; do
  if ours "${old%%:*}" "${old#*:}"; then rm "${old%%:*}" && echo "古いリンク ${old%%:*} を外しました"; fi
done

# 別のディレクトリから呼べるか確かめる
(cd /tmp && node "$bin_dir/devview" check "$home/examples" >/dev/null)
case ":$PATH:" in *":$bin_dir:"*) ;; *) echo "注意: $bin_dir が PATH にありません。シェルの設定で PATH に足してください(スキルは PATH になくても DEVVIEW_HOME から呼べます)。" >&2 ;; esac
[ "$home" = "$default_home" ] || echo "注意: 既定と別の場所なので、シェルの設定で DEVVIEW_HOME=$home を入れてください。" >&2
# クラウドの公式アイコンはここでは取得しない。各社の規約(Azure は配布ページで同意を求める)を利用者が見てから、自分で取得する
echo "クラウドの公式アイコンを図に出すなら、devview icons を実行してください(各社の規約を表示してから取得します。Azure は規約に同意するときだけ --accept azure)。"
echo "devview $(node "$bin_dir/devview" --version)($(git -C "$home" rev-parse --short HEAD))をインストールしました(CLI: $bin_dir/devview、スキル: $skills_dir/devview)"
