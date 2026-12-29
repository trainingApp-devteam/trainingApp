# API設計書

## 1. 文書情報

| 項目 | 内容 |
| --- | --- |
| バージョン | 1.0 |
| 状態 | 初版案 |
| ベースパス | `/api/v1` |
| 主な利用者 | フロントエンド/バックエンド開発者、APIレビュー担当 |

## 2. 共通仕様

- プロトコル: HTTPS（本番）、JSON、UTF-8。
- 時刻はISO 8601形式。サーバー処理時刻はUTCで返す。トレーニング実施日は`YYYY-MM-DD`。
- 認証はセッションCookieを基本とする。Cookie名・属性の詳細は[セキュリティ設計書](security-design.md)を参照。
- APIはリクエスト中のuserIdを受け取って所有者を決定しない。認証済みセッションからユーザーIDを取得する。
- 一覧はページングする。既定ページサイズ・最大ページサイズは実装時に設定として固定する。
- APIの破壊的な変更はバージョン付きパスまたは移行期間を設ける。

## 3. 共通レスポンス

成功時は通常2xxを返す。削除成功は`204 No Content`を基本とする。エラーは次の形式に統一する。

```json
{
  "code": "VALIDATION_ERROR",
  "message": "入力内容を確認してください。",
  "details": [
    { "field": "username", "reason": "FORMAT_INVALID" }
  ],
  "requestId": "server-generated-id"
}
```

`details`は画面で項目エラーを表示できる範囲の情報とし、スタックトレース、SQL、内部パス、パスワード等を返さない。

## 4. エンドポイント一覧

