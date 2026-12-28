import { expect, test } from '@playwright/test'
import { api, createApprovedUser, loginThroughForm } from './helpers'

// 開発サーバーでは Service Worker を使わないため、ここでは送信待ちと再送だけを確かめる
test('圏外で保存した記録が、復帰後に1回だけ保存される', async ({ browser, page, context, baseURL }) => {
  const user = await createApprovedUser(browser, baseURL, 'offline')
  await loginThroughForm(page, user)
  await api(page, 'POST', '/body-measurements', { measurementTypeCode: 'weight_kg', measuredAt: new Date().toISOString(), value: 70 })

  await page.goto('/record?mode=create')
  await page.getByRole('button', { name: /追加/ }).first().click()
  await context.setOffline(true)
  await page.getByRole('button', { name: '実行開始' }).click()
  await page.getByRole('button', { name: '完了して記録' }).click()
  await expect(page.getByText('送信待ちの記録 1件')).toBeVisible({ timeout: 15_000 })

  await context.setOffline(false)
  await expect(page.getByText('送信待ちの記録を保存しました')).toBeVisible({ timeout: 45_000 })
  const saved = await api(page, 'GET', '/training-sessions?page=0&size=10')
  expect(saved.totalElements).toBe(1)
})
