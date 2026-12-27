-- トランクローテーション（体幹をひねるマシン）を標準種目に追加する（回数と重さで記録する）
INSERT INTO exercises (name, category, exercise_code, calorie_enabled, record_type)
VALUES ('トランクローテーション', '腹', 'trunk_rotation', TRUE, 'REP');

-- 係数は他の筋トレ種目（V4・V10）と同じ。時間で記録したセットも同じMETで推定する
INSERT INTO exercise_calorie_rates
    (exercise_code, basis, rpe_min, rpe_max, met_value, seconds_per_rep, source, effective_from)
VALUES
    ('trunk_rotation', 'REP', 1, 6, 3.50, 3.00, '2024 Adult Compendium general resistance-training MET estimate; RPE band and 3-second repetition duration are application assumptions', '2026-12-26'),
    ('trunk_rotation', 'REP', 7, 10, 6.00, 3.00, '2024 Adult Compendium vigorous resistance-training MET estimate; RPE band and 3-second repetition duration are application assumptions', '2026-12-26'),
    ('trunk_rotation', 'MINUTE', 1, 6, 3.50, NULL, 'Same MET as the REP band of this exercise; the entered set duration is used as active time (application assumption)', '2026-12-26'),
    ('trunk_rotation', 'MINUTE', 7, 10, 6.00, NULL, 'Same MET as the REP band of this exercise; the entered set duration is used as active time (application assumption)', '2026-12-26');
