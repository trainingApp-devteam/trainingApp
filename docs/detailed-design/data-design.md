# データ設計書

## 1. 文書情報

| 項目 | 内容 |
| --- | --- |
| バージョン | 1.0 |
| 状態 | 初版案。実DDL作成時に型・長さを確定 |
| 対応する概要設計 | [overview-design.md](../overview-design.md) |
| 主な利用者 | DB/バックエンド開発者、レビュー担当 |

## 2. データ設計方針

- DBはローカル開発・結合テストでPostgreSQLを使用する。
- 全時刻はUTC、利用者が指定するトレーニング日・測定日時は意味を分けて扱う。
- 主キー形式は実装時に統一する。本書では説明上`BIGINT`を想定する。
- 外部キーと一意制約をDBで定義し、入力検証はAPIでも実施する。
- 利用者所有データは`user_id`または親レコードを通じて所有者を特定できること。
- アカウント削除（本人による`DELETE /auth/me`）で、本人の全データを削除する。個別記録の削除は許可する。管理者による他利用者の削除はない。

## 3. ER図

```mermaid
erDiagram
    USERS ||--o{ INVITATIONS : creates
    USERS ||--o{ TRAINING_SESSIONS : owns
    USERS ||--o{ ROUTINES : owns
    EXERCISES ||--o{ EXERCISE_CALORIE_RATES : has
    USERS ||--o{ BODY_MEASUREMENTS : records
    MEASUREMENT_TYPES ||--o{ BODY_MEASUREMENTS : classifies
    INVITATIONS o|--o| USERS : requested_account
    TRAINING_SESSIONS ||--|{ SESSION_EXERCISES : contains
    EXERCISES ||--o{ SESSION_EXERCISES : selected
    SESSION_EXERCISES ||--|{ SET_RECORDS : has
    EXERCISE_CALORIE_RATES ||--o{ EXERCISE_CALORIE_ESTIMATES : applied
    USERS ||--o{ EXERCISE_CALORIE_ESTIMATES : requests
    EXERCISE_CALORIE_ESTIMATES o|--o{ SET_RECORDS : referenced_by
    ROUTINES ||--|{ ROUTINE_EXERCISES : contains
    EXERCISES ||--o{ ROUTINE_EXERCISES : selected
```

## 4. テーブル定義

以下の型・長さは初期案。PostgreSQLの採用バージョンを決めた後、Flyway DDLと合わせて確定する。

### 4.1 `users`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | 利用者ID |
| `username` | VARCHAR(64) NOT NULL | UNIQUE | ログイン名。正規化後の値を保存 |
| `password_hash` | VARCHAR(255) NOT NULL |  | BCrypt等でハッシュ化した値 |
| `display_name` | VARCHAR(100) NOT NULL |  | 画面表示名 |
| `role` | VARCHAR(20) NOT NULL | CHECK | `ADMIN`または`USER` |
| `status` | VARCHAR(24) NOT NULL | CHECK | `PENDING_APPROVAL`, `ACTIVE`, `REJECTED` |
| `height_cm` | DECIMAL(4,1) NULL | CHECK 50〜300 | 一度だけ登録する身長（V9）。推定用体重の列（V6）はV8で廃止し、体重は`body_measurements`の最新値を使う |
| `target_weight_kg` | DECIMAL(5,1) NULL | CHECK 20〜300（NULLは未設定） | 目標体重（V13）。身体測定画面でBMIと最新の体重との差に使う |
| `created_at` | DATETIME(6) NOT NULL |  | 作成日時UTC |
| `updated_at` | DATETIME(6) NOT NULL |  | 更新日時UTC |

Adminは初期化時に1名作成する。初期一般利用者は2名を想定する。

