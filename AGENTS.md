# AGENTS.md

このリポジトリを編集するAIコーディングツール（Claude Code、Codex、Cursor、GitHub Copilot など）と開発者が守るルール。
ここに書いたルールは全開発者共通。個人の好みはここに書かず、各自のツールの個人設定に置く。

## プロジェクト概要

筋トレの記録と体重・体脂肪率の推移を確認するWebアプリ（TrainingApp）。

| ディレクトリ | 内容 |
| --- | --- |
| `frontend/` | Vite + React 18 + TypeScript + Tailwind。単体テストは Vitest + Testing Library、E2Eは Playwright（`frontend/e2e/`） |
| `backend/` | Spring Boot 3.5（Java 25、Gradle 9）+ Spring JDBC + Flyway。開発プロファイルはH2インメモリ（PostgreSQL互換モード）、本番・Docker構成はPostgreSQL（公開はNeon、Docker構成は17）。Backendのテストは組み込みの実PostgreSQLで実行する |
| `docs/` | 設計書（`overview-design.md`、`detailed-design/`）、API契約（`openapi.yaml`）、WBS（`wbs/project-wbs.md`）、運用手順（`operations/`） |
| `docker/`、`docker-compose*.yml`、`infra/` | コンテナ・配信（Caddy）・バックアップ |

画面の文言、コードコメント、設計書、コミットメッセージは日本語で書く。

## コミットメッセージ（必須）

1行目は必ず次の形式にする。

```
yyyy-mm-dd 修正内容の概要
```

- `yyyy-mm-dd` はコミットした日付。日付の後ろは半角スペース1つ（`-` などの区切り記号は入れない）。
- 概要は日本語で、何を変えたかが分かるように書く。
- 詳細は1行空けて本文に箇条書きで書いてよい。

例:

```
2026-10-17 記録画面でYouTubeプレイリストを再生する音楽プレーヤーを追加

- 前の曲・一時停止・次の曲・シャッフル
- 再生できない動画を自動で飛ばす
```

古い履歴には `2026-10-15 - 概要` の形式もあるが、今後は上の形式だけを使う。

## ブランチとプッシュ

- 利用者は1人で、本番も本人しか使わないため、修正は確認を待たずに `main` へ即マージする方針とする。変更が終わりテストが通ったら、コミット・プッシュ・プルリクエストの作成まで依頼を待たずに進める。
- `main` へ直接コミット・プッシュしない。作業ブランチでコミット・プッシュし、`main` 宛てのプルリクエスト（ドラフト以外）で取り込む。CIがすべて成功すると自動でマージされ、そのまま本番（Render・GitHub Pages）にデプロイされる。設定は `docs/operations/auto-merge.md`。
- 利用者が「確認してからマージしたい」と言ったときだけ、PRをドラフトで作る。
- Dependabot の依存関係の更新PRは自動マージしない（利用者が確認して手動でマージする）。コミットメッセージの形式と版を上げる決まりは適用しない。

## 同時に複数のAI・セッションで直すとき（必須）

Claude Code、Claude Duet など複数のセッションが、同時にこのリポジトリを直すことがある。変更が漏れないように、次を守る。

- **始める前**: `git fetch origin` して、最新の `origin/main` から新しいブランチを作る。開いているPRを確認し、同じファイル・画面を直しているPRがあれば、利用者に伝える。
- **プッシュする前**: そのブランチのPRがマージ済み・クローズ済みでないかを確認する。マージ済みなら、そのブランチには追加せず（`main` に入らない）、最新の `origin/main` から新しいブランチを作って変更を移す。
- **PRを作る前と、衝突したとき**: 最新の `origin/main` を取り込んでから版を上げる。衝突は両方の変更を残す。どちらかを捨てる必要があれば、利用者に確認する。
- **「反映した」と伝える前**: PRが `main` にマージされ、デプロイ（画面は `Deploy frontend to GitHub Pages`、APIは Render）が成功したことを確認し、版の番号を添える。まだなら「未反映（PR待ち・確認待ち）」と伝える。

## バージョン番号

