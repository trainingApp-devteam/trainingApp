import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Account, getCurrentAccount } from '../api/auth'
import { onAuthChanged } from '../api/authEvents'
import { isAuthError } from '../api/errors'
import { forgetAccount, loadAccount, rememberAccount, wipeDevice } from '../offline/session'

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous'

type AuthValue = {
  status: AuthStatus
  account: Account | null
  // ログアウト成功後に、サーバーへ再問い合わせせず未ログイン状態へ切り替える
  clear: () => void
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }): JSX.Element {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [account, setAccount] = useState<Account | null>(null)

  const clear = useCallback(() => {
    setAccount(null)
    setStatus('anonymous')
  }, [])

  useEffect(() => {
    let active = true
    // サーバーの答えが出たら、端末の控えでは上書きしない
    let settled = false
    function apply(current: Account | null) {
      if (!active) return
      if (current) {
        setAccount(current)
        setStatus('authenticated')
      } else {
        setAccount(null)
        setStatus('anonymous')
      }
    }
    function refresh() {
      getCurrentAccount().then((current) => {
        settled = true
        apply(current)
        if (current) void rememberAccount(current)
      }).catch(async (error) => {
        if (isAuthError(error)) {
          settled = true
          await forgetAccount()
          apply(null)
        } else {
          // 通信できないだけなら、控えがあればログインしたまま使う
          const saved = await loadAccount()
          settled = true
          apply(saved ?? null)
        }
      })
    }
    // 起動待ちや圏外でもすぐ使えるよう、控えがあれば先に出す
    loadAccount().then((saved) => { if (saved && !settled) apply(saved) })
    refresh()
    const unsubscribe = onAuthChanged((changed) => {
      if (changed === undefined) return refresh()
      settled = true
      apply(changed)
      // null はログアウトと利用者の削除。端末のデータをすべて消す
      if (changed) void rememberAccount(changed)
      else void wipeDevice()
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])
  const value = useMemo(() => ({ status, account, clear }), [status, account, clear])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth は AuthProvider の内側で使用してください')
  return value
}