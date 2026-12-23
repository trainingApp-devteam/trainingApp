# デプロイ手順（GitHub Pages + Render + Neon）

Dockerサーバーを持たずに、無料枠で公開する構成。サーバー構成（[deployment.md](deployment.md)）の代わりに使える。

| 要素 | サービス | 定義 |
| --- | --- | --- |
| 画面 | GitHub Pages（`https://<owner>.github.io/<repo>/`） | [.github/workflows/pages.yml](../../.github/workflows/pages.yml) |
| API | Render（Web Service、Docker、Free） | [render.yaml](../../render.yaml)、`backend/Dockerfile` |
| DB | Neon（PostgreSQL、Free プラン） | 接続情報をRenderの環境変数に設定 |

画面とAPIが別ドメインになるため、APIは `SameSite=None; Secure` のCookieとCORSで動かし、CSRFトークンは `GET /auth/csrf` のレスポンスヘッダー `X-XSRF-TOKEN` で画面に渡す（同一ドメイン構成ではこれまでどおりCookieから読む）。

## 無料枠の制約（2026-10-18 時点の公開情報。採用前に公式で再確認する）

- Render Free: 15分アクセスがないと停止し、次のアクセスで起動に約1分かかる。月750時間まで。メモリは512MB程度。
- Neon Free: 永続の無料プラン（試用ではない）。1プロジェクトあたり 1GB ストレージ・月100 CU時間。5分アクセスがないとDBが自動で停止し、次の接続で数百ミリ秒で復帰する（データは消えず、接続文字列も変わらない）。CU時間・ストレージを使い切ると、そのプロジェクトのDBが止まる／書き込めなくなる。バックアップ用の履歴は6時間分。
- Aiven の無料 MySQL は新規作成が廃止されたため使わない（以前はこの構成で Aiven を使っていた）。
- GitHub Pages: 非公開リポジトリで使うには有料プラン（Pro/Team以上）が必要。
- Safari など一部のブラウザーは、別ドメインのCookieを制限する設定のときにログインを保てないことがある。問題になる場合は独自ドメインで画面とAPIを同じサイト（例: `app.example.com` と `api.example.com`）にそろえる。

## 1. DB（Neon）

1. Neon に登録し、このアプリ専用の Project を新しく作る（他のアプリと同じ Neon アカウントでよいが、Project は分ける。Free プランは Project を100個まで作れる）。リージョンは Render と近いところを選ぶ（Render が Oregon なら AWS US West 2）。
2. Project の Connect から、次の接続情報を控える。
   - 接続先は **直接接続**（ホスト名に `-pooler` を含まない方）を選ぶ。アプリ側で接続プールを持ち、Flyway も使うため、PgBouncer 経由にしない。
   - Host（例: `ep-xxxx-123456.us-west-2.aws.neon.tech`）、Database（既定は `neondb`）、Role、Password
3. JDBC URL: `jdbc:postgresql://<Host>/<Database>?sslmode=require`（ユーザー名とパスワードはURLに入れず、別の環境変数に設定する）

## 2. API（Render）

1. Render に GitHub でログインし、New > Blueprint でこのリポジトリを選ぶ（`render.yaml` が読み込まれる）。
2. 入力を求められる環境変数を設定する。
   - `DB_URL` / `DB_USERNAME` / `DB_PASSWORD`: 手順1の値（`DB_URL` は手順1の JDBC URL）
   - `TRAININGAPP_CORS_ALLOWED_ORIGINS`: `https://<owner>.github.io`（パスは付けない）
   - `TRAININGAPP_ADMIN_USERNAME` / `TRAININGAPP_ADMIN_PASSWORD`: 初期管理者（12文字以上）
   - `JAVA_TOOL_OPTIONS`: `render.yaml` の値（`-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -Xss512k -XX:TieredStopAtLevel=1 -XX:CICompilerCount=1`）。無料プランはCPUが約0.1コアのため、JITコンパイルを軽くしないと起動が進まず、ログが `Exposing 1 endpoint ...` で止まって `Port scan timeout reached` → `Timed Out` になる。
3. デプロイ完了後、`https://<service>.onrender.com/actuator/health` が `{"status":"UP"}` を返すことを確認する。起動時にFlywayがDBへマイグレーションを適用する。DBが停止中でも、接続時に自動で起動するため手動の再開は不要。
4. 管理者でログインできたら、Renderの画面で `TRAININGAPP_ADMIN_USERNAME` / `TRAININGAPP_ADMIN_PASSWORD` を削除する。

ログイン状態は30日続く。セッションはDB（Neon）の`spring_session`に保存する。期間は環境変数`SESSION_TIMEOUT`・`SESSION_COOKIE_MAX_AGE`（例: `7d`）で変えられる。全員を強制的にログアウトさせたいときは、`DELETE FROM spring_session;`を実行する。

起動が止まるときの調べ方: Render の Environment に `LOGGING_LEVEL_ORG_SPRINGFRAMEWORK_BEANS=DEBUG`・`LOGGING_LEVEL_ORG_SPRINGFRAMEWORK_CONTEXT=DEBUG`・`LOGGING_LEVEL_ORG_APACHE_CATALINA=DEBUG` を追加すると、どの処理で止まっているかがログに出る。調べ終わったら削除する（ログが増えて起動も遅くなる）。

## 3. 画面（GitHub Pages）

1. リポジトリの Settings > Pages で Source を「GitHub Actions」にする。
2. Settings > Secrets and variables > Actions > Variables に `API_BASE_URL` = `https://<service>.onrender.com` を登録する。
3. `main` へマージする（または Actions の「Deploy frontend to GitHub Pages」を手動実行する）。
4. `https://<owner>.github.io/<repo>/` を開き、ログイン・記録の保存ができることを確認する。

## 4. 更新

- `main` へマージすると、Render（`autoDeploy`）と GitHub Pages（`frontend/**` の変更時）が自動で更新される。
- DBマイグレーションは元に戻せない。DBを変えるリリースの前に、Neon の Branch（Console の Branches > Create branch。元のDBのコピーを作れる）または `pg_dump` で退避する。
