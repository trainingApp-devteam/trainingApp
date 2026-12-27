import { expect, test, type Page } from '@playwright/test'
import { addDays, api, createApprovedUser, findExerciseId, formatLocalDate, loginThroughForm } from './helpers'

// 履歴画面の期間・種目の絞り込みと「さらに表示」を、利用者本人の記録で確認する

async function createSession(page: Page, trainingDate: string, exerciseId: number, weightKg: number) {
  await api(page, 'POST', '/training-sessions', {
    trainingDate,
    exercises: [{ exerciseId, displayOrder: 1, sets: [{ reps: 8, weightKg }] }],
  })
}

// 40日前から記録を作る。ベンチプレスは21回（1ページ20件なので「さらに表示」が出る）、スクワットは2回
async function seedRecords(page: Page, base: Date) {
  const bench = await findExerciseId(page, 'ベンチプレス')
  const squat = await findExerciseId(page, 'スクワット')
  for (let offset = 0; offset <= 20; offset++) {
    await createSession(page, formatLocalDate(addDays(base, offset)), bench, 40 + offset)
  }
  await createSession(page, formatLocalDate(addDays(base, 5)), squat, 60)
  await createSession(page, formatLocalDate(addDays(base, 10)), squat, 60)
}

function fortyDaysAgo(): Date {
  return addDays(new Date(), -40)
}

test('種目で絞り込み、「さらに表示」で続きの記録を読める', async ({ page, browser, baseURL }) => {
  const user = await createApprovedUser(browser, baseURL, 'hist-ex')
  await loginThroughForm(page, user)
  await seedRecords(page, fortyDaysAgo())

  await page.goto('/history')
  await expect(page.getByText('合計 23 件（20 件表示中）')).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(20)
  await page.getByRole('button', { name: 'さらに表示' }).click()
  await expect(page.getByText('合計 23 件（23 件表示中）')).toBeVisible()
  await expect(page.getByRole('button', { name: 'さらに表示' })).toHaveCount(0)

  const exercise = page.getByRole('combobox', { name: '種目', exact: true })
  // 種目の一覧が読み込まれてから選ぶ
  await expect.poll(() => exercise.locator('option').count()).toBeGreaterThan(1)
  await exercise.selectOption({ label: 'スクワット' })
  await expect(page.getByText('合計 2 件（2 件表示中）')).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('article').filter({ hasText: 'スクワット' })).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'さらに表示' })).toHaveCount(0)

  await exercise.selectOption({ label: 'すべての種目' })
  await expect(page.getByText('合計 23 件（20 件表示中）')).toBeVisible()
})

test('開始日・終了日と種目を組み合わせると一覧が変わる', async ({ page, browser, baseURL }) => {
  const user = await createApprovedUser(browser, baseURL, 'hist-period')
  await loginThroughForm(page, user)
  const base = fortyDaysAgo()
  await seedRecords(page, base)

  await page.goto('/history')
  // 期間だけで絞る（0〜4日目のベンチプレス5件）
  await page.getByLabel('開始日', { exact: true }).fill(formatLocalDate(addDays(base, 0)))
  await page.getByLabel('終了日', { exact: true }).fill(formatLocalDate(addDays(base, 4)))
  await expect(page.getByText('合計 5 件（5 件表示中）')).toBeVisible()
  await expect(page.getByRole('article').filter({ hasText: 'ベンチプレス' })).toHaveCount(5)

  // 種目をスクワットにすると、この期間にはないので記録がない
  const exercise = page.getByRole('combobox', { name: '種目', exact: true })
  await expect.poll(() => exercise.locator('option').count()).toBeGreaterThan(1)
  await exercise.selectOption({ label: 'スクワット' })
  await expect(page.getByText('記録がありません。')).toBeVisible()

  // 終了日を10日目まで広げると、スクワット2件（5日目と10日目）が出る
  await page.getByLabel('終了日', { exact: true }).fill(formatLocalDate(addDays(base, 10)))
  await expect(page.getByText('合計 2 件（2 件表示中）')).toBeVisible()

  // 開始日を6日目にすると、10日目の1件だけになる
  await page.getByLabel('開始日', { exact: true }).fill(formatLocalDate(addDays(base, 6)))
  await expect(page.getByText('合計 1 件（1 件表示中）')).toBeVisible()
  const [year, month, day] = formatLocalDate(addDays(base, 10)).split('-').map(Number)
  await expect(page.getByRole('article', { name: new RegExp(`^${year}年${month}月${day}日`) }).getByRole('heading', { name: 'スクワット' })).toBeVisible()
})
