import React from 'react'
import type { Routine } from '../api/routines'
import { ui } from '../styles/ui'
import { ExerciseSummaryList } from './record/RecordSummaryView'

// 保存済みメニュー1件。履歴の記録と同じ形で、操作は見出しの右に置く（メニュー管理・メニュー選択）
export default function MenuCard({ menu, children }: { menu: Routine; children: React.ReactNode }): JSX.Element {
  return (
    <article className={`${ui.card} !p-4 space-y-3`} aria-label={menu.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words text-base font-semibold text-gray-100 sm:text-lg">{menu.name}</h3>
        <div className="ml-auto flex shrink-0 gap-1.5">{children}</div>
      </div>
      {menu.exercises.length === 0
        ? <p className={ui.muted}>種目なし</p>
        : <ExerciseSummaryList sets={menu.exercises} />}
    </article>
  )
}
