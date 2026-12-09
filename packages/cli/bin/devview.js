#!/usr/bin/env node
// 開発中は tsx で TypeScript を直接実行する。npm 公開時はビルド済み JS に差し替える。
// 子プロセスを立てずに同じプロセスで読み込む。子にすると、外から kill されたとき(エージェントが
// 裏で動かした serve を止めるときなど)親だけが死に、子の serve がポートを握ったまま残る。
import { register } from "tsx/esm/api"
register()
await import("../src/index.ts")
