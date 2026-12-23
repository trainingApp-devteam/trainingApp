-- セットの種別（通常・ウォームアップ・ドロップ）。既存の記録はすべて通常になる
ALTER TABLE set_records ADD COLUMN set_type VARCHAR(10) NOT NULL DEFAULT 'NORMAL';
ALTER TABLE set_records ADD CONSTRAINT chk_set_type CHECK (set_type IN ('NORMAL', 'WARMUP', 'DROP'));
