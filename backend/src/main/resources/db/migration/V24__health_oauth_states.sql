-- Google Health との連携を始めたときの「state」（一度限りの確認用の値）。
-- Googleの画面から戻ってくるとき、別ドメインのためログインのCookieが送られないブラウザーがあるので、
-- Cookieやセッションではなく、stateだけで「どの利用者が始めた連携か」を特定する（stateは推測できない乱数で、1回使うと消える）。
-- stateそのものは保存せず、SHA-256のハッシュだけを保存する
CREATE TABLE health_oauth_states (
    state_hash CHAR(64) NOT NULL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    expires_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT fk_health_oauth_states_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX idx_health_oauth_states_expires ON health_oauth_states (expires_at);
