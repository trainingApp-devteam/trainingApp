import React, { useEffect, useRef, useState } from 'react'
import { ui } from '../styles/ui'

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'>

// パスワードの入力欄。右端の「表示／隠す」で入力内容を確かめられる。すべてのパスワード欄で使う
export default function PasswordInput(props: Props): JSX.Element {
  const [visible, setVisible] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  // 送信するときは伏せ字に戻す（ブラウザーのパスワード保存が働くようにする）
  useEffect(() => {
    const form = ref.current?.form
    if (!form) return
    const hide = () => setVisible(false)
    form.addEventListener('submit', hide)
    return () => form.removeEventListener('submit', hide)
  }, [])

  return (
    <div className="relative">
      <input
        {...props}
        ref={ref}
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={`${ui.input} pr-16`}
      />
      <button
        type="button"
        aria-label={visible ? '入力内容を隠す' : '入力内容を表示'}
        aria-controls={props.id}
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 rounded-r-md px-3 text-sm font-medium text-indigo-300 hover:text-indigo-200 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-300"
      >
        {visible ? '隠す' : '表示'}
      </button>
    </div>
  )
}
