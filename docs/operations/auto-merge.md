# 自動マージの設定

`main` 宛てのプルリクエスト（ドラフト以外）は、CIがすべて成功した時点で自動でマージされる。マージされると、Render（API）と GitHub Pages（画面、`frontend/**` の変更時）が自動でデプロイされる。

## 仕組み

1. PRを作る（または、ドラフトを「Ready for review」にする）と、[.github/workflows/auto-merge.yml](../../.github/workflows/auto-merge.yml) が `gh pr merge --auto --merge` を実行し、GitHubの自動マージを有効にする。
2. `main` のブランチ保護で必須にしたCI（下記）がすべて成功すると、GitHubがPRをマージする（マージ方法は「Create a merge commit」）。
3. CIが失敗したPRはマージされない。直して push すると、CIが再実行され、成功すればマージされる。

CIが通ることと、本番で動くことは別である。CIはRender上の起動（無料プランのCPU・メモリ）を検証しない。マージ後は Render の Events/Logs と `/actuator/health` を確認する。

## 自動マージさせないPR

- 最初からドラフトで作る（ドラフトには設定されない）。
- すでに設定されたPRは、PR画面の「Disable auto-merge」を押す。

## Dependabot の更新PR

[.github/dependabot.yml](../../.github/dependabot.yml) により、毎週月曜の朝に依存関係（npm・Gradle・GitHub Actions・Dockerイメージ）の更新PRが作られる。

- 更新PRは**自動マージしない**。`auto-merge.yml` が、作成者が `dependabot[bot]` のPRを除外している。ドラフトではないが、人がマージするまで `main` に入らない。
- マージする前に、CIが成功していることと、変更内容（特に major の更新）を確認する。マージすると本番にデプロイされる。
- 不要な更新は、PRを閉じる（同じ版は再提案されない）。
- 版（`frontend/package.json`）は上げない。コミットメッセージも Dependabot の既定のままでよい。
- 既知の脆弱性に対する修正PR（Dependabot security updates）は、このファイルとは別で、Settings > Code security で有効にする。

## 設定状況

2026-12-23 に、次の設定を済ませた。

- 「Allow auto-merge」: 有効
- ルールセット `main protection`（`main` への直接pushとブランチ削除の禁止、PR必須、必須チェック3つ）: 有効
- Secrets `AUTO_MERGE_TOKEN`: 登録済み（Fine-grained token。期限が切れたら作り直して、同じ名前で上書きする。期限は登録した人が控える）

## 初期設定（リポジトリの管理者が1回だけ行う）

### 1. 自動マージを許可する

Settings > General > Pull Requests > 「Allow auto-merge」にチェックを入れる。

### 2. main のブランチ保護（必須チェック）を設定する

自動マージは、必須のステータスチェックが無いブランチでは使えない（設定しないとPRを作った直後にマージされるか、有効化に失敗する）。

Settings > Rules > Rulesets > New ruleset > New branch ruleset で、次を設定する。

- Enforcement status: Active
- Target branches: Include default branch（`main`）
- 「Require a pull request before merging」: オン（Required approvals は `0`）
- 「Require status checks to pass」: オンにし、次の3つを追加する（CIのジョブ名）。
  - `Build and Test (frontend)`
  - `Build and Test (backend)`
  - `E2E smoke (Playwright)`
- 「Block force pushes」: オン

ジョブ名は [.github/workflows/ci.yml](../../.github/workflows/ci.yml) の `name:` と一致させる。ジョブ名を変えたら、ここも直す。

### 3. 自動マージ用のトークンを登録する

標準の `GITHUB_TOKEN` で自動マージを有効にすると、マージ後の `push` で動くワークフロー（Pages のデプロイ、CI）が動かない。そのため、個人アクセストークン（PAT）を使う。

1. GitHub の Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token。
   - Resource owner: `trainingApp-devteam`
   - Repository access: Only select repositories > `trainingApp`
   - Permissions（Repository）: `Pull requests` = Read and write、`Contents` = Read and write
   - 有効期限を設定する（期限切れ前に作り直す）。
2. リポジトリの Settings > Secrets and variables > Actions > Secrets に `AUTO_MERGE_TOKEN` として登録する。

組織がFine-grained tokenを制限している場合は、組織の管理者に許可してもらう。トークンはチャットやコミットに書かない。

## うまくいかないとき

| 症状 | 原因と対処 |
| --- | --- |
| ワークフローが「AUTO_MERGE_TOKEN が未設定」で失敗する | 手順3を行う |
| `Auto merge is not allowed for this repository` | 手順1を行う |
| `Protected branch rules not configured` | 手順2を行う |
| PRを作ってもマージされず「Waiting for status checks」のまま | 必須チェック名がCIのジョブ名と一致しているか確認する |
| マージ後に Pages がデプロイされない | `AUTO_MERGE_TOKEN` ではなく `GITHUB_TOKEN` でマージされていないか確認する |
