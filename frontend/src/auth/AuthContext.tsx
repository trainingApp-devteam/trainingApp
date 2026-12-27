import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Account } from '../api/auth'
import { onAuthChanged } from '../api/authEvents'
import { isAuthError } from '../api/errors'
import { forgetAccount, loadAccount, rememberAccount, wipeDevice } from '../offline/session'
import { createSessionCheck } from './sessionCheck'

// unreachable はサーバーが答えられず、端末の控えも無い状態。ログインしていないとは判断しない
export type AuthStatus = 'loading' | 'authenticated' | 'anonymous' | 'unreachable'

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
    const check = createSessionCheck({
      onAccount(current) {
        settled = true
        apply(current)
        if (current) void rememberAccount(current)
      },
      async onRejected(error) {
        if (isAuthError(error)) {
          settled = true
          await forgetAccount()
          apply(null)
        } else {
          const saved = await loadAccount()
          settled = true
          apply(saved ?? null)
        }
      },
      async onUnavailable(isStale) {
        // 通信できないだけなら、控えがあればログインしたまま使う
        const saved = await loadAccount()
        if (!active || isStale()) return false
        settled = true
        if (saved) {
          apply(saved)
          return false
        }
        setStatus('unreachable')
        return true
      },
    })
    // 起動待ちや圏外でもすぐ使えるよう、控えがあれば先に出す
    loadAccount().then((saved) => { if (saved && !settled) apply(saved) })
    check.run()
    window.addEventListener('online', check.retryNow)
    const unsubscribe = onAuthChanged((changed) => {
      if (changed === undefined) return check.run()
      check.cancel()
      settled = true
      apply(changed)
      // null はログアウトと利用者の削除。端末のデータをすべて消す
      if (changed) void rememberAccount(changed)
      else void wipeDevice()
    })
    return () => {
      active = false
      check.cancel()
      window.removeEventListener('online', check.retryNow)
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