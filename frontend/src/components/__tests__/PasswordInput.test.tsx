import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PasswordInput from '../PasswordInput'

function renderForm() {
  render(
    <form onSubmit={(event) => event.preventDefault()}>
      <label htmlFor="pw">パスワード</label>
      <PasswordInput id="pw" />
      <button type="submit">送信</button>
    </form>,
  )
  return { user: userEvent.setup(), input: screen.getByLabelText('パスワード') }
}

describe('PasswordInput', () => {
  test('shows and hides what was typed', async () => {
    const { user, input } = renderForm()
    await user.type(input, 'secret-password')
    expect(input).toHaveAttribute('type', 'password')

    await user.click(screen.getByRole('button', { name: '入力内容を表示' }))
    expect(input).toHaveAttribute('type', 'text')
    expect(input).toHaveValue('secret-password')

    await user.click(screen.getByRole('button', { name: '入力内容を隠す' }))
    expect(input).toHaveAttribute('type', 'password')
  })

  test('hides the value again when the form is submitted', async () => {
    const { user, input } = renderForm()
    await user.click(screen.getByRole('button', { name: '入力内容を表示' }))

    await user.click(screen.getByRole('button', { name: '送信' }))

    expect(input).toHaveAttribute('type', 'password')
  })
})