### 4.2 `invitations`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | 招待ID |
| `token_hash` | CHAR(64) NOT NULL | UNIQUE | 生トークンではなくSHA-256等のハッシュ |
| `created_by_user_id` | BIGINT NOT NULL | FK users | 発行したAdmin |
| `requested_user_id` | BIGINT NULL | FK users, UNIQUE | 申請で作成された利用者 |
| `expires_at` | DATETIME(6) NOT NULL | INDEX | 有効期限UTC |
| `accepted_at` | DATETIME(6) NULL |  | 申請時刻UTC |
| `revoked_at` | DATETIME(6) NULL |  | Adminによる失効時刻UTC |
| `created_at` | DATETIME(6) NOT NULL |  | 発行時刻UTC |

有効/使用済み/失効状態は上記日時の組み合わせから判定する案。状態列を追加する場合は状態遷移を業務機能設計と一致させる。

### 4.3 `exercises`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `exercise_code` | VARCHAR(64) NOT NULL | PK | 標準種目の安定コード |
| `name` | VARCHAR(100) NOT NULL |  | 種目名 |
| `exercise_group` | VARCHAR(50) NOT NULL | INDEX | 種目グループ |
| `is_builtin` | BOOLEAN NOT NULL | DEFAULT TRUE | 標準種目か |
| `calorie_enabled` | BOOLEAN NOT NULL | DEFAULT FALSE | 推定係数がある標準種目か |
| `record_type` | VARCHAR(10) NOT NULL | DEFAULT 'REP'、CHECK IN ('REP','MINUTE') | 種目ごとに固定の記録形式（V12）。有酸素マシン4種は`MINUTE` |
| `created_at` | TIMESTAMP NOT NULL | DEFAULT CURRENT_TIMESTAMP | 作成日時 |

実装ではカロリー用の別テーブルは設けず、共通の`exercises`テーブル（V4）に`exercise_code`（UNIQUE、標準種目のみ）と`calorie_enabled`を追加している。種目は標準種目だけで、利用者が作成した種目を表していた`owner_user_id`列（FK・インデックスを含む）はV11で削除した。標準種目と推定可能フラグはFlywayで登録する。V10で器具名の項目（ダンベル、スミスマシン、パワーラック）とスクワットにも一般的な筋トレの係数を登録し、全標準種目を推定対象にした。

### 4.4 `exercise_calorie_rates`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | 係数版ID |
| `exercise_code` | VARCHAR(64) NOT NULL | FK exercises.exercise_code | 対象標準種目 |
| `basis` | VARCHAR(10) NOT NULL | CHECK | `REP`または`MINUTE` |
| `rpe_min`, `rpe_max` | SMALLINT NOT NULL | 1〜10、範囲重複なし | 適用するRPE帯 |
| `met_value` | DECIMAL(4,2) NOT NULL | CHECK > 0 | MET係数 |
| `seconds_per_rep` | DECIMAL(5,2) NULL | REPで正数、MINUTEでNULL | 1回の推定動作時間。初期値3秒 |
| `source` | VARCHAR(500) NOT NULL |  | Compendium出典とRPE対応の推定条件 |
| `version` | INT NOT NULL | UNIQUE(exercise_code, basis, rpe_min, rpe_max, version) | 係数版 |
| `effective_from` | DATE NOT NULL |  | 適用開始日 |
| `enabled` | BOOLEAN NOT NULL |  | 新規計算への適用可否 |
| `created_at` | TIMESTAMP NOT NULL | DEFAULT CURRENT_TIMESTAMP | 登録日時 |

V10で、筋トレ種目の各REP帯と同じMETの`MINUTE`行を追加した（時間で記録した筋トレセット用）。有酸素マシンには`REP`行を登録しない。カロリーは固定kcal/回ではなく、DBのMET、利用者体重、動作時間から計算する。METは2024 Adult Compendiumの活動区分を基準にし、個別種目への割当、RPE帯、3秒/回のテンポはアプリ側の推定仮定として出典欄に残す。係数改訂時は既存行を上書きせず新しい版を登録する。