| Method | Path | 認証/権限 | 用途 |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | 公開 | ユーザー名・パスワードでログイン |
| `POST` | `/auth/resume` | 公開 | 端末の鍵（ログインの応答の`rememberToken`）でログインし直す。期限切れ・未知の鍵は`401` |
| `POST` | `/auth/logout` | ログイン必須 | セッション無効化 |
| `POST` | `/auth/refresh` | ログイン必須 | セッションID更新 |
| `GET` | `/auth/me` | ログイン必須 | 自分のアカウント情報（登録済みの身長 `heightCm` と目標体重 `targetWeightKg` を含む） |
| `PATCH` | `/auth/me` | ログイン必須 | アカウント名（`displayName`）・身長（`heightCm`）・目標体重（`targetWeightKg`）のうち指定した項目だけを変更 |
| `PUT` | `/auth/me/password` | ログイン必須 | 現在のパスワードを確認してパスワードを変更 |
| `DELETE` | `/auth/me` | ログイン必須 | 現在のパスワードを確認して、本人のアカウントと全データを削除（管理者は`409`） |
| `GET` | `/auth/csrf` | 公開 | CSRFトークン取得 |
| `POST` | `/invitations/accept` | 有効な招待トークン | アカウント申請。状態は承認待ち |
| `POST` | `/admin/invitations` | Admin | 招待発行 |
| `GET` | `/admin/users/pending` | Admin | 承認待ち一覧 |
| `POST` | `/admin/users/{id}/activate` | Admin | アカウント承認・有効化 |
| `POST` | `/admin/users/{id}/reject` | Admin | 申請却下 |
| `POST` | `/admin/invitations/{id}/revoke` | Admin | 未使用招待の失効 |
| `GET` | `/exercises` | ログイン | 標準種目一覧（名称/カテゴリ検索）。作成APIは廃止（`POST`は`405`） |
| `GET` | `/exercises/{id}` | ログイン | 標準種目の詳細。変更・削除APIは廃止（`PUT`/`DELETE`は`405`） |
| `GET`, `POST` | `/routines` | ログイン、本人データ | メニュー一覧・作成 |
| `GET`, `PUT`, `DELETE` | `/routines/{id}` | ログイン、本人データ | メニュー詳細・更新・削除 |
| `GET`, `POST` | `/training-sessions` | ログイン、本人データ | 履歴一覧・記録作成 |
| `GET`, `PUT`, `DELETE` | `/training-sessions/{id}` | ログイン、本人データ | 記録詳細・更新・個別削除 |
| `GET`, `POST` | `/body-measurements` | ログイン、本人データ | 測定一覧・追加 |
| `PUT`, `DELETE` | `/body-measurements/{id}` | ログイン、本人データ | 測定更新・個別削除 |
| `GET` | `/statistics/exercises` | ログイン、本人データ | 記録したことのある種目（記録回数・最終実施日） |
| `GET` | `/statistics/exercises/{exerciseId}` | ログイン、本人データ | 種目別推移（記録ごとの最大重量・トレーニング量等） |
| `GET` | `/statistics/summary` | ログイン、本人データ | 期間（`from`・`to`は必須、最大366日）の記録数・トレーニング日数・セット数・総ボリューム（ウォームアップを除く）・推定消費kcal |
| `GET` | `/statistics/steps` | ログイン、本人データ | 取り込んだ歩数と、消費カロリーの目安。期間（`from`・`to`は必須、最大366日）の日ごとの`steps`・`estimatedCaloriesKcal`（体重が無ければnull）、`totalSteps`・`totalCaloriesKcal`、計算に使った係数（`rate.metValue`・`rate.stepsPerMinute`）。歩数のある日だけ、古い順 |
| `GET` | `/statistics/categories` | ログイン、本人データ | 部位（種目のカテゴリー）別のセット数・回数・時間・トレーニング量（`from`/`to`で期間指定） |
| `GET` | `/exercises/{id}/calorie-rates` | ログイン | 種目・記録形式・RPE帯別のMET係数 |
| `POST` | `/calorie-estimates` | ログイン | 標準種目の消費カロリーを推定し、入力・係数・結果を保存 |
| `POST` | `/calorie-estimates/preview` | ログイン | 同じ入力・式で消費カロリーを見積もる（保存しない。`estimateId`なし）。メニュー作成時の表示用 |
| `GET` | `/health/google` | ログイン、本人データ | Google Healthとの連携の状態（`configured`・`connected`・`connectedAt`・`lastSyncedAt`） |
| `POST` | `/health/google/authorize` | ログイン、CSRF | 連携を始める。Googleの同意画面のURL（`authorizationUrl`）を返す。サーバーの設定がなければ`503` |
| `POST` | `/health/google/sync` | ログイン、CSRF | 体重・身長・歩数を取り込む。`weightsImported`・`heightCm`・`heightApplied`・`stepDays`・`syncedAt`を返す。連携が無い・失効・Google Health未登録は`409`（`HEALTH_NOT_CONNECTED`・`HEALTH_RECONNECT_REQUIRED`・`HEALTH_ACCOUNT_NOT_LINKED`）、Google側の失敗は`502` |
| `GET` | `/health/google/callback` | **ログイン不要**（`state`で利用者を特定） | Googleの同意画面から戻る先。`state`を照合し、トークンを暗号化して保存し、アカウント画面へ`302`（`?health=connected`・`denied`・`partial`・`invalid`・`error`） |
| `DELETE` | `/health/google` | ログイン、CSRF | 連携を解除する（Googleでトークンを失効し、保存したトークンを消す。連携が無くても`204`） |
| `GET` | `/exports/training-sessions.csv` | ログイン、本人データ | 本人のトレーニング記録をCSV（1セット1行）で取得（9章） |
| `GET` | `/exports/body-measurements.csv` | ログイン、本人データ | 本人の身体測定をCSVで取得（9章） |
| `GET` | `/exports/daily-steps.csv` | ログイン、本人データ | 本人の取り込んだ歩数をCSVで取得（9章） |

利用者の全データ削除は本人が`DELETE /auth/me`で行う（5.5）。管理者が他の利用者を削除するAPIはない。

## 5. 認証・招待API

### 5.1 ログイン

`POST /auth/login`

```json
{
  "username": "user-name",
  "password": "user-supplied-password"
}
```

成功時は`200`とアカウント概要を返し、セッションCookieを設定する。ユーザー名不明、パスワード不一致、承認待ち、却下アカウントはログイン不可とする。外部にアカウント状態を漏らさないよう、失敗メッセージは統一する。

ログインの失敗が続いたユーザー名・接続元は、時間が過ぎるまで`429`（コード`TOO_MANY_ATTEMPTS`、`Retry-After`ヘッダーに待つ秒数）を返す（セキュリティ設計書 3章）。

### 5.2 招待の受諾・アカウント申請

`POST /invitations/accept`

```json
{
  "token": "one-time-invitation-token",
  "username": "new-user",
  "displayName": "表示名",
  "password": "user-supplied-password"
}
```

成功時は`201 Created`とし、`PENDING_APPROVAL`で作成されたことだけを返す。セッションは発行しない。トークンが無効、失効、期限切れ、使用済みの場合は`400`または`410`を返す。

### 5.3 アカウント情報の変更

`PATCH /auth/me`は指定した項目だけを変更し、変更後のアカウント情報を返す。

