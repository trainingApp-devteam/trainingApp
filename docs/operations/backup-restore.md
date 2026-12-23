# バックアップ・復元手順

本番（GitHub Pages + Render + Neon）は **0章**、単一VPS + Docker Compose の構成は 1章以降。

## 0. 本番（Neon）のバックアップ

Neon の無料プランは履歴が6時間分で、バックアップが無い。そのため、GitHub Actions（[.github/workflows/backup.yml](../../.github/workflows/backup.yml)）で毎日バックアップを取る。

| 項目 | 内容 |
| --- | --- |
| 頻度 / 保持 | 毎日 03:00（日本時間）/ 30日（GitHub Actions の Artifact） |
| 方式 | `pg_dump`（`public`スキーマ、PostgreSQL 18のクライアント）→ **一時のPostgreSQLへ復元して検証** → gzip → age暗号化 |
| 保存先 | Actions の Artifact `neon-backup-<実行ID>`。このリポジトリは公開で、Artifactは誰でもダウンロードできるため、**暗号化したものだけ**を保存する |
| 暗号化 | age公開鍵（Variables `BACKUP_AGE_RECIPIENT`）。**秘密鍵は管理者のPCにだけ置き、リポジトリ・チャットに出さない。紛失するとバックアップを開けない（別の場所にも控える）** |
| 失敗時 | ワークフローが失敗し、GitHubからメールで通知される。復元検証に失敗したバックアップは保存しない |
| 手動実行 | Actions の「Backup database (Neon)」> Run workflow |

### 0.1 設定（管理者が1回だけ行う）

1. 暗号化の鍵を作る（管理者のPC）。`age`（v1.4.0以降。Windowsは`winget install FiloSottile.age`）を入れ、`age-keygen -o trainingapp-backup-key.txt` を実行する。公開鍵は`age-keygen -y trainingapp-backup-key.txt`で表示できる（現行の`age`は`age1pq1...`の長い形式で、約2,000文字）。ファイルのアクセス権は自分だけにする。**`trainingapp-backup-key.txt`（秘密鍵）は、パスワード管理ツールなど安全な場所にも保管する。**
2. リポジトリの Settings > Secrets and variables > Actions で登録する。
   - Variables: `BACKUP_AGE_RECIPIENT` = 公開鍵（`age1...`）
   - Secrets: `BACKUP_DATABASE_URL` = Neonの接続文字列（libpq形式、**直接接続**＝ホスト名に`-pooler`を含まない方）。Neonの Connect で「Connection pooling」をオフにして表示される `postgresql://<user>:<password>@<host>/<db>?sslmode=require` をそのまま入れる。JDBC URL（`jdbc:postgresql://...`）ではない。
3. Actions から手動で1回実行し、成功することを確認する。

### 0.2 復元（Neon）

1. **現状のDBを退避する。** 復元先を新しいNeonのBranchまたはProjectにすると、元のDBを残したまま確認できる（Neonの Console > Branches）。
2. 復元するバックアップをダウンロードする: Actions の実行 > Artifacts > `neon-backup-<実行ID>`（zipの中に `trainingapp-<日時>.sql.gz.age`）。
3. 復号する（秘密鍵を持つPCで。ageはv1.4.0以降）: `age -d -i trainingapp-backup-key.txt -o dump.sql.gz trainingapp-<日時>.sql.gz.age`
4. 復元先の接続文字列（libpq形式）を `DEST` に入れ、実行する: `gunzip -c dump.sql.gz | psql "$DEST" -v ON_ERROR_STOP=1`
5. Render の `DB_URL`・`DB_USERNAME`・`DB_PASSWORD` を復元先のものに変えて再デプロイし、ログインと直近の記録・メニュー・身体測定が表示されることを確認する。
6. 実施内容と所要時間を記録する（目標: RPO 24時間以内、RTO 2時間以内）。

### 0.3 注意

- バックアップには、パスワードのハッシュ、ログイン状態（`spring_session`）、身体測定などの個人情報が含まれる。復号した `dump.sql.gz` は、確認が済んだら削除する。
- 全員を強制ログアウトしたいときは、復元後に `DELETE FROM spring_session;` を実行する。
- スケジュール実行は、リポジトリに60日間動きがないとGitHubが自動で停止する。Actionsの画面に停止の案内が出たら、再開する。
- ダンプは接続時にNeonのDBを起動する（1日1回。無料枠のCU時間への影響は小さい）。

---

## 以降: 単一VPS + Docker Compose 構成

対象: 本番/検証サーバーのPostgreSQL（`docker-compose.prod.yml`の`db`）。スクリプトは [infra/backup/](../../infra/backup/)。実サーバーでの実行確認は未実施のため、初回運用前に下記「復元テスト」を必ず行う。

## 1. 方針

| 項目 | 内容 |
| --- | --- |
| 頻度 / 保持 | 日次 / 直近30日（利用実績を見て公開前に再確認） |
| 方式 | `pg_dump --clean --if-exists --no-owner`（論理バックアップ）→ gzip → age暗号化 |
| 保存先 | サーバー内`/var/backups/trainingapp`（短期）と別環境のオブジェクトストレージ（例: Cloudflare R2）。本番DBと異なる保存先に置く |
| 暗号化鍵 | age公開鍵でサーバー側が暗号化。秘密鍵はオフライン保管（[Secrets管理](secrets.md)） |
| 目標 | RPO: 24時間以内、RTO: 2時間以内（目標値。復元テスト結果で見直す） |

## 2. 事前準備（サーバー）

1. `age`、`rclone`を導入する。`age-keygen -o key.txt`で鍵を作り、**公開鍵だけ**をサーバーへ設定、秘密鍵は運用担当が別保管する。
2. `rclone config`で保存先リモート（例: `r2`）を設定し、`chmod 600 ~/.config/rclone/rclone.conf`。
3. `/opt/trainingapp`で動作確認:

```bash
AGE_RECIPIENT=age1xxxxxxxx RCLONE_REMOTE=r2:trainingapp-backup infra/backup/backup.sh
```

4. systemd timerまたはcronで日次実行する（例: 毎日03:30）。失敗時に気づけるよう、終了コードを監視する（[監視設定](monitoring.md)）。

## 3. 復元手順

1. 事故の原因調査より先に、現状のDBのバックアップを取得する（上書きしても戻せるように）。
2. バックアップを取得する: `rclone copy r2:trainingapp-backup/trainingapp-<日時>.sql.gz.age .`
3. アプリを止める: `docker compose --env-file .env.prod -f docker-compose.prod.yml stop backend caddy`
4. 復元する:

```bash
AGE_IDENTITY=/secure/key.txt infra/backup/restore.sh trainingapp-<日時>.sql.gz.age
```

5. 起動して確認する: `docker compose ... up -d`、ログイン、直近の記録・メニュー・身体測定が表示されること。
6. 実施内容と所要時間を記録する。

## 4. 復元テスト（四半期ごと・初回運用前）

別ディレクトリで検証用composeを起動し、最新バックアップを復元して下記を確認する。結果（日付、バックアップ名、所要時間、確認者）をRunbookの記録欄に残す。

- `flyway_schema_history`の最新バージョンが本番と一致する。
- `users`、`training_sessions`、`set_records`、`exercise_calorie_estimates`の件数が妥当。
- Adminでログインでき、履歴詳細にセットと推定kcalが表示される。

## 5. 注意

- DBを直接手修正しない。必ずバックアップ取得 → 原因調査 → 復旧の順に進める。
- バックアップには個人の身体測定値が含まれる。暗号化なしで持ち出さない。
- `docker compose down -v`はDBボリュームを削除する。本番では実行しない。