### 4.4.1 `exercise_calorie_estimates`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | 推定記録ID |
| `user_id` | BIGINT NOT NULL | FK users | 推定した利用者 |
| `exercise_code` | VARCHAR(64) NOT NULL | FK exercises.exercise_code | 計算した標準種目 |
| `rate_id` | BIGINT NOT NULL | FK exercise_calorie_rates | 適用係数版 |
| `basis` | VARCHAR(10) NOT NULL | `REP`/`MINUTE` | 記録形式 |
| `rpe` | SMALLINT NOT NULL | 1〜10 | 計算に使用した負荷指標 |
| `body_weight_kg` | DECIMAL(6,2) NOT NULL | 20〜300 | 計算に使用した体重 |
| `external_load_kg` | DECIMAL(7,2) NULL | >= 0 | 入力された外部負荷。MET選択はRPEで行う |
| `reps` | INT NULL | REP時のみ | 回数 |
| `duration_seconds` | INT NULL | MINUTE時のみ | 有酸素運動の実施時間 |
| `active_seconds` | DECIMAL(8,2) NOT NULL | > 0 | 計算に使った動作時間 |
| `estimated_calories_kcal` | DECIMAL(10,2) NOT NULL | >= 0 | 小数第2位に丸めた推定値 |
| `created_at` | TIMESTAMP NOT NULL | DEFAULT CURRENT_TIMESTAMP | 推定日時 |

推定入力と結果をDBへ保存する。トレーニング記録のセットは`set_records.calorie_estimate_id`でこの推定を参照する。

### 4.5 `training_sessions`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | トレーニング記録ID |
| `user_id` | BIGINT NOT NULL | FK users, INDEX | 所有者 |
| `training_date` | DATE NOT NULL | INDEX | 利用者が記録する実施日 |
| `note` | VARCHAR(1000) NULL |  | 任意メモ |
| `created_at` | DATETIME(6) NOT NULL |  | 作成日時UTC。同日記録の並び替えに使用 |
| `updated_at` | DATETIME(6) NOT NULL |  | 更新日時UTC |

`(user_id, training_date, created_at)`の複合インデックスを持つ。同一日複数の記録を許可するため日付単独の一意制約は設けない。

### 4.6 `session_exercises`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | 記録種目ID |
| `session_id` | BIGINT NOT NULL | FK training_sessions | 親記録 |
| `exercise_id` | BIGINT NOT NULL | FK exercises | 種目 |
| `display_order` | INT NOT NULL | UNIQUE(session_id, display_order) | 記録内の表示順 |
| `note` | VARCHAR(500) NULL |  | 任意メモ |

### 4.7 `set_records`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | セットID |
| `session_exercise_id` | BIGINT NOT NULL | FK session_exercises | 親の種目記録 |
| `set_number` | INT NOT NULL | UNIQUE(session_exercise_id, set_number) | セット順。1から開始 |
| `reps` | INT NULL | CHECK > 0 | 回数形式の値 |
| `duration_seconds` | INT NULL | CHECK > 0 | 時間形式の値。秒 |
| `weight_kg` | DECIMAL(7,2) NULL | CHECK >= 0 | 任意重量kg |
| `rpe` | SMALLINT NULL | CHECK 1〜10 | セットごとに利用者が入力したきつさ（任意）。推定に使ったRPEは`exercise_calorie_estimates.rpe`（V14で追加） |
| `calorie_estimate_id` | BIGINT NULL | FK exercise_calorie_estimates | このセットの推定結果。係数版・推定値は参照先に保存される |
| `created_at` | DATETIME(6) NOT NULL |  | 作成日時UTC |

CHECK制約とAPI検証で、`reps`と`duration_seconds`の片方だけがNOT NULLであることを保証する。重量はどちらの記録形式にも任意で付与できる。適用係数と推定値は`exercise_calorie_estimates`にスナップショットとして保存し、係数マスタの改訂で過去値を再計算しない。

