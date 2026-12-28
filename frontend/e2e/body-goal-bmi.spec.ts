import { expect, test } from '@playwright/test'
import { createApprovedUser, loginThroughForm } from './helpers'

// 身長（身体測定画面）と目標体重（アカウント画面）を登録すると、身体測定画面にBMIと目標までの差が出る

test('身長と目標体重を登録すると、身体測定画面にBMIと目標までの差が出る', async ({ page, browser, baseURL }) => {
  const user = await createApprovedUser(browser, baseURL, 'goal')
  await loginThroughForm(page, user)

  // 体重 72.0kg
  await page.goto('/body')
  const addForm = page.getByRole('form', { name: '身体測定を登録' })
  await addForm.getByLabel('体重(kg)').fill('72')
  await addForm.getByRole('button', { name: '保存' }).click()
  await expect(addForm.getByRole('status')).toHaveText('保存しました')

  // 身長 170.0cm は身体測定画面の「身長」で登録する（アカウントに保存され、BMIの計算に使われる）
  const height = page.getByRole('region', { name: '身長' })
  await height.getByLabel('身長(cm)').fill('170')
  await height.getByRole('button', { name: '登録', exact: true }).click()
  await expect(height.getByRole('status')).toHaveText('身長を登録しました')

  // 目標体重 65.0kg はアカウント画面で登録する
  await page.goto('/account')
  const targetForm = page.getByRole('form', { name: '目標体重' })
  await targetForm.getByLabel('目標体重(kg)').fill('65')
  await targetForm.getByRole('button', { name: '登録', exact: true }).click()
  await expect(targetForm.getByRole('status')).toHaveText('目標体重を登録しました')

  // 身体測定画面: BMI = 72 ÷ 1.70² = 24.9、目標まで 72 − 65 = 7.0kg
  await page.goto('/body')
  await page.getByRole('tab', { name: '表示' }).click()
  const goal = page.getByRole('region', { name: 'BMI・目標体重' })
  await expect(goal).toContainText(/BMI\s*24\.9/)
  await expect(goal).toContainText(/目標体重\s*65\s*kg/)
  await expect(goal).toContainText('目標まであと7.0kg')
})
