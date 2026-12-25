import type { MeasurementType } from '../api/bodyMeasurements'

// 身体測定で登録できる項目（身長はアカウントに一度だけ登録するため含めない）。範囲はサーバー（測定項目マスタ）の範囲より狭くしてある。
// alwaysShow: 値が無くても、履歴の行に「-」で出し、推移のグラフも出す（体重・体脂肪率）。それ以外は、値があるときだけ出す
export type MeasurementField = {
  type: Exclude<MeasurementType, 'height_cm'>
  label: string
  unit: string
  min: number
  max: number
  alwaysShow: boolean
}

export const MEASUREMENT_FIELDS: MeasurementField[] = [
  { type: 'weight_kg', label: '体重', unit: 'kg', min: 20, max: 300, alwaysShow: true },
  { type: 'body_fat_pct', label: '体脂肪率', unit: '%', min: 0, max: 100, alwaysShow: true },
  { type: 'waist_cm', label: 'ウエスト', unit: 'cm', min: 30, max: 250, alwaysShow: false },
  { type: 'arm_cm', label: '腕まわり', unit: 'cm', min: 10, max: 100, alwaysShow: false },
]

// 値と単位の表示。%は続けて、kg・cmは空白を空ける
export function formatMeasurementValue(field: MeasurementField, value: number): string {
  return field.unit === '%' ? `${value}%` : `${value} ${field.unit}`
}