```json
{ "displayName": "新しい表示名", "heightCm": 171.5, "targetWeightKg": 65.5 }
```

- `displayName`: 1〜100文字（前後空白は除去）。ログイン用の`username`は変更しない。
- `heightCm`: 50〜300、小数第1位まで。`null`は`400`。身長は身体測定ではなくここで一度だけ登録し、入力誤りの訂正にも使う。
- `targetWeightKg`: 20〜300、小数第1位まで。`null`で目標体重を解除する（未設定に戻す）。範囲外・小数第2位以下は`400`。`GET /auth/me`とログイン応答の`targetWeightKg`は、未設定なら`null`。

`PUT /auth/me/password`は`currentPassword`と`newPassword`（12〜128文字）を受け取る。現在のパスワード不一致は`400 PASSWORD_MISMATCH`、現在と同じ値は`400`。成功時は`204`でセッションIDを更新し、監査イベントを記録する。

### 5.4 Admin承認

`POST /admin/users/{id}/activate`で対象が承認待ちであることを検証し、`ACTIVE`へ遷移する。処理は冪等とし、承認済みに対する再実行は現在状態を返すか`409`とする。`POST /admin/users/{id}/reject`は`REJECTED`へ遷移する。一般利用者には`403`。

### 5.5 アカウント削除

`DELETE /auth/me`は現在のパスワード（`password`）を受け取り、本人のアカウントと全データを削除する。

```json
{ "password": "current-password" }
```

- パスワードが一致しない場合は`400 PASSWORD_MISMATCH`。未入力は`400 VALIDATION_ERROR`（`field: password`）。いずれも何も削除しない。
- 管理者（ADMIN）は`409 ADMIN_ACCOUNT`で削除できない。
- 成功時は`204`。削除と同じトランザクションでセッションを無効化する（ログアウトと同じ。以後の認証付きAPIは`401`）。
- 削除の範囲と順序は[業務機能設計書 7.2](functional-design.md)に従う。状態を変えるAPIのため、CSRFトークンが必要（なければ`403`）。

## 6. トレーニング記録API

### 6.1 作成例

`POST /training-sessions`

```json
{
  "trainingDate": "2026-09-26",
  "note": "任意メモ",
  "exercises": [
    {
      "exerciseId": 12,
      "displayOrder": 1,
      "sets": [
        { "setNumber": 1, "reps": 10, "durationSeconds": null, "weightKg": 40.0, "rpe": 8 },
        { "setNumber": 2, "reps": null, "durationSeconds": 45, "weightKg": null }
      ]
    }
  ]
}
```

`reps`と`durationSeconds`の片方だけを指定する。両方NULLまたは両方指定は`400 VALIDATION_ERROR`とする。`weightKg`は任意。所有者IDは受け付けず、認証ユーザーから設定する。

### 6.2 一覧と更新

`GET /training-sessions`は`from`, `to`, `exerciseId`, `page`, `size`を任意指定する。結果は実施日降順、同日は作成日時降順。履歴画面は`size=20`で読み込み、`totalPages`が`page+1`より大きければ「さらに表示」で次のページを取得する。`PUT`は対象記録の全体更新とし、未指定項目の扱いを部分更新と混同しない。部分更新が必要になった場合は`PATCH`の契約を別途定義する。

他ユーザーのIDを指定した取得・更新・削除は`404 NOT_FOUND`相当とし、存在有無を区別できない応答にする。

### 6.3 ルーティン

`GET /routines`は本人のルーティン一覧を返す。`POST`/`PUT`では`exerciseIds`の順序に対応する`exerciseTargets`を任意指定し、種目ごとの回数または時間と負荷を保存する。目標値を省略した既存クライアント要求は8回として扱う。

```json
{
  "name": "有酸素メニュー",
  "exerciseIds": [1],
  "exerciseTargets": [
    { "exerciseId": 1, "type": "time", "durationSeconds": 45, "weightKg": 2.5 }
  ]
}
```

## 7. 身体測定API

`GET /body-measurements`は`measurementTypeCode`, `from`, `to`, `page`, `size`を受け取る。`POST`の例:

```json
{
  "measurementTypeCode": "weight_kg",
  "measuredAt": "2026-09-26T07:30:00Z",
  "value": 68.4
}
```

測定項目は`weight_kg`と`body_fat_pct`。`height_cm`は無効化しており`400`とする（身長は`PATCH /auth/me`）。サーバーは有効な項目コード、利用者の所有範囲、項目固有の単位・値範囲を検証する。レスポンスには項目コード、表示名、値、単位、測定日時を含める。同日に複数値を許可する。

