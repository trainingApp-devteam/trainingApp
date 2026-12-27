import React from 'react'
import { ui } from '../styles/ui'

// 全画面で共通の枠組み。幅・見出し・区画・まとめの数字の形をここでそろえる

// 画面の外枠。上の余白は main 側にあるため、左右と下だけを取る
export function PageContainer({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="container mx-auto max-w-2xl px-4 pb-6">{children}</div>
}

// 画面の見出し。右側に操作や入力欄を置ける
export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }): JSX.Element {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {children}
    </div>
  )
}

// 見出しの付いた区画。aside には件数や開閉ボタンを置く
export function SectionCard({ title, aside, children, className = '', label }: {
  title?: string
  aside?: React.ReactNode
  children: React.ReactNode
  className?: string
  // 見出し以外の名前で区画を呼びたいときの aria-label
  label?: string
}): JSX.Element {
  return (
    <section className={`${ui.card} !p-4 ${className}`} aria-label={label ?? title}>
      {title && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-gray-100">{title}</h3>
          {aside !== undefined && <div className="shrink-0 text-sm text-gray-300">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

// まとめの数字の枠。<dl> の中で使う
export function StatTile({ label, value, unit }: { label: string; value: string; unit?: string }): JSX.Element {
  return (
    <div className="min-w-0 rounded-2xl bg-white/5 px-2 py-2 ring-1 ring-white/10 min-[360px]:px-3">
      <dt className="text-xs font-medium text-gray-300">{label}</dt>
      <dd className="mt-0.5 text-lg font-bold min-[360px]:text-2xl text-white">{value}{unit && <span className="ml-0.5 text-sm font-medium text-gray-300">{unit}</span>}</dd>
    </div>
  )
}

// 画面の下に固定する操作の帯。スマホは下部タブの上、PCは画面の下端に固定し、スクロールせずに押せるようにする
export function ActionBar({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 rounded-2xl bg-gray-800 p-3 shadow-lg ring-1 ring-white/10 sm:bottom-3">
      {children}
    </div>
  )
}
