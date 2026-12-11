# devview

- やりとりとUI文言は日本語。
- 文書は見せるたびの使い捨て。保守・版管理はしない。置き場所は文書 `.devview/<id>.md` と、部品の材料(データ)`.devview/<id>.json`(続きのページは `.devview/<id>.<page>.md`。データは文書で使う分だけ、なくてもよい。利用者のグローバルの git ignore で無視する。`check` が未登録なら登録する)。id はイシューIDか、依頼内容を表す短い英小文字のスラッグ。
- 文書を書くときは `.claude/skills/devview` を使い、`pnpm check` を通す。サンプルは `examples/`。
- スキルはほかのリポジトリからも使われる(ユーザーのスキルへのリンクで入れる)。このリポジトリのパスに頼る書き方をしない。CLI とスキルのインストール手順は README の「エージェント向け: インストール手順」。手引きは `devview/` の中で、エージェントが1回の読み取りで切られずに読める大きさに分けてある(核の `devview.md`・型ごとの `types/<型>.md`・部品の書き方の `syntax.md`・データの `data.md` と `data-sections.md`)。データのセクション早見表はスキーマ(`meta({ doc })`)から、表現の名前の早見表は `catalog/parts.md` から `pnpm skill` で作る(手で直さない)。`pnpm skill --check` は、スキルの全 `.md` が1行300字・1ファイル32KB 以内かも確かめる。スキーマや CLI を変えたらひな形(`data.md`)も合わせる。早見表のずれとひな形の check は smoke が確かめる。
- ほかのプロジェクトで見つかった問題もこのリポジトリで直す。push の前は速い確かめの `pnpm verify`(typecheck・lint・build・check examples・smoke の通常の表示のライトと主な幅・テーマ、30 秒が目安)を通し、コミットメッセージに見つけたプロジェクト・イシューを書き、確認なしで `origin main` に push してよい。スキーマは既存の `examples/` が通るまま(後方互換)にする。
- 変更を push したら、言われなくても版を上げて出す: CHANGELOG の「次の版」に書き、`pnpm release patch`(修正)か `pnpm release minor`(機能追加)。release は全部の確かめ `pnpm verify --full`(smoke は publish した HTML を通常の表示とサンドボックスの枠で、serve を編集中の保存で、実際のブラウザで全部触る)を通す。版を揃え、verify --full・コミット・push・タグ・GitHub リリース・このMacでの `scripts/install.sh` と `devview --version` の確かめまでをまとめて行う。
- 文書(`.devview/<id>.md`)の書き方や埋め込める部品を足したら、部品カタログ `catalog/parts.md` にも「書き方」と「描かれ方」を足す。新しい表現なら、頭の「表現の名前」の表に、一意の英語のキー(小文字の kebab-case。英語圏で通じる呼び方で、書き方の種類名と合う所は合わせる)・利用者が口で言える一意の短い名前・書き方・向くことの行を、伝えたいことのまとめの下に足し、同じ名前の見出しの節を書く。変わり種はキーにせず、その部品の節の『書けること』に足し、見本を select で切り替えて見せる。キーは描く部品が違うものだけ。`pnpm catalog` で書き出し、smoke が check を通るか確かめる。行がずれるので `pnpm skill` で手引きの早見表も作り直す。
- パッケージ: `packages/schema`(Zod スキーマ)、`packages/cli`(check/serve/publish)、`packages/viewer`(React + shadcn/ui + Tailwind CSS v4)。
- ビューアの部品は shadcn/ui(Base UI 版、`components.json` は base-nova)。`src/components/ui/` に置き、見た目は variants で直す。共通の組み合わせは `src/components/parts.tsx`。アイコンは lucide-react。
- `src/styles.css` は Tailwind の設定とトークンだけ。部品の CSS は書かない。shadcn のテーマ変数(background, muted, primary など)は既存のトークンを指すだけにして、別のパレットを作らない。
- 見た目: コントラストははっきり。部品の種類は色付きのアイコン、新規・変更はピル。UIを見ればわかるラベルや説明文は付けない。余白は詰めすぎない。
  - AI っぽいデザインはしない。片側だけの色の縁取り(左の太い罫・内側の影の縦帯)で目印にしない。目印は地の色・アイコン・文字の太さ・ピルで付ける(段階の見出しは色の帯、注記は全周の枠と地の色、引用は字下げと文字の色、目次の今の位置は太字と地の色、変わった行は地の色とピル)。
  - 影は使わない。本文の上に重なって出るもの(ツールチップ・ポップオーバー・メニュー・ダイアログ・全画面の表示)も、細い枠線と地の濃さで区切る(ダイアログは下の暗い幕で分かる)。
  - グラデーションの地・光る輪を使わない(ロゴ・接続の印も平らな色)。smoke が片側の縁取りと影を確かめる。