`PUT /body-measurements/{id}`は`measurementTypeCode`, `measuredAt`, `value`で測定を全体更新する（本人の測定以外は`404`）。画面は同じ測定日時の体重・体脂肪率をそれぞれのIDで更新し、未登録の項目は`POST`で追加する。

## 8. 消費カロリー・集計

- `GET /statistics/exercises`は本人が記録したことのある種目を、最終実施日の新しい順に`exerciseId`, `exerciseName`, `category`, `sessionCount`, `lastTrainingDate`で返す。
- `GET /statistics/exercises/{exerciseId}`は本人の種目履歴のみ返す。`from`/`to`（`YYYY-MM-DD`、任意、`from > to`は`400`）で期間を絞る。存在しない種目は`404`。`points`は記録（セッション）ごとに古い順で、`trainingDate`, `maxWeightKg`, `volumeKg`, `estimatedOneRmKg`, `totalReps`, `totalDurationSeconds`, `setCount`, `estimatedCaloriesKcal`を持つ。重量のない記録の`maxWeightKg`、回数と重量が両方あるセットのない記録の`volumeKg`と`estimatedOneRmKg`は`null`（0にしない）。`estimatedOneRmKg`は回数と重量が両方あるセットの 重量×(1+回数÷30)（1回は重量そのまま）の最大値。
- `GET /statistics/summary?from=&to=`は本人の記録を期間でまとめ、`sessionCount`・`trainingDays`・`setCount`・`volumeKg`・`estimatedCaloriesKcal`（推定済みのセットが無ければnull）・`hasUnestimatedSets`を返す。`from`を省くと全期間（`to`まで）をまとめ、応答の`from`は記録か歩数のある最初の日（どちらも無ければnull）。`from > to`・366日を超える期間（`from`を指定したとき）・日付の形式違い・`to`の欠落は`400`。体重の変化は含めない（端末のタイムゾーンで期間を決めるため、画面が身体測定から求める）。取り込んだ歩数として`stepCount`・`stepDays`・`stepCaloriesKcal`（歩数が無い、または体重が無くて計算できなければnull。トレーニングの`estimatedCaloriesKcal`とは別に数える）も返す。
- `GET /statistics/steps?from=&to=`は本人の歩数を日ごとに返す。`from > to`・366日を超える期間・日付の形式違い・欠落は`400`。消費カロリーは `MET × 3.5 × 体重kg ÷ 200 × 歩数 ÷ 1分あたりの歩数`（小数第2位、四捨五入）。係数は有効な行のうち適用開始日が最新のもの（`step_calorie_rates`）。
- `GET /statistics/categories`は本人の記録を種目のカテゴリーごとに集計し、配列で`category`（未設定は「その他」）, `sessionCount`（その部位を含む記録の数）, `setCount`, `totalReps`, `totalDurationSeconds`, `volumeKg`を返す。`from`/`to`（`YYYY-MM-DD`、任意、`from > to`は`400`）で期間を絞る。記録が無い部位は含めない。並びは`setCount`の多い順、同数なら部位名。`volumeKg`は回数と重量が両方あるセットの合計で、該当するセットがなければ`0`。
- 体重・体脂肪率の推移は既存の`GET /body-measurements?measurementTypeCode=...&from=...`をページングして取得する。
- 最大重量は重量が存在するセットから計算する。
- トレーニング量は重量と回数が両方存在するセットのみ`weightKg * reps`で集計する。時間セットは含めない。
- `POST /calorie-estimates`は`exerciseId`（標準種目のID）, `basis`, `rpe`, `bodyWeightKg`と、回数形式なら`reps`、時間形式なら`durationSeconds`を受け取る。`externalLoadKg`は任意。
- `GET /exercises`の各種目は`calorieBases`（推定できる記録形式。筋トレは`REP`と`MINUTE`、有酸素マシンは`MINUTE`のみ）と`recordType`（種目ごとに固定の記録形式。有酸素マシンは`MINUTE`、それ以外は`REP`）を返す。画面は`recordType`の形式でだけ入力させる。
- `GET /auth/csrf`はCSRFクッキーに加え、同じトークンをレスポンスヘッダー`X-XSRF-TOKEN`でも返す。画面とAPIが別ドメイン（GitHub Pages + Render）の場合、画面はAPIのクッキーを読めないため、このヘッダーの値を`X-XSRF-TOKEN`リクエストヘッダーに付ける。
- 別ドメイン構成では`TRAININGAPP_CORS_ALLOWED_ORIGINS`に画面のオリジンを設定し、`/api/**`で資格情報付きのCORSを許可する（許可ヘッダー: `Content-Type`、`X-XSRF-TOKEN`。公開ヘッダー: `X-XSRF-TOKEN`）。セッション・CSRFクッキーは`SESSION_COOKIE_SAME_SITE=none`で`SameSite=None; Secure`にする。未設定ならCORSは無効で、従来どおり同一オリジンで動く。
- 係数はサーバー側のDBから種目・形式・RPE帯で選択する。クライアントが送信したMETや推定カロリー値は信用しない。
- 回数形式はDBの`secondsPerRep × reps`を動作秒数とし、時間形式は`durationSeconds`を使う。MET式で計算後、係数IDと入力を含む推定結果をDBへ保存する。
- 全種目に係数がある。有酸素マシンの`REP`と存在しない種目は`422`とし、カロリーを0に偽装しない。
- `GET /exercises/{id}/calorie-rates`は`basis`, `rpeMin`, `rpeMax`, `metValue`, `secondsPerRep`, `version`, `source`を返す。係数管理APIは設けず、Flyway seedで登録する。
- 記録保存時のセットは任意で`rpe`（セットの入力RPE、1〜10。範囲外は`400`）と`calorieEstimateId`を受け取る。推定が本人のもので、同じ標準種目に対するものでなければ`400`とする。記録の取得結果は`rpe`（セットのRPE）、`calorieEstimateId`、`estimatedCaloriesKcal`と、推定に使った`estimateRpe`を返す（記録詳細の再推定に使う）。
- 消費カロリーは推定値として表示し、医学的・生理学的な精度を保証しない。

