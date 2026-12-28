import { expect, test } from '@playwright/test'
import { createApprovedUser, loginThroughForm } from './helpers'

// 身体測定の一覧から測定値を修正し、保存後に一覧とグラフへ反映されることを確認する

test('体重の登録値を「編集」で直して保存すると一覧とグラフに反映される', async ({ page, browser, baseURL }) => {
  const user = await createApprovedUser(browser, baseURL, 'body-edit')
  await loginThroughForm(page, user)

  await page.goto('/body')
  const addForm = page.getByRole('form', { name: '身体測定を登録' })
  await addForm.getByLabel('体重(kg)').fill('70.2')
  await addForm.getByRole('button', { name: '保存' }).click()
  await expect(addForm.getByRole('status')).toHaveText('保存しました')

  await page.getByRole('tab', { name: '表示' }).click()
  const row = page.getByRole('listitem').filter({ hasText: /体重\s*70\.2/ })
  await expect(row).toHaveCount(1)
  await row.getByRole('button', { name: '編集' }).click()

  const editForm = page.getByRole('form', { name: '測定値の修正' })
  await expect(editForm.getByLabel('体重(kg)')).toHaveValue('70.2')
  await editForm.getByLabel('体重(kg)').fill('68.4')
  await editForm.getByRole('button', { name: '保存' }).click()

  await expect(page.getByText('測定値を修正しました')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: /体重\s*68\.4/ })).toHaveCount(1)
  await expect(page.getByRole('listitem').filter({ hasText: /体重\s*70\.2/ })).toHaveCount(0)
  // 修正は同じ測定IDの更新なので、一覧の行は増えない
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await page.getByRole('tab', { name: '推移' }).click()
  await expect(page.getByRole('figure', { name: '体重の推移グラフ' })).toContainText('最新 68.4 kg')
})
