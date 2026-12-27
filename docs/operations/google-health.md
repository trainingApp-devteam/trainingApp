# Google Health 連携の設定

アカウント画面の「Google Healthと連携」を使えるようにするための、管理者の設定。設計は [機能設計書 7.5](../detailed-design/functional-design.md)、[セキュリティ設計書 8.2](../detailed-design/security-design.md)。

連携は、次の4つ（`TRAININGAPP_FRONTEND_URL`は戻り先の指定で、無くても連携は動く）がそろったときだけ使える。1つでも欠けていると、画面に「まだサーバーに設定されていません」と出て、連携を始められない（既定で無効）。

| 環境変数（Render） | 値 |
| --- | --- |
| `GOOGLE_HEALTH_CLIENT_ID` | Google CloudのOAuthクライアントID |
| `GOOGLE_HEALTH_CLIENT_SECRET` | 同、クライアントシークレット（**チャットやリポジトリに書かない**） |
| `HEALTH_TOKEN_KEY` | トークンを暗号化する鍵。32バイトの乱数をBase64にした文字列（下記の手順で作る） |
| `TRAININGAPP_PUBLIC_BASE_URL` | APIの公開URL（例: `https://trainingapp-fhmw.onrender.com`）。Googleに登録するリダイレクトURIの元になる |
| `TRAININGAPP_FRONTEND_URL`（任意） | 連携のあとに戻る画面のURL（例: `https://trainingapp-devteam.github.io/trainingApp/`）。末尾の`/`は付けても付けなくてもよい |

## 1. Google Cloud の設定

1. [Google Cloud コンソール](https://console.cloud.google.com/)のプロジェクトで「Google Health API」を有効にする。
2. 「Google Auth Platform」で、ユーザーの種類を「外部」にし、データアクセスに次の2つのスコープを追加する。
   - `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
   - `https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly`
3. 「認証情報」のOAuthクライアント（種類: ウェブアプリケーション）の「承認済みのリダイレクトURI」に、次を**そのまま**追加する（Renderの`TRAININGAPP_PUBLIC_BASE_URL`に`/api/v1/health/google/callback`を付けたもの）。
   - `https://trainingapp-fhmw.onrender.com/api/v1/health/google/callback`
   - 1文字でも違う（末尾の`/`、`http`と`https`など）と、Googleの画面で`redirect_uri_mismatch`になる。
4. 「Google Auth Platform」の「ブランディング」で、外部向けの本番環境にするために必要な項目を入力する（これが無いと、公開できない）。
   - アプリ名、ユーザー サポートメール、デベロッパーの連絡先メール
   - **アプリケーションのホームページ**: `https://trainingapp-devteam.github.io/trainingApp/`
   - **アプリケーション プライバシー ポリシー**: `https://trainingapp-devteam.github.io/trainingApp/privacy.html`（アプリの`frontend/public/privacy.html`。先にアプリをデプロイして、ブラウザーで開けることを確認してから入力する）
   - 「承認済みドメイン」に、`github.io` が必要と言われたら、そのとおり追加する（`github.io` は共有のドメインのため拒否される場合がある。その場合は、「テスト」のまま使う運用にする）。
5. 公開ステータスの扱い:
   - 「テスト」のまま使うと、リフレッシュトークンが**7日ほどで失効**する。失効すると、取り込みができなくなり、連携をやり直す必要がある。
   - 長く使うには、公開ステータスを「本番環境」にする。審査（確認）を受けていないアプリは、同意画面に「未確認のアプリ」の警告が出て、利用者数に上限がある。自分と数人で使う範囲なら、警告を承知のうえで進める（「詳細」→「（アプリ名）に移動」）。

## 2. 暗号化の鍵を作る

次のコマンドで、32バイトの乱数をBase64にした文字列を作る。結果は、Renderの`HEALTH_TOKEN_KEY`にだけ設定し、**他の場所に書かない**。

```bash
openssl rand -base64 32
```

- 鍵を変える（または失う）と、保存済みのトークンを復号できなくなる。その場合は、利用者が連携をやり直す（解除は、復号できなくても行える）。
- 鍵は、Neonのバックアップには含まれない（バックアップには、暗号化されたトークンだけが入る）。

## 3. 動作の確認

1. Renderに、上の環境変数を設定して再デプロイする。
2. アカウント画面の「Google Healthと連携」で「Google Healthと連携する」を押し、Googleの画面で、2つの権限（体重・身長、歩数）すべてにチェックを入れて許可する。
3. アカウント画面に戻り、「Google Healthと連携しました。」と、連携中の表示が出ることを確認する。

## 4. 歩数のカロリーについて

- 取り込んだ歩数は、ホーム・推移・週次月次のまとめに表示し、体重から消費カロリーの目安を計算する（`kcal = MET × 3.5 × 体重kg ÷ 200 × 歩数 ÷ 1分あたりの歩数`）。
- 係数（歩行のMET 3.5、1分あたり100歩）は、DBの`step_calorie_rates`にある。変えるときは、行を追加し、適用開始日を新しくする（過去の行は消さない）。
- 体重は、その日以前で最新の身体測定を使う。体重を1つも登録していないと「未計算」になる。
- 安静時のエネルギーを含む目安で、トレーニングの推定とは別に数える。

## うまくいかないとき

| 症状 | 原因と対処 |
| --- | --- |
| 「まだサーバーに設定されていません」 | 上の4つの環境変数がそろっていない。Renderを確認する |
| Googleの画面で`redirect_uri_mismatch` | リダイレクトURIが、Google Cloudの登録と一致していない（1.の3） |
| Googleの画面で「アクセスをブロック」 | テストユーザーに、自分のGoogleアカウントを追加していない（「Google Auth Platform」の「対象」） |
| 戻ったあと「両方の読み取りを許可する必要があります」 | 同意画面で、一部のチェックを外した。もう一度連携して、すべてにチェックを入れる |
| 戻ったあと「確認の情報が一致しません」 | 連携の確認用の値（state）が、期限切れ（始めてから10分）、または2回使われた。画面の「Google Healthと連携する」から、もう一度やり直す。**ログインのCookieは、戻るときには使わない**ので、ブラウザーの設定は関係しない |
| 取り込みで「Google Healthに登録されていません」 | このGoogleアカウントが、Google Health（旧Fitbit）に登録されていない。画面のリンク（https://fitbit.google.com/auth/signup）から登録する。連携したアカウントと、Google Healthのアプリのアカウントが同じかも確認する |
| 取り込みで「連携が切れました」 | 「テスト」状態でトークンが失効した（1.の4）、またはGoogleのアカウント設定でアクセスを取り消した。画面で、もう一度連携する |
| 体重は入るが、歩数が入らない | Google Healthのアプリで、歩数が記録されているか確認する（スマホの歩数の追跡と、Health Connectの許可）。取り込みは、利用者のタイムゾーンの日付で1日ごとに集計する |
