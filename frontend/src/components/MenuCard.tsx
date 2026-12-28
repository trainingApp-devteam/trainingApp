import React, { useState } from 'react'
import type { Routine } from '../api/routines'
import { ui } from '../styles/ui'
import { CollapseButton } from './Layout'
import { ExerciseSummaryList, groupByExercise } from './record/RecordSummaryView'

// メニューのセットを取り込んで、すぐに実行を始める記録画面のURL
export function recordFromMenuPath(menuId: string): string {
  return `/record?menuId=${encodeURIComponent(menuId)}&autoStart=1`
}

// カードの「記録開始」（メニュー管理・メニュー選択で同じ見た目と言葉にする）
export function StartRecordButton({ menu, onClick }: { menu: Routine; onClick: () => void }): JSX.Element {
  return (
    <button type="button" onClick={onClick} disabled={menu.exercises.length === 0} className={`${ui.btnPrimary} ${ui.btnSmall}`}>記録開始</button>
  )
}

// 保存済みメニュー1件（メニュー管理・メニュー選択）。履歴の記録と同じように折りたためる。
// 閉じていても始められるように「記録開始」(start)は常に出し、ほかの操作(children)は開いた中に置く
export default function MenuCard({ menu, defaultOpen = false, start, children }: {
  menu: Routine
  defaultOpen?: boolean
  start?: React.ReactNode
  children?: React.ReactNode
}): JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  const bodyId = `menu-body-${menu.id}`
  const exerciseCount = groupByExercise(menu.exercises).length
  return (
    <article className={`${ui.card} !p-4 space-y-3`} aria-label={menu.name}>
      <div className="relative space-y-2">
        <h3 className="text-base font-semibold text-gray-100 sm:text-lg">
          <CollapseButton open={open} controls={bodyId} onToggle={() => setOpen((v) => !v)}>
            <span className="min-w-0 break-words">{menu.name}</span>
          </CollapseButton>
        </h3>
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-gray-300">{exerciseCount}種目・{menu.exercises.length}セット</span>
          {/* 見出しの「押すと開閉」の範囲より手前に置く */}
          {start && <span className="relative z-10 shrink-0">{start}</span>}
        </div>
      </div>
      <div id={bodyId} hidden={!open} className="space-y-3">
        {menu.exercises.length === 0
          ? <p className={ui.muted}>種目なし</p>
          : <ExerciseSummaryList sets={menu.exercises} />}
        {children && <div className="flex justify-end gap-1.5">{children}</div>}
      </div>
    </article>
  )
}
