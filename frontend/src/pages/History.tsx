import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from 'react-router-dom'
import type { PersonalBest } from '../utils/personalBest'
import { listRecordPage, deleteRecord, RecordFilter, RecordItem } from '../api/records'
import { searchExercises, Exercise } from '../api/exercises'
import { ui } from '../styles/ui'
import { useConfirm } from '../components/ConfirmDialog'
import { ExerciseSummaryList, formatRecordDate, GroupTags, SummaryTiles } from '../components/record/RecordSummaryView'
import { bestsOfSets } from '../utils/personalBest'
import { EmptyNote, PageContainer, PageHeader } from '../components/Layout'
import { summarizeRecord } from '../utils/recordSummary'

const pageSize = 20

// 1件分の記録。記録詳細と同じ部品（部位のタグ、3つのまとめ）を使い、セットは種目ごとに短くまとめる。
// 一覧が縦に長くならないように折りたためる。見出しのどこを押しても開閉し、閉じている間は部位と件数だけを出す
function RecordCard({ record, open, onToggle, onDelete }: { record: RecordItem; open: boolean; onToggle: () => void; onDelete: () => void }): JSX.Element {
  const summary = summarizeRecord(record)
  const date = formatRecordDate(record.date)
  const bodyId = `record-body-${record.id}`
  return (
    <article className={`${ui.card} !p-4 space-y-3`} aria-label={`${date}の記録`}>
      <div className="relative space-y-2">
        <h3 className="text-base font-semibold text-gray-100 sm:text-lg">
          <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}
            className="flex w-full items-center justify-between gap-2 rounded-md text-left after:absolute after:inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300">
            <time dateTime={record.date}>{date}</time>
            <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-5 w-5 shrink-0 text-gray-300 ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 8l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <GroupTags groups={summary.groups} />
          {!open && <span className="ml-auto text-sm text-gray-300">{summary.exerciseCount}種目・{summary.setCount}セット</span>}
        </div>
      </div>
      <div id={bodyId} hidden={!open} className="space-y-3">
        <SummaryTiles summary={summary} volumeKg={bestsOfSets(record.sets).volumeKg} />
        <ExerciseSummaryList sets={record.sets} />
        <div className="flex justify-end gap-1.5">
          <Link to={`/history/${record.id}`} className={`${ui.btnPrimary} ${ui.btnSmall}`}>詳細</Link>
          <button type="button" onClick={onDelete} className={`${ui.btnDanger} ${ui.btnSmall}`}>削除</button>
        </div>
      </div>
    </article>
  )
}