### 4.8 `routines` と `routine_exercises`

`routines`は`id`, `user_id`, `name`, `description`, `created_at`, `updated_at`を持つ。`user_id`は必須FK、`name`は必須とする。

`routine_exercises`は`id`, `routine_id`, `exercise_id`, `display_order`を持つ。各IDはPK/FKとし、`(routine_id, display_order)`を一意にする。初期仕様ではメニューにセット目標値を保存しない。

### 4.9 `measurement_types`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | 項目ID |
| `code` | VARCHAR(40) NOT NULL | UNIQUE | 内部コード（例: `height_cm`, `weight_kg`） |
| `name` | VARCHAR(80) NOT NULL |  | 表示名 |
| `unit` | VARCHAR(20) NOT NULL |  | 表示単位 |
| `display_order` | INT NOT NULL | UNIQUE | 表示順 |
| `enabled` | BOOLEAN NOT NULL |  | 入力可能状態 |
| `min_value` | DECIMAL(10,3) NULL |  | 項目固有の最小値 |
| `max_value` | DECIMAL(10,3) NULL |  | 項目固有の最大値 |

seedは身長(cm)・体重(kg)・体脂肪率(%)（V3）。V20でウエスト`waist_cm`（cm、30〜250、表示順4）と腕まわり`arm_cm`（cm、10〜100、表示順5）を追加した（既存の測定値は変わらない）。V9で身長`height_cm`を`enabled=false`とし、既存の身長測定は利用者ごとの最新値を`users.height_cm`へ移して削除した。将来の単純な数値項目は項目マスタ追加とし、DB列追加を不要にする。

### 4.10 `body_measurements`

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | 測定ID |
| `user_id` | BIGINT NOT NULL | FK users | 所有者 |
| `measurement_type_id` | BIGINT NOT NULL | FK measurement_types | 測定項目 |
| `measured_at` | DATETIME(6) NOT NULL | INDEX | 測定日時UTC |
| `value` | DECIMAL(10,3) NOT NULL | 項目別範囲検証 | 測定値 |
| `created_at` | DATETIME(6) NOT NULL |  | 登録日時UTC |

`(user_id, measurement_type_id, measured_at)`に検索用インデックスを設ける。同日複数記録を許可し、日付単位の一意制約は設けない。

### 4.11 `connector_tokens`（V16）

Claudeコネクタの秘密のURLの鍵。1利用者につき1つ。

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | ID |
| `user_id` | BIGINT NOT NULL | FK users、UNIQUE | 所有者 |
| `token_hash` | CHAR(64) NOT NULL | UNIQUE | 鍵のSHA-256（16進）。鍵そのものは保存しない |
| `created_at` | TIMESTAMP(6) NOT NULL |  | 発行日時 |
| `last_used_at` | TIMESTAMP(6) NULL |  | Claudeから最後に呼ばれた日時 |

### 4.11.1 `remember_tokens`（V26）

ログインを保つための端末ごとの鍵。パスワードでログインするたびに1行。

| カラム | 型・NULL | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT NOT NULL | PK | ID |
| `user_id` | BIGINT NOT NULL | FK users（利用者の削除で削除） | 所有者 |
| `token_hash` | CHAR(64) NOT NULL | UNIQUE | 鍵のSHA-256（16進）。鍵そのものは保存しない |
| `created_at` | TIMESTAMP(6) NOT NULL |  | 発行日時 |
| `expires_at` | TIMESTAMP(6) NOT NULL |  | 期限（ログインから30日） |

### 4.12 `health_connections`（Google Healthとの連携、V22）

