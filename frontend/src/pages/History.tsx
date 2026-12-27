import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation } from 'react-router-dom'
import type { PersonalBest } from '../utils/personalBest'
import { listRecordPage, deleteRecord, RecordFilter, RecordItem, SetItem } from '../api/records'
import { searchExercises, Exercise } from '../api/exercises'
import { ui } from '../styles/ui'
import { SET_KIND_LABELS } from '../components/record/recordUtils'
import { formatRecordDate, groupByExercise, GroupTags, SummaryTiles } from '../components/record/RecordSummaryView'
import { bestsOfSets } from '../utils/personalBest'
import { PageContainer, PageHeader } from '../components/Layout'
import { summarizeRecord } from '../utils/recordSummary'

const pageSize = 20

function setLabel(set: SetItem): string {
  const amount = set.type === 'reps' ? `${set.reps}回` : `${set.timeSeconds}秒`
  return set.weight ? `${set.weight}kg × ${amount}` : amount
}

// 1件分の記録。記録詳細と同じ部品（部位のタグ、3つのまとめ）を使い、セットは種目ごとに短くまとめる
function RecordCard({ record, onDelete }: { record: RecordItem; onDelete: () => void }): JSX.Element {
  const summary = summarizeRecord(record)
  const date = formatRecordDate(record.date)
  return (
    <article className={`${ui.card} !p-4 space-y-3`} aria-label={`${date}の記録`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="whitespace-nowrap text-base font-semibold text-gray-100 sm:text-lg">
          <Link className="hover:underline" to={`/history/${record.id}`}><time dateTime={record.date}>{date}</time></Link>
        </h3>
        <div className="ml-auto flex shrink-0 gap-1.5">
          <Link to={`/history/${record.id}`} className={`${ui.btnPrimary} ${ui.btnSmall}`}>詳細</Link>
          <button type="button" onClick={onDelete} className={`${ui.btnDanger} ${ui.btnSmall}`}>削除</button>
        </div>
      </div>
      <GroupTags groups={summary.groups} />
      <SummaryTiles summary={summary} volumeKg={bestsOfSets(record.sets).volumeKg} />
      <div className="divide-y divide-white/10 border-t border-white/10">
        {groupByExercise(record.sets).map((block) => (
          <div key={`${block.key}-${block.sets[0].index}`} className="pt-2 [&:not(:last-child)]:pb-2">
            <div className="flex items-baseline justify-between gap-3">
              <h4 className="font-semibold text-gray-100">{block.name}</h4>
              <span className="shrink-0 text-sm text-gray-300">{block.sets.length}セット</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {block.sets.map(({ set, index }) => (
                <span key={index} className="rounded-md bg-black/20 px-2 py-0.5 text-sm tabular-nums text-gray-100 ring-1 ring-white/10">
                  {set.kind && <span className="mr-1 text-xs text-amber-200">{SET_KIND_LABELS[set.kind]}</span>}
                  {setLabel(set)}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </article>
  )
}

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
        {!loading && items.length === 0 && !error && <div className={`${ui.panel} text-gray-200`}>記録がありません。</div>}

        {!loading && items.length > 0 && (
          <>
            <ul className="space-y-4" aria-label="記録一覧">
              {items.map((it) => (
                <li key={it.id}><RecordCard record={it} onDelete={() => handleDelete(it.id)} /></li>
              ))}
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
    </PageContainer>
  );
}
