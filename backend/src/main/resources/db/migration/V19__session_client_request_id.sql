-- 端末が作る識別子。送り直しで同じ記録が二重に保存されないようにする
ALTER TABLE training_sessions ADD COLUMN client_request_id VARCHAR(64) NULL;
ALTER TABLE training_sessions ADD CONSTRAINT uk_session_client_request UNIQUE (user_id, client_request_id);
