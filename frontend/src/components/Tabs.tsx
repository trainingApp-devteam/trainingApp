import React from 'react'

export interface TabItem<T extends string> {
  value: T
  label: string
}

// 1画面を分けて見るタブ。見た目は期間の切り替え（PeriodSelect）にそろえる。
// 中身は TabPanel に入れる。左右の矢印キーと Home/End でも切り替えられる
export function Tabs<T extends string>({ idPrefix, label, items, value, onChange }: { idPrefix: string; label: string; items: Array<TabItem<T>>; value: T; onChange: (value: T) => void }): JSX.Element {
  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const index = items.findIndex((item) => item.value === value)
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1 + items.length, Home: 0, End: items.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const item = items[next % items.length]
    onChange(item.value)
    document.getElementById(`${idPrefix}-tab-${item.value}`)?.focus()
  }

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 rounded-lg bg-black/30 p-1 ring-1 ring-white/10">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${item.value}`}
          aria-controls={`${idPrefix}-panel-${item.value}`}
          aria-selected={value === item.value}
          tabIndex={value === item.value ? 0 : -1}
          onClick={() => onChange(item.value)}
          className={`flex-1 whitespace-nowrap rounded-md px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 ${value === item.value ? 'bg-indigo-600 font-semibold text-white' : 'text-gray-200 hover:bg-white/10'}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

// タブの中身。選んでいないタブも描いたまま隠し、切り替えても選んだ条件が残るようにする
export function TabPanel({ idPrefix, value, active, children }: { idPrefix: string; value: string; active: boolean; children: React.ReactNode }): JSX.Element {
  return (
    <div role="tabpanel" id={`${idPrefix}-panel-${value}`} aria-labelledby={`${idPrefix}-tab-${value}`} hidden={!active} className="space-y-4">
      {children}
    </div>
  )
}
