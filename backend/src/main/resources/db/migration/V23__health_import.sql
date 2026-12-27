-- Google Health から取り込んだデータのための変更。
-- 体重の測定に、取り込み元（source）と取り込み元のID（external_id）を持たせ、同じ測定を2回取り込まないようにする（手入力は NULL のまま）
ALTER TABLE body_measurements ADD COLUMN source VARCHAR(20) NULL;
ALTER TABLE body_measurements ADD COLUMN external_id VARCHAR(100) NULL;
CREATE UNIQUE INDEX uq_body_measurements_external ON body_measurements (user_id, source, external_id);

-- 1日の歩数（取り込み専用。利用者ごと・日付ごとに1行。取り込みのたびに、その日の値で上書きする）
CREATE TABLE daily_steps (
    user_id BIGINT NOT NULL,
    step_date DATE NOT NULL,
    steps INT NOT NULL,
    source VARCHAR(20) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_daily_steps PRIMARY KEY (user_id, step_date),
    CONSTRAINT fk_daily_steps_user FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT chk_daily_steps_steps CHECK (steps >= 0)
);
