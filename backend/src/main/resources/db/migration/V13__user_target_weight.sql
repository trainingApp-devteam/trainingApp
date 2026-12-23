-- 目標体重は利用者ごとに1つだけ保持する（未設定はNULL）。身体測定の画面で最新の体重との差に使う
ALTER TABLE users ADD COLUMN target_weight_kg DECIMAL(5,1) NULL;
ALTER TABLE users ADD CONSTRAINT chk_users_target_weight CHECK (target_weight_kg IS NULL OR (target_weight_kg >= 20 AND target_weight_kg <= 300));
