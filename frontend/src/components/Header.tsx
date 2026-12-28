import React, { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { logout } from '../api/auth'
import { useAuth } from '../auth/AuthContext'
import { getOutboxState } from '../offline/outbox'
import { APP_COMMIT, APP_VERSION } from '../utils/buildInfo'
import { useConfirm } from './ConfirmDialog'

// tab が true の項目は、スマホ幅では下部タブバー（BottomTabBar）に出すので、ログイン中のメニューからは外す。
// phoneOnly が true の項目は、スマホ幅だけメニューに出す（PC幅ではヘッダーのログイン名から開く。スマホ幅はログイン名が省略されて押しにくいため）
export const navItems = [
  { to: '/record', label: '記録', tab: true, phoneOnly: false },
  { to: '/history', label: '履歴', tab: true, phoneOnly: false },
  { to: '/menu', label: 'トレーニングメニュー', tab: false, phoneOnly: false },
  { to: '/progress', label: '推移', tab: true, phoneOnly: false },
  { to: '/body', label: '身体測定', tab: false, phoneOnly: false },
  { to: '/account', label: 'アカウント', tab: false, phoneOnly: true },
]

// 管理画面への入口。ADMIN のときだけメニューに出す（画面側の出し分け。権限はサーバーでも検査する）
export const adminNavItem = { to: '/admin', label: '管理', tab: false, phoneOnly: false }

export default function Header(): JSX.Element {
  const [open, setOpen] = useState(false)
  const { status, account, clear } = useAuth()
  const [loggingOut, setLoggingOut] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => { setOpen(false) }, [location.pathname])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (event.target instanceof Node && containerRef.current && !containerRef.current.contains(event.target)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const { confirm, dialog } = useConfirm()

  async function signOut() {
    const pending = getOutboxState().items.length
    if (pending > 0 && !await confirm({ message: `送信待ちの記録が${pending}件あります。ログアウトすると消えます。ログアウトしますか？`, actionLabel: 'ログアウトする' })) return
    setLoggingOut(true)
    try {
      await logout()
      clear()
      navigate('/account')
    } catch {
      // ログアウトに失敗した場合はログイン状態のまま表示し、再度の操作を可能にする
    } finally {
      setLoggingOut(false)
    }
  }

  const accountName = account ? account.displayName || account.username : ''

  return (
    <header className="w-full bg-gray-800 text-white shadow-sm">
      <div className="container mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex shrink-0 flex-col leading-tight">
          <Link to="/" className="flex shrink-0 items-center gap-2 text-xl font-bold">
            <img src={`${import.meta.env.BASE_URL}otter.svg`} alt="" width={36} height={36} className="h-9 w-9" />
            TrainingApp
          </Link>
          {/* ロゴの幅（36px + 余白8px）に合わせて名前の下にそろえ、スマホの横幅を広げない */}
          <span className="pl-11 text-[0.65rem] text-gray-300" title={APP_COMMIT ? `版 ${APP_VERSION}（commit ${APP_COMMIT}）` : `版 ${APP_VERSION}`}>v{APP_VERSION}</span>
        </div>
        <div className="flex min-w-0 items-center gap-3">
          {account ? (
            <>
              {/* アカウント画面へは、メニューではなくログイン名から行く */}
              <Link
                to="/account"
                aria-current={location.pathname === '/account' ? 'page' : undefined}
                className="min-w-0 max-w-[9rem] truncate rounded text-sm text-gray-100 underline decoration-white/30 underline-offset-4 hover:decoration-white focus:outline-none focus:ring-2 focus:ring-indigo-300 sm:max-w-[14rem]"
                title={`アカウント（${account.username}${account.role === 'ADMIN' ? '・管理者' : ''}）`}
              >
                <span className="sr-only">アカウント: </span>{accountName}
              </Link>
              <button
                type="button"
                onClick={signOut}
                disabled={loggingOut}
                className="shrink-0 rounded bg-red-700 px-3 py-1.5 text-sm hover:bg-red-800 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-red-300"
              >
                ログアウト
              </button>
            </>
          ) : status === 'anonymous' && location.pathname !== '/account' ? (
            <Link to="/account" className="shrink-0 rounded bg-indigo-600 px-3 py-1.5 text-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-300">
              ログイン
            </Link>
          ) : null}
          <div ref={containerRef} className="relative shrink-0">
            <button
              ref={buttonRef}
              type="button"
              aria-label="メニュー"
              aria-haspopup="true"
              aria-expanded={open}
              aria-controls="global-menu"
              onClick={() => setOpen((value) => !value)}
              className="flex h-10 w-10 flex-col items-center justify-center gap-1.5 rounded bg-gray-700 hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <span aria-hidden="true" className={`block h-0.5 w-5 bg-white transition-transform ${open ? 'translate-y-2 rotate-45' : ''}`} />
              <span aria-hidden="true" className={`block h-0.5 w-5 bg-white transition-opacity ${open ? 'opacity-0' : ''}`} />
              <span aria-hidden="true" className={`block h-0.5 w-5 bg-white transition-transform ${open ? '-translate-y-2 -rotate-45' : ''}`} />
            </button>
            {open && (
              <nav id="global-menu" aria-label="メインメニュー" className="absolute right-0 z-20 mt-2 w-56 rounded-lg bg-gray-800 p-2 shadow-xl ring-1 ring-white/10">
                <ul>
                  {(account?.role === 'ADMIN' ? [...navItems, adminNavItem] : navItems).map((item) => (
                    <li key={item.to} className={item.phoneOnly ? 'sm:hidden' : item.tab && account ? 'hidden sm:block' : undefined}>
                      <NavLink
                        to={item.to}
                        className={({ isActive }) => `block rounded px-3 py-2 hover:bg-gray-700 ${isActive ? 'bg-gray-700 font-semibold' : ''}`}
                      >
                        {item.label}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </div>
        </div>
      </div>
      {dialog}
    </header>
  )
}