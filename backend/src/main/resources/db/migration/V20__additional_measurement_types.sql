-- 身体測定の項目にウエストと腕まわりを加える。測定項目マスタに行を足すだけで、測定値のテーブルや既存の記録は変えない
INSERT INTO measurement_types (code, name, unit, display_order, min_value, max_value) VALUES
    ('waist_cm', 'ウエスト', 'cm', 4, 30, 250),
    ('arm_cm', '腕まわり', 'cm', 5, 10, 100);
