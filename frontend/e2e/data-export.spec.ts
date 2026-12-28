import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { api, createApprovedUser, findExerciseId, formatLocalDate, loginThroughForm } from './helpers'

// アカウント画面のCSVダウンロード。Excelで文字化けしないようBOMが付き、1行目が見出しであることを確認する

async function downloadCsv(page: Page, buttonName: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: buttonName, exact: true }).click(),
  ])
  const path = await download.path()
  expect(path, 'ダウンロードしたファイル').toBeTruthy()
  return { filename: download.suggestedFilename(), bytes: readFileSync(path!) }
}

// 先頭のBOM（文字コード0xFEFF）を外してから行に分ける
function csvLines(bytes: Buffer): string[] {
  const text = bytes.toString('utf8')
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  return withoutBom.split(/\r?\n/)
}

test('アカウント画面からトレーニング記録CSVと身体測定CSVをダウンロードできる', async ({ page, browser, baseURL }) => {
  const user = await createApprovedUser(browser, baseURL, 'csv')
  await loginThroughForm(page, user)

  const bench = await findExerciseId(page, 'ベンチプレス')
  await api(page, 'POST', '/training-sessions', {
    trainingDate: formatLocalDate(new Date()),
    note: 'E2E確認メモ',
    exercises: [{ exerciseId: bench, displayOrder: 1, sets: [{ reps: 8, weightKg: 40 }] }],
  })
  await api(page, 'POST', '/body-measurements', { measurementTypeCode: 'weight_kg', measuredAt: new Date().toISOString(), value: 70.5 })

  await page.goto('/account')
  await expect(page.locator('main').getByText('ログイン中')).toBeVisible()

  await page.getByRole('tab', { name: 'データ' }).click()
  const training = await downloadCsv(page, 'トレーニング記録CSV')
  expect(training.filename).toBe('training-sessions.csv')
  // 先頭3バイトがUTF-8のBOM（EF BB BF）
  expect([...training.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const trainingLines = csvLines(training.bytes)
  expect(trainingLines[0].split(',').slice(0, 3)).toEqual(['日付', '記録メモ', '種目名'])
  expect(trainingLines.join('\n')).toContain('E2E確認メモ')
  expect(trainingLines.join('\n')).toContain('ベンチプレス')

  const body = await downloadCsv(page, '身体測定CSV')
  expect(body.filename).toBe('body-measurements.csv')
  expect([...body.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const bodyLines = csvLines(body.bytes)
  expect(bodyLines[0].split(',').slice(0, 3)).toEqual(['測定日時', '項目名', '値'])
  expect(bodyLines.join('\n')).toContain('70.5')
})