| 列 | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT | PK | |
| `user_id` | BIGINT NOT NULL | FK → `users.id` | 利用者 |
| `provider` | VARCHAR(20) NOT NULL | CHECK `GOOGLE` | 連携先。利用者と連携先で1行（UNIQUE） |
| `refresh_token_encrypted` | VARCHAR(2000) NOT NULL | | リフレッシュトークンを、サーバーの鍵でAES-256-GCM暗号化したもの（Base64）。平文では保存しない |
| `scopes` | VARCHAR(500) NOT NULL | | 許可された権限（スペース区切り） |
| `connected_at` | TIMESTAMP(6) NOT NULL | | 連携した日時 |
| `last_synced_at` | TIMESTAMP(6) | | 最後に取り込んだ日時 |

アカウント削除では、この行を消す（Googleでトークンを失効させてから）。

### 4.12.5 `health_oauth_states`（Google Healthの連携を始めたときのstate、V24）

| 列 | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| `state_hash` | CHAR(64) | PK | 一度限りのstate（乱数）のSHA-256（16進）。stateそのものは保存しない |
| `user_id` | BIGINT NOT NULL | FK → `users.id` | 連携を始めた利用者 |
| `expires_at` | TIMESTAMP(6) NOT NULL | 索引 | 有効期限（作成から10分） |

Googleの画面から戻るときに、ログインのCookieが送られないブラウザーがあるため、セッションではなく、stateだけで利用者を特定する。1回使うと消える。アカウント削除で、その利用者の行を消す。

### 4.13 Google Healthから取り込んだデータ（V23）

- `body_measurements`に`source`（VARCHAR(20)、取り込み元。手入力はNULL、取り込みは`GOOGLE`）と`external_id`（VARCHAR(100)、取り込み元のID。体重は測定時刻のISO文字列）を追加し、`(user_id, source, external_id)`に一意索引を付けた（同じ測定を2回取り込まない。NULLどうしは重複とみなさないため、手入力は何件でも入る）。
- `daily_steps`（歩数。取り込み専用）: `user_id`（FK → `users.id`）、`step_date`（DATE、利用者のタイムゾーンの日付）、`steps`（INT、0以上）、`source`、`updated_at`。主キーは`(user_id, step_date)`。取り込むたびに、その日の値で上書きする。アカウント削除で消す。

### 4.14 `step_calorie_rates`（歩数の消費カロリーの係数、V25）

| 列 | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| `id` | BIGINT | PK | |
| `met_value` | DECIMAL(4,2) NOT NULL | 0より大きい | 歩行のMET（初期値 3.50。2024 Adult Compendium of Physical Activities の、時速約3マイルの歩行を代表値とする） |
| `steps_per_minute` | INT NOT NULL | 0より大きい | 1分あたりの歩数（初期値 100。ふつうの歩行の目安で、このアプリの仮定） |
| `source` | VARCHAR(500) NOT NULL | | 出典と仮定。画面や設計書で「目安」として示す |
| `effective_from` | DATE NOT NULL | | 適用開始日。有効な行のうち、適用開始日が新しいものを使う |
| `enabled` | BOOLEAN NOT NULL | 既定TRUE | |
| `created_at` | TIMESTAMP NOT NULL | | |

- 利用者のデータではないので、アカウントを削除しても消さない。係数を変えるときは行を追加し（適用開始日を新しくする）、過去の行は消さない。

## 5. 外部キー・削除方針

- 利用者データの検索・更新・削除は、利用者IDでスコープしたクエリを使用する。
- トレーニング記録の個別削除では、所有者を検証したうえでセッション、種目項目、セットを同一トランザクションで削除する。
- メニュー削除ではメニュー種目を同一トランザクションで削除する。
- 参照された標準種目は物理削除せず、必要なら無効化する。記録済みの種目参照を壊さない。
- アカウント削除（`DELETE /auth/me`）は、利用者の全データを外部キーの依存順に1トランザクションで削除する。順序は`set_records` → `session_exercises` → `training_sessions` → `routine_exercises` → `routines` → `body_measurements` → `exercise_calorie_estimates` → `invitations`（`requested_user_id`をNULLにする） → `connector_tokens` → `remember_tokens` → `audit_events`（`actor_user_id`が本人のもの） → `users`。
- FKは意図しないカスケード削除を防ぐ設定のままにし、削除はアプリの順序で行う。利用者に紐づくテーブルを追加する場合は、この順序に加えて本節と業務機能設計書7.2を更新する。
- 身体測定項目マスタは測定値から参照されている間は物理削除せず、`enabled=false`で新規入力を止める。