export default function History(): JSX.Element {
  // 記録を保存した直後だけ、記録画面から自己ベストが渡される
  const personalBests = (useLocation().state as { personalBests?: PersonalBest[] } | null)?.personalBests || []
  const [items, setItems] = useState<RecordItem[]>([])
  // 開閉を切り替えた記録。何もしていなければ、いちばん新しい1件だけを開く
  const [openState, setOpenState] = useState<Record<string, boolean>>({})
  const [exercises, setExercises] = useState<Exercise[]>([])
  const [filter, setFilter] = useState<RecordFilter>({ from: '', to: '', exerciseId: '' })
  const [page, setPage] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [totalElements, setTotalElements] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 条件を変えたあとに届いた古い応答を捨てるための番号
  const generation = useRef(0)

  useEffect(() => {
    searchExercises().then(setExercises).catch((err) => setError(err.message || '失敗'))
  }, [])

  // 条件が変わったら先頭ページから読み直す
  useEffect(() => {
    const current = ++generation.current
    setItems([])
    setPage(0)
    setTotalPages(0)
    setTotalElements(0)
    setError(null)
    if (filter.from && filter.to && filter.from > filter.to) {
      setLoading(false)
      setError('開始日は終了日以前の日付を指定してください')
      return
    }
    setLoading(true)
    listRecordPage(filter, 0, pageSize)
      .then((result) => {
        if (current !== generation.current) return
        setItems(result.items)
        setPage(result.page)
        setTotalPages(result.totalPages)
        setTotalElements(result.totalElements)
      })
      .catch((err) => { if (current === generation.current) setError(err.message || '失敗') })
      .finally(() => { if (current === generation.current) setLoading(false) })
  }, [filter])

  async function loadMore() {
    const current = generation.current
    setLoadingMore(true)
    setError(null)
    try {
      const result = await listRecordPage(filter, page + 1, pageSize)
      if (current !== generation.current) return
      setItems((s) => [...s, ...result.items])
      setPage(result.page)
      setTotalPages(result.totalPages)
      setTotalElements(result.totalElements)
    } catch (err: any) {
      if (current === generation.current) setError(err.message || '失敗')
    } finally {
      if (current === generation.current) setLoadingMore(false)
    }
  }

  const { confirm, dialog } = useConfirm()

  async function handleDelete(id: string) {
    if (!await confirm({ message: 'この記録を削除しますか？元に戻せません。', actionLabel: '削除する' })) return
    try {
      await deleteRecord(id)
    } catch (err) {
      setError('削除に失敗しました')
      return
    }
    // 削除で後ろのページの位置がずれるため、先頭ページから読み直す
    const current = ++generation.current
    setLoading(true)
    try {
      const result = await listRecordPage(filter, 0, pageSize)
      if (current !== generation.current) return
      setItems(result.items)
      setPage(result.page)
      setTotalPages(result.totalPages)
      setTotalElements(result.totalElements)
    } catch (err: any) {
      if (current === generation.current) setError(err.message || '失敗')
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }

  return (
    <PageContainer>
      <PageHeader title="履歴" />
      {personalBests.length > 0 && (
        <div role="status" className="mb-4 rounded-2xl bg-amber-400/15 p-4 ring-1 ring-amber-300/50">
          <p className="font-semibold text-amber-200">自己ベストを更新しました</p>
          <ul className="mt-1 text-gray-100">
            {personalBests.map((best) => <li key={`${best.exerciseName}-${best.label}`}>{best.exerciseName}：{best.label} {best.value.toLocaleString('ja-JP')}kg</li>)}
          </ul>
        </div>
      )}
      <div className="space-y-4">
        <div className={`${ui.card} !p-4 grid gap-3 sm:grid-cols-3`}>
          <div>
            <label htmlFor="history-from" className={ui.label}>開始日</label>
            <input id="history-from" type="date" value={filter.from} onChange={(e) => setFilter({ ...filter, from: e.target.value })} className={ui.input} />
          </div>
          <div>
            <label htmlFor="history-to" className={ui.label}>終了日</label>
            <input id="history-to" type="date" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} className={ui.input} />
          </div>
          <div>
            <label htmlFor="history-exercise" className={ui.label}>種目</label>
            <select id="history-exercise" value={filter.exerciseId} onChange={(e) => setFilter({ ...filter, exerciseId: e.target.value })} className={ui.input}>
              <option value="">すべての種目</option>
              {exercises.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </div>
        </div>
        {loading && <div>読み込み中...</div>}
        {error && <div role="alert" className={ui.error}>{error}</div>}
        {!loading && items.length === 0 && !error && <EmptyNote>記録がありません。</EmptyNote>}

        {!loading && items.length > 0 && (
          <>
            <ul className="space-y-4" aria-label="記録一覧">
              {items.map((it, index) => {
                const open = openState[it.id] ?? index === 0
                return (
                  <li key={it.id}>
                    <RecordCard record={it} open={open} onToggle={() => setOpenState((s) => ({ ...s, [it.id]: !open }))} onDelete={() => handleDelete(it.id)} />
                  </li>
                )
              })}
            </ul>

            <div className="flex items-center justify-between gap-3">
              <div className={ui.muted}>合計 {totalElements} 件（{items.length} 件表示中）</div>
              {page + 1 < totalPages && (
                <button type="button" disabled={loadingMore} onClick={loadMore} className={`${ui.btnSecondary} ${ui.btnSmall}`}>
                  {loadingMore ? '読み込み中...' : 'さらに表示'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
      {dialog}
    </PageContainer>
  );
}