## 9. CSVエクスポート

- `GET /exports/training-sessions.csv`は本人のトレーニング記録を1セット1行で返す。列は`日付, 記録メモ, 種目名, セット番号, 回数, 秒数, 重量kg, RPE, 推定kcal`。日付は`YYYY-MM-DD`、推定kcalは推定値で、未計算のセットは空欄。
- `GET /exports/body-measurements.csv`は本人の身体測定を返す。列は`測定日時, 項目名, 値, 単位`。測定日時はISO 8601（UTC）。
- `GET /exports/daily-steps.csv`は本人の取り込んだ歩数を返す。列は`日付, 歩数, 推定消費kcal`（体重が無く計算できない日は空）。日付の古い順。

共通仕様:

- 対象は認証済みセッションの本人だけ。利用者IDをパラメーターで受け取らない。
- 文字コードはUTF-8で先頭にBOMを付ける。改行はCRLF。`Content-Type: text/csv; charset=UTF-8`、`Content-Disposition: attachment; filename="..."`。
- CSVインジェクション対策: セルの先頭が`=` `+` `-` `@` タブ 復帰のときは、先頭に`'`を付けてから出力する。
- 値に`"`・`,`・改行を含むときはダブルクォートで囲み、中の`"`は`""`にする。
- 未ログインは`401`。

## 9.1 Claudeコネクタ（秘密のURL + MCP）

利用者がClaude（チャット）に「ベンチプレス 60kg×10回×3セット」のように書くだけで記録できるよう、APIにMCP（Model Context Protocol）のエンドポイントを置き、Claudeの「カスタムコネクタ」として本人が登録する。Claudeのコネクタは利用者の端末ではなくAnthropicのサーバーから呼ばれるため、Renderの公開APIに届く。

本人用URLの管理（ログイン中のセッションで操作、状態を変える操作はCSRF必須）:

- `GET /auth/me/connector`: `{issued, createdAt, lastUsedAt}`。URLそのものは返さない。
- `POST /auth/me/connector`: URLを発行して`201 {url, createdAt}`。URLは`<APIの公開URL>/mcp/<鍵>`（鍵は32バイトの乱数をBase64URL化した43文字）。発行済みなら置き換え、前のURLは使えなくなる。URLはこの応答でだけ返す。APIの公開URLは前段のプロキシの`X-Forwarded-*`から組み立て、合わない構成では`TRAININGAPP_PUBLIC_BASE_URL`で上書きする。
- `DELETE /auth/me/connector`: 無効化して`204`。

MCPエンドポイント `POST /mcp/{鍵}`（`/api/v1`の外。`docs/openapi.yaml`には載せない）:

- Streamable HTTPのうち、状態を持たないJSON応答だけを実装する（SSE・セッションIDは使わない）。対応する版は`2025-06-18`・`2025-03-26`・`2024-11-05`。
- 鍵のSHA-256が`connector_tokens`にあり、利用者が`ACTIVE`のときだけ受け付け、`last_used_at`を更新する。それ以外は本文なしの`404`（鍵の存在を明かさない）。Cookie・CSRFは使わない。`GET`・`DELETE`は`405`。
- メソッド: `initialize`、`ping`、`tools/list`、`tools/call`。`id`の無い通知は本文なしの`202`。その他は JSON-RPC エラー`-32601`。
- ツール:
  - `record_workout`（書き込み）: `date`（`YYYY-MM-DD`、省略で日本時間の今日、未来は不可）、`note`、`newSession`、`exercises[{exercise, sets[{weightKg, reps|minutes, count, rpe}], note}]`。`count`は同じ内容のセット数（「×3セット」）。種目名は標準種目に当てる（表記ゆれ・ひらがな・よく使う呼び名・一意な部分一致）。決まらない種目が1つでもあれば何も保存せず候補を返す。回数の種目に`minutes`、時間の種目に`reps`を渡すと保存しない。同じ日の記録があれば最新の記録の末尾に種目を足し（`note`は記録のメモに追記）、無ければ新しい記録を作る。消費カロリーは画面と同じく、最新の体重（身体測定）とRPE（省略時6）でサーバーが推定する。体重が未登録なら推定せずに記録し、その旨を返す。
  - `record_body_measurements`（書き込み）: `measurements[{date, time, weightKg, bodyFatPct}]`（1〜200件、日本時間）。`weightKg`と`bodyFatPct`はどちらかが必須。`time`を省くと今日なら現在の時刻、過去の日は正午。範囲外の値や未来の日付が1件でもあれば何も保存しない。同じ項目の同じ分（`time`省略時は同じ日の同じ値）が登録済みなら飛ばし、違う値でも上書きせずに結果で知らせる。
  - `list_exercises`（読み取り）: 標準種目と部位・記録の仕方（回数/時間）。
  - `list_recent_workouts`（読み取り）: 最近の記録（`limit`1〜10、省略5）。
- 入力の誤りはツールの結果（`isError: true`）の文章で返し、Claudeが利用者に聞き直せるようにする。
- 同じマシンで動作が違う呼び方（アダクション・アブダクション→ヒップアブダクション・アダクション、背筋・腹斜筋→背筋台）は、種目のメモが空なら動作名（アダクション・アブダクション・腹斜筋）をメモに入れ、結果にも「種目名（メモ）」で出す。

## 10. HTTPステータス

| Status | 用途 |
| --- | --- |
| `200` | 取得・更新・ログイン成功 |
| `201` | 新規作成成功 |
| `204` | 個別削除・ログアウト・アカウント削除成功 |
| `400` | 入力形式・業務入力検証エラー |
| `401` | 未認証・認証失敗 |
| `403` | Admin権限がない操作 |
| `404` | 存在しない、または所有権のない対象 |
| `409` | ユーザー名重複、状態競合、管理者アカウントの削除（`ADMIN_ACCOUNT`）等 |
| `410` | 期限切れ/失効招待（存在情報の扱いは脅威評価で決定） |
| `429` | ログイン等のレート制限 |
| `500` | 想定外のサーバーエラー。詳細はログのみ |

## 11. API横断テスト要件

- 一般利用者Aが利用者Bの全てのID指定APIを試しても取得・変更できない。
- 未認証、承認待ち、却下、停止ユーザーの認証保護APIを拒否する。
- Admin APIは一般利用者から実行できない。
- POST/PUTの入力値、回数/時間の排他、単位・範囲、ページサイズを検証する。
- 個別削除は所有者本人に限られ、他ユーザーのデータを削除できない。

## セットの種別

記録のセットは`setType`（`NORMAL`/`WARMUP`/`DROP`）を持つ。送らなければ`NORMAL`で、応答には必ず含む。それ以外の値は`400`。CSVは末尾に「種別」の列を持つ。

## 記録の二重送信の防止（冪等キー）

`POST /training-sessions`は任意の`clientRequestId`（端末が作る識別子、64文字以内）を受け取る。同じ利用者の同じキーの記録が既にあれば、新しく作らず、その記録を`200`で返す（新規作成は`201`）。キーは利用者ごとに一意（`training_sessions.client_request_id`、V19）。同時に届いた重複は`409`になり、送り直すと既存の記録が返る。