## 6. インデックスと一意性

- `users(username)` UNIQUE。
- `invitations(token_hash)` UNIQUE、`invitations(expires_at)` INDEX。
- `training_sessions(user_id, training_date, created_at)` INDEX。
- `session_exercises(session_id, display_order)` UNIQUE。
- `set_records(session_exercise_id, set_number)` UNIQUE。
- `exercise_calorie_rates(exercise_code, basis, rpe_min, rpe_max, version)` UNIQUE。
- `session_exercises(exercise_id, session_id)` INDEX（種目別の履歴絞り込み）、`exercise_calorie_rates(exercise_code, basis, enabled)` INDEX、`exercise_calorie_estimates(user_id, created_at)` INDEX（V7）。
- `routines(user_id, name)`は必要に応じて重複を禁止する。初期案では同名メニューを許可する。
- `routine_exercises(routine_id, display_order)` UNIQUE。
- `body_measurements(user_id, measurement_type_id, measured_at)` INDEX。

## 7. マイグレーション

- 全DDL変更はFlywayの番号付きマイグレーションで管理し、既存マイグレーションを書き換えない。
- V9（身長のアカウント移行）、V10（全標準種目の係数・筋トレの時間係数）、V11（独自種目の廃止）を追加した。V9は身長測定を、V11は独自種目とそれを参照する記録のセット・メニューの種目（独自種目だけの記録は記録ごと）を削除するため、適用前にバックアップを取る。
- V13（目標体重`users.target_weight_kg`の追加）を追加した。既存の利用者はNULL（未設定）になり、データは削除しない。
- V14で`set_records.rpe`（SMALLINT NULL、CHECK 1〜10）を追加した。既存の行は変更せず、値はNULLのまま残る。削除は行わない。
- 標準種目と初期測定項目のseedは、複数回適用しても重複しない方法にする。
- Backendの結合テストは、組み込みの実PostgreSQL（Docker不要）で実行する。本番（Neon）とメジャーバージョンが異なる場合があるため、バージョン固有の機能は使わない。開発プロファイル（H2のPostgreSQL互換モード）は動作確認用で、DB固有の挙動の検証には使わない。
- マイグレーションの適用順、ロールバック可否、バックアップ要否をPRで説明する。
- V16（Claudeコネクタの鍵`connector_tokens`の追加）を追加した。既存データは変更しない。
- V26（端末の鍵`remember_tokens`の追加）を追加した。既存データは変更しない。
- V17（標準種目「ストレッチ」の追加。部位「ストレッチ」、時間で記録、`exercise_calorie_rates`に2024 Adult Compendium 02101 Stretching, mild の2.3 METをRPE 1〜10に1行）を追加した。既存データは変更しない。
- V21（標準種目「トランクローテーション」の追加。種目コード`trunk_rotation`、部位「腹」、回数で記録、`exercise_calorie_rates`に他の筋トレ種目と同じ係数（RPE 1〜6は3.5 MET、7〜10は6.0 MET、1回3秒。時間のセットも同じMET）を4行）を追加した。既存データは変更しない。

## セットの種別（V18）

`set_records.set_type`（`VARCHAR(10) NOT NULL DEFAULT 'NORMAL'`、`NORMAL`/`WARMUP`/`DROP`）。列の追加だけで、既存の行は`NORMAL`になる。データの削除はない。

## 端末の識別子（V19）

`training_sessions.client_request_id`（`VARCHAR(64) NULL`）と、`(user_id, client_request_id)`の一意制約。列の追加だけで、データの削除はない。
