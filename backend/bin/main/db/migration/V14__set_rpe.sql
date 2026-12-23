-- セットごとに利用者が入力したきつさ（RPE 1〜10）。任意項目で、消費カロリーの推定に使ったRPE（exercise_calorie_estimates.rpe）とは別に保存する
ALTER TABLE set_records ADD COLUMN rpe SMALLINT NULL;
ALTER TABLE set_records ADD CONSTRAINT chk_set_rpe CHECK (rpe IS NULL OR (rpe BETWEEN 1 AND 10));