- 形式は `MAJOR.MINOR.PATCH`（例: `1.2.0`）。**正は `frontend/package.json` の `version`**。ビルドで埋め込まれ（`vite.config.js` の `__APP_VERSION__`）、画面のヘッダーに `v1.2.0` と出る。マウスを重ねるとコミット（短いハッシュ）も見える。`backend/build.gradle.kts` の version は使わない。
- 区分:
  - **MAJOR**: 今までの使い方や保存データを続けられない変更（DBを作り直す、記録の意味が変わる）。
  - **MINOR**: 利用者に見える新しい機能・画面の大きな作り直し。
  - **PATCH**: 不具合の修正、文言・表示の調整、性能の改善。
- 上げ方: `main` へのプルリクエストを作るとき、そのブランチの変更で1回上げる。`frontend/` で `node scripts/bump-version.mjs [patch|minor|major]` を実行する（`package.json` と `package-lock.json` を合わせて直す）。1つのブランチに区分の違う変更があれば、一番大きい区分で上げる（MINORとPATCHならMINORを上げ、PATCHは0に戻す）。
- MAJOR・MINOR を上げたら、[docs/versions.md](docs/versions.md) に1行足す。PATCH は git のコミットの要約で追えるので、履歴には書かない。

## 変更時に必ず一緒に更新するもの

`docs/detailed-design/README.md` の変更ルールに従う。特に次を守る。

- 仕様・画面・APIを変えたら、関係する設計書（業務機能・画面・API・データ・テスト設計書）と WBS（`docs/wbs/project-wbs.md`）を更新する。更新は修正のたびではなく、`main` へのプルリクエストを作るときに、そのブランチの変更をまとめて1回行う（プルリクエストに含まれていればよい）。WBSには機能単位で作業行（状態・完了日・備考）を追加または更新する。
- 例外として、`docs/openapi.yaml`（下記）と Flyway マイグレーションは実装と同じコミットで変える（テスト・起動が実装との一致を前提にしているため）。
- APIのパスやメソッドを増減したら `docs/openapi.yaml` も更新する。Backendのテスト（`generatedApiDocsMatchTheOpenApiContract`）が実装との差分を検出して失敗する。
- DBを変えるときは Flyway の新しい番号のマイグレーション（`backend/src/main/resources/db/migration/V{n}__説明.sql`）を追加する。既存のマイグレーションは書き換えない（例外: 2026-12-22 のMySQLからPostgreSQLへの移行では、本番データが無かったためV1〜V12をPostgreSQL構文へ書き換えた）。H2（PostgreSQL互換モード）とPostgreSQLの両方で動くSQLにする。データを削除するマイグレーションは、適用前にバックアップが必要な旨を設計書に書く。
- 動作を変えたら、対応するテストを追加・更新する。

## 確認コマンド

コミット前に、変更した範囲のテストを実行して成功を確認する。

```powershell
# Backend（統合テスト含む）
Push-Location backend; .\gradlew.bat test; Pop-Location

# Frontend（型検査・単体テスト・ビルド）
Push-Location frontend; npx tsc --noEmit; npx vitest run; npm run build; Pop-Location

# E2E（実Backend+Frontendを自動起動）。開発サーバーと重ならないよう別ポートで実行できる
Push-Location frontend
$env:E2E_BACKEND_PORT = "18090"; $env:E2E_FRONTEND_PORT = "15190"
npm run e2e
Pop-Location
```

Windows で E2E の起動時に「`gradlew.bat` は内部コマンドまたは外部コマンド…として認識されていません」と出る場合は、環境変数 `NoDefaultCurrentDirectoryInExePath` が設定されている。そのシェルでは外してから実行する（bash: `env -u NoDefaultCurrentDirectoryInExePath npm run e2e`）。

ローカル起動方法は `README.md` を参照。

## 実装上の約束

- 利用者のデータは常に認証済みセッションの本人に限定する。リクエストの userId は信用しない。他人のIDを指定した取得・更新・削除は `404`。
- 状態を変える API は CSRF トークンが必要（フロントの `src/api/client.ts` が処理する）。
- 画面の色は `frontend/src/styles/ui.ts` の共通クラスを使い、濃色背景で文字のコントラスト（WCAG AA）を保つ。E2Eの `contrast.spec.ts` が検査する。
- グラフは `frontend/src/components/LineChart.tsx` を使う。単位の違う値を1つのグラフに重ねない（二軸にしない）。
- 種目は標準種目（Flywayで登録）だけ。利用者が種目を作成する機能は廃止済みなので復活させない。
- 消費カロリーはサーバーが係数から計算する。クライアントから kcal や MET を送らない。
