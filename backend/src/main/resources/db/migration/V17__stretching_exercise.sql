-- ストレッチを標準種目に追加する（時間で記録する）。Claudeコネクタから「ストレッチ 15分」のように送れるようにするため
INSERT INTO exercises (name, category, exercise_code, calorie_enabled, record_type)
VALUES ('ストレッチ', 'ストレッチ', 'stretching', TRUE, 'MINUTE');

-- 2024 Adult Compendium 02101 Stretching, mild（2.3 MET）を、すべてのRPEに当てる
INSERT INTO exercise_calorie_rates
    (exercise_code, basis, rpe_min, rpe_max, met_value, seconds_per_rep, source, effective_from)
VALUES
    ('stretching', 'MINUTE', 1, 10, 2.30, NULL, '2024 Adult Compendium of Physical Activities, code 02101 Stretching, mild; the same MET is used for every RPE (application assumption)', '2026-12-24');
