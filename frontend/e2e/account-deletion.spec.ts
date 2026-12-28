import { expect, test } from '@playwright/test'
import { adminPassword, adminUsername, api, createApprovedUser, findExerciseId, formatLocalDate, loginThroughForm } from './helpers'

// アカウントの削除。本人確認のパスワードと確認チェックがそろったときだけ削除でき、その後は同じ資格情報でログインできない

test('利用者はアカウントを削除でき、同じ資格情報ではログインできなくなる', async ({ page, browser, baseURL }) => {
  const user = await createApprovedUser(browser, baseURL, 'delete')
  await loginThroughForm(page, user)

  // 削除されることを確かめるため、記録と身体測定を作っておく
  const bench = await findExerciseId(page, 'ベンチプレス')
  await api(page, 'POST', '/training-sessions', {
    trainingDate: formatLocalDate(new Date()),
    exercises: [{ exerciseId: bench, displayOrder: 1, sets: [{ reps: 8, weightKg: 40 }] }],
  })
  await api(page, 'POST', '/body-measurements', { measurementTypeCode: 'weight_kg', measuredAt: new Date().toISOString(), value: 70 })

  await page.goto('/account')
  await page.getByRole('tab', { name: '安全' }).click()
  const deleteForm = page.getByRole('form', { name: 'アカウントを削除' })
  const deleteButton = deleteForm.getByRole('button', { name: 'アカウントを削除', exact: true })

  // パスワードと確認チェックがそろうまで削除できない
  await deleteForm.getByLabel('現在のパスワード（本人確認）').fill(user.password)
  await expect(deleteButton).toBeDisabled()
  await deleteForm.getByRole('checkbox').check()
  await expect(deleteButton).toBeEnabled()
  await deleteButton.click()

  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'ログインしてください' })).toBeVisible()
  await expect(page.locator('header').getByText(user.displayName)).toHaveCount(0)

  // 同じユーザー名とパスワードではログインできない
  await page.goto('/account')
  await page.getByLabel('ユーザー名').fill(user.username)
  await page.getByLabel('パスワード').fill(user.password)
  await page.getByRole('button', { name: 'ログイン', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('ユーザー名またはパスワードが正しくありません。')
  await expect(page).toHaveURL(/\/account$/)
})

test('管理者アカウントは削除できない', async ({ page }) => {
  await loginThroughForm(page, { username: adminUsername, password: adminPassword })
  await page.goto('/account')
  await page.getByRole('tab', { name: '安全' }).click()

  const deleteForm = page.getByRole('form', { name: 'アカウントを削除' })
  await deleteForm.getByLabel('現在のパスワード（本人確認）').fill(adminPassword)
  await deleteForm.getByRole('checkbox').check()
  await deleteForm.getByRole('button', { name: 'アカウントを削除', exact: true }).click()

  await expect(deleteForm.getByRole('alert')).toHaveText('管理者アカウントは削除できません。')
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.locator('header').getByText(adminUsername)).toBeVisible()
})
