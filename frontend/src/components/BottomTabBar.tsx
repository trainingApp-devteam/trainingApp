import React from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { navItems } from './Header'

// スマホ幅だけに出す、画面下の主要画面へのタブ。残りの画面はヘッダーのハンバーガーメニューにある
export const tabItems = [{ to: '/', label: 'ホーム' }, ...navItems.filter((item) => item.tab)]

export default function BottomTabBar(): JSX.Element | null {
  const { account } = useAuth()
  if (!account) return null

  return (
    <>
      {/* 固定のタブが本文の末尾に重ならないための余白 */}
      <div aria-hidden="true" className="h-16 sm:hidden" />
      <nav aria-label="タブメニュー" className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-gray-800 pb-[env(safe-area-inset-bottom)] sm:hidden">
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${tabItems.length}, minmax(0, 1fr))` }}>
          {tabItems.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `block py-4 text-center text-sm hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-300 ${isActive ? 'bg-gray-700 font-semibold text-white' : 'text-gray-200'}`}
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}
