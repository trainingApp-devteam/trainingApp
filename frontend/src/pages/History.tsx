import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from 'react-router-dom'
import type { PersonalBest } from '../utils/personalBest'
import { listRecordPage, deleteRecord, RecordFilter, RecordItem, SetItem } from '../api/records'
import { searchExercises, Exercise } from '../api/exercises'
import { ui } from '../styles/ui'

const pageSize = 20

export default function History(): JSX.Element {
  // 記録を保存した直後だけ、記録画面から自己ベストが渡される
  const personalBests = (useLocation().state as { personalBests?: PersonalBest[] } | null)?.personalBests || []
  const [items, setItems] = useState<RecordItem[]>([])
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
  const exMap = Object.fromEntries(exercises.map((e) => [e.id, e.name]))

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

  async function handleDelete(id: string) {
    if (!confirm('削除してもよいですか？')) return
    try {
      await deleteRecord(id)
    } catch (err) {
      alert('削除に失敗しました')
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

  function renderSet(s: SetItem) {
    if (s.type === 'reps') return `${s.reps}回${s.weight ? ` × ${s.weight}kg` : ''}`
    return `${s.timeSeconds}秒${s.weight ? ` × ${s.weight}kg` : ''}`
  }

  return (
    <div className="container mx-auto px-4 py-10">
      <h2 className="text-2xl font-semibold mb-4">履歴</h2>
      {personalBests.length > 0 && (
        <div role="status" className="mb-4 rounded-2xl bg-amber-400/15 p-4 ring-1 ring-amber-300/50">
          <p className="font-semibold text-amber-200">自己ベストを更新しました</p>
          <ul className="mt-1 text-gray-100">
            {personalBests.map((best) => <li key={`${best.exerciseName}-${best.label}`}>{best.exerciseName}：{best.label} {best.value.toLocaleString('ja-JP')}kg</li>)}
          </ul>
        </div>
      )}
      <div className="p-6 bg-white/5 rounded-lg">
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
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
        {error && <div role="alert" className="mb-3 text-red-400">{error}</div>}
        {!loading && items.length === 0 && !error && <div>記録がありません。</div>}

        {!loading && items.length > 0 && (
          <>
            <ul className="space-y-3">
              {items.map((it) => (
                <li key={it.id} className="flex items-center justify-between bg-gray-800/40 p-3 rounded">
                  <div>
                    <div className="font-medium"><Link className="underline" to={`/history/${it.id}`}>{it.date} — {exMap[it.exerciseId] || it.exerciseId}</Link></div>
                    <div className="text-sm text-gray-300">{it.sets.map((s) => renderSet(s)).join(' | ')}</div>
                    {it.sets.some((s) => s.estimatedCaloriesKcal !== undefined) && <div className="text-sm text-gray-400">推定消費カロリー: {Math.round(it.sets.reduce((sum, s) => sum + (s.estimatedCaloriesKcal ?? 0), 0) * 100) / 100} kcal（推定値）</div>}
                  </div>
                  <div className="flex gap-2">
                    <Link to={`/history/${it.id}`} className="px-3 py-1 rounded bg-blue-600">詳細</Link>
                    <button onClick={() => handleDelete(it.id)} className="px-3 py-1 rounded bg-red-700">削除</button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-4 flex items-center justify-between">
              <div className="text-sm text-gray-300">合計 {totalElements} 件（{items.length} 件表示中）</div>
              {page + 1 < totalPages && (
                <button type="button" disabled={loadingMore} onClick={loadMore} className={`${ui.btnSecondary} ${ui.btnSmall}`}>
                  {loadingMore ? '読み込み中...' : 'さらに表示'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
