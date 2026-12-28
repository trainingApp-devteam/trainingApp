import React, { useEffect, useState } from "react";
import { useNavigate } from 'react-router-dom'
import { recordTypeOf, searchExercises } from '../api/exercises'
import type { Exercise } from '../api/exercises'
import { deleteRoutine, listRoutines, Routine, RoutineExercise, saveRoutine } from '../api/routines'
import { ui } from '../styles/ui'
import { useConfirm } from '../components/ConfirmDialog'
import { ActionBar, EmptyNote, PageContainer, PageHeader, RowButtons, SectionCard, UnitInput } from '../components/Layout'
import MenuCard, { recordFromMenuPath, StartRecordButton } from '../components/MenuCard'

type MenuExercise = RoutineExercise
type MenuItem = Routine

const DEFAULT_REPS = 8
const DEFAULT_SECONDS = 60

export default function Menu(): JSX.Element {
  const [items, setItems] = useState<MenuItem[]>([])
  const [editing, setEditing] = useState<MenuItem | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [exercises, setExercises] = useState<MenuExercise[]>([])
  const [catalog, setCatalog] = useState<Exercise[]>([])
  const [group, setGroup] = useState('')
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    listRoutines().then(setItems).catch((e) => setError(e instanceof Error ? e.message : 'トレーニングメニューを取得できませんでした'))
  }, [])

  useEffect(() => {
    searchExercises().then((exs) => {
      setCatalog(exs)
      const first = exs.map((e) => e.group).filter((g): g is string => Boolean(g)).sort()[0]
      setGroup(first || '')
    }).catch(() => setCatalog([]))
  }, [])

  const groups = [...new Set(catalog.map((e) => e.group).filter((g): g is string => Boolean(g)))].sort()
  const candidates = catalog.filter((e) => !group || e.group === group)

  function openForm(it: MenuItem | null) {
    setEditing(it)
    setName(it?.name || '')
    setExercises(it?.exercises || [])
    setError(null)
    setIsFormOpen(true)
  }

  function closeForm() {
    setEditing(null); setName(''); setExercises([]); setIsFormOpen(false)
  }

  // 種目を選んだら既定値のまま追加し、回数・時間・負荷は一覧の行で直す
  function addExercise(ex: Exercise) {
    // 記録形式は種目ごとに決まっている
    const added: MenuExercise = recordTypeOf(ex) === 'time'
      ? { exerciseId: ex.id, exerciseName: ex.name, type: 'time', timeSeconds: DEFAULT_SECONDS }
      : { exerciseId: ex.id, exerciseName: ex.name, type: 'reps', reps: DEFAULT_REPS }
    setExercises((s) => [...s, added])
  }

  function updateExercise(idx: number, patch: Partial<MenuExercise>) {
    setExercises((s) => s.map((ex, i) => i === idx ? { ...ex, ...patch } : ex))
  }

  function moveExercise(idx: number, dir: -1 | 1) {
    setExercises((s) => {
      const ni = idx + dir
      if (ni < 0 || ni >= s.length) return s
      const a = [...s]
      ;[a[ni], a[idx]] = [a[idx], a[ni]]
      return a
    })
  }

  function validate(): string | null {
    if (!name.trim()) return '名前を入力してください'
    if (!exercises.length) return '種目を1つ以上追加してください'
    for (const ex of exercises) {
      const label = ex.exerciseName || ex.exerciseId
      const value = ex.type === 'reps' ? ex.reps : ex.timeSeconds
      if (!value || !Number.isInteger(value) || value < 1) return `「${label}」の${ex.type === 'reps' ? '回数' : '時間'}は1以上の整数を入力してください`
      if (ex.weight !== undefined && (Number.isNaN(ex.weight) || ex.weight < 0)) return `「${label}」の負荷は0以上の数値で入力してください`
    }
    return null
  }

  async function handleSave() {
    const invalid = validate()
    if (invalid) return setError(invalid)
    try {
      const saved = await saveRoutine({ name: name.trim(), exercises }, editing?.id)
      setItems((current) => editing ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current])
      closeForm(); setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした')
    }
  }

  const { confirm, dialog } = useConfirm()

  async function handleDelete(id: string) {
    if (!await confirm({ message: 'このトレーニングメニューを削除しますか？', actionLabel: '削除する' })) return
    try {
      await deleteRoutine(id)
      setItems((current) => current.filter((item) => item.id !== id))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : '削除できませんでした')
    }
  }

  return (
    <PageContainer>
      <PageHeader title="トレーニングメニュー">
        {!isFormOpen && <button type="button" onClick={() => openForm(null)} className={`${ui.btnPrimary} ${ui.btnSmall}`}>新規作成</button>}
      </PageHeader>
      <div className="space-y-4">
        {error && <div role="alert" className={ui.error}>{error}</div>}

        {isFormOpen && (
          <section aria-label={editing ? 'トレーニングメニューを編集' : 'トレーニングメニューを作成'} className="space-y-4">
            <div className={`${ui.card} !p-4 space-y-3`}>
              <label className="block">
                <span className={ui.label}>名前</span>
                <input className={ui.input} value={name} onChange={(e) => setName(e.target.value)} />
              </label>

              <div>
                <div className={ui.label}>種目を追加（タップで追加）</div>
                <div role="group" aria-label="部位" className="mb-2 flex flex-wrap gap-2">
                  {groups.map((g) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={group === g}
                      onClick={() => setGroup(g)}
                      className={`rounded-full px-3 py-1 text-sm ${group === g ? 'bg-indigo-600 text-white' : 'bg-gray-700 text-gray-100 hover:bg-gray-600'}`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
                <div role="group" aria-label="種目" className="flex flex-wrap gap-2">
                  {candidates.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => addExercise(c)}
                      className="rounded-full border border-white/30 px-3 py-1 text-sm text-gray-100 hover:bg-white/10"
                    >
                      ＋ {c.name}
                    </button>
                  ))}
                  {candidates.length === 0 && <div className={ui.muted}>種目を取得できませんでした</div>}
                </div>
              </div>
            </div>

            <SectionCard title="追加した種目" aside={`${exercises.length}件`}>
              {exercises.length === 0 && <div className={ui.muted}>まだ種目がありません</div>}
              {exercises.length > 0 && (
                <ul className="space-y-2">
                  {exercises.map((ex, idx) => {
                    const label = ex.exerciseName || ex.exerciseId
                    return (
                      <li key={`${ex.exerciseId}_${idx}`} className={`${ui.panel} !p-2`}>
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <div className="min-w-0 flex-1 font-medium text-gray-100">{label}</div>
                          <RowButtons label={label} onUp={() => moveExercise(idx, -1)} onDown={() => moveExercise(idx, 1)} onRemove={() => setExercises((s) => s.filter((_, i) => i !== idx))} />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <UnitInput
                            unit="kg"
                            min={0}
                            step={0.5}
                            placeholder="負荷"
                            aria-label={`${label}の負荷（kg・任意）`}
                            value={ex.weight ?? ''}
                            onChange={(e) => updateExercise(idx, { weight: e.target.value === '' ? undefined : Number(e.target.value) })}
                          />
                          <UnitInput
                            unit={ex.type === 'reps' ? '回' : '秒'}
                            min={1}
                            aria-label={`${label}の${ex.type === 'reps' ? '回数' : '秒数'}`}
                            value={(ex.type === 'reps' ? ex.reps : ex.timeSeconds) ?? ''}
                            onChange={(e) => {
                              const v = e.target.value === '' ? undefined : Number(e.target.value)
                              updateExercise(idx, ex.type === 'reps' ? { reps: v } : { timeSeconds: v })
                            }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </SectionCard>

            <ActionBar>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={closeForm} className={ui.btnSecondary}>キャンセル</button>
                <button type="button" onClick={handleSave} className={ui.btnSuccess}>保存</button>
              </div>
            </ActionBar>
          </section>
        )}

        {items.length > 0 && (
          <ul className="space-y-4" aria-label="トレーニングメニュー一覧">
            {items.map((it, index) => (
              <li key={it.id}>
                <MenuCard
                  menu={it}
                  defaultOpen={index === 0}
                  // 入力中の内容が消えないよう、作成・編集中は出さない
                  start={!isFormOpen && <StartRecordButton menu={it} onClick={() => navigate(recordFromMenuPath(it.id))} />}
                >
                  <button type="button" onClick={() => openForm(it)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>編集</button>
                  <button type="button" onClick={() => handleDelete(it.id)} className={`${ui.btnDanger} ${ui.btnSmall}`}>削除</button>
                </MenuCard>
              </li>
            ))}
          </ul>
        )}

        {items.length === 0 && <EmptyNote>トレーニングメニューはまだありません。</EmptyNote>}
      </div>
      {dialog}
    </PageContainer>
  );
}
