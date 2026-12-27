import React from 'react'

// サーバーが答えられないあいだの表示。ログインのフォームは出さず、つながるのを待つ
export default function ConnectingNotice(): JSX.Element {
  return (
    <p role="status" className="text-gray-300">
      サーバーに接続しています。更新や起動の直後は、1分ほどかかることがあります。
    </p>
  )
}
