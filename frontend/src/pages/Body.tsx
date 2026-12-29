import React, { useEffect, useState } from "react"
import { BodyMeasurement, createBodyMeasurement, deleteBodyMeasurement, listAllBodyMeasurements, listMeasurementHistory, MeasurementType, updateBodyMeasurement } from '../api/bodyMeasurements'
import ChartTabs from '../components/ChartTabs'
import LineChart from '../components/LineChart'
import { TabItem, TabPanel, Tabs } from '../components/Tabs'
import PeriodSelect, { Period, periodStart } from '../components/PeriodSelect'
import { updateAccount } from '../api/auth'
import { useAuth } from '../auth/AuthContext'
import { formatDateTime, localDateTimeInputValue } from '../utils/date'
import { movingAverage } from '../utils/movingAverage'
import { MEASUREMENT_FIELDS } from '../utils/measurementFields'
import { ui } from '../styles/ui'
import { useConfirm } from '../components/ConfirmDialog'
import { EmptyNote, PageContainer, PageHeader, SectionCard, StatTile } from '../components/Layout'
import { useHealthSyncCount } from '../utils/healthSync'

// values は同じ測定日時の測定値（項目ごとに、値と測定ID。修正ではこのIDを上書きする）
type Measurement = { id: string; ids: string[]; measuredAt: string; values: Partial<Record<MeasurementType, { value: number; id: string }>> }

// 身長は基本的に変わらないため、測定履歴ではなくアカウントに一度だけ登録する（入力誤りは修正できる）
function HeightCard(): JSX.Element {
  const { account } = useAuth()
  const registered = account?.heightCm ?? null
  const [editing, setEditing] = useState(false)
  const [height, setHeight] = useState<number | ''>('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const showForm = registered === null || editing

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    if (height === '' || height < 50 || height > 300) return setError('身長は50〜300の範囲で入力してください')
    if (Math.abs(Math.round(height * 10) - height * 10) > 1e-9) return setError('身長は小数第1位までで入力してください')
    setSaving(true)
    try {
      await updateAccount({ heightCm: Number(height) })
      setError(null)
      setEditing(false)
      setHeight('')
      setMessage(registered === null ? '身長を登録しました' : '身長を修正しました')
    } catch (e) {
      setError(e instanceof Error ? e.message : '身長を保存できませんでした')
    } finally { setSaving(false) }
  }

  return (
    <SectionCard
      title="身長"
      aside={!showForm && <button type="button" onClick={() => { setEditing(true); setHeight(registered ?? ''); setMessage(null) }} className={`${ui.btnSecondary} ${ui.btnSmall}`}>修正</button>}
    >
      {!showForm && (
        <div className="text-gray-100"><span className="text-2xl font-bold tabular-nums">{registered}</span><span className="ml-1 text-sm text-gray-300">cm</span></div>
      )}
      {showForm && (
        <form onSubmit={save}>
          <label htmlFor="body-height" className={ui.label}>身長(cm)</label>
          <input id="body-height" type="number" step="0.1" value={height as any} onChange={e => setHeight(e.target.value ? Number(e.target.value) : '')} className={`mb-3 ${ui.input}`} />
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className={ui.btnSuccess}>{registered === null ? '登録' : '保存'}</button>
            {editing && <button type="button" onClick={() => { setEditing(false); setError(null) }} className={ui.btnSecondary}>キャンセル</button>}
          </div>
        </form>
      )}
      {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
      {message && <div role="status" className={`mt-3 ${ui.success}`}>{message}</div>}
    </SectionCard>
  )
}

// 最新の体重と登録済みの身長からBMIを出し、目標体重との差を表示する。どちらかが未登録なら案内を出す
function GoalCard({ latestWeight, loading }: { latestWeight: number | null; loading: boolean }): JSX.Element {
  const { account } = useAuth()
  const height = account?.heightCm ?? null
  const target = account?.targetWeightKg ?? null
  // BMI = 体重(kg) ÷ 身長(m)^2。小数第1位に丸める
  const bmi = height !== null && latestWeight !== null ? Math.round((latestWeight / ((height / 100) ** 2)) * 10) / 10 : null
  // 目標体重との差（現在 − 目標）。増減のどちらでも差の大きさを出し、小数第1位で一致したら達成
  const diff = target !== null && latestWeight !== null ? Math.round((latestWeight - target) * 10) / 10 : null

  let bmiMessage = '身長と体重を登録するとBMIを表示します。'
  if (height !== null && latestWeight === null) bmiMessage = '体重を登録するとBMIを表示します。'
  if (height === null && latestWeight !== null) bmiMessage = '身長を登録するとBMIを表示します（「登録」で入力）。'

  return (
    <SectionCard title="BMI・目標体重">
      {loading ? <div className="text-gray-300">読み込み中...</div> : (
        <div className="space-y-2">
          <dl className="grid grid-cols-3 gap-2">
            <StatTile label="BMI" value={bmi !== null ? bmi.toFixed(1) : '—'} />
            <StatTile label="目標体重" value={target !== null ? String(target) : '—'} unit={target !== null ? 'kg' : undefined} />
            {diff === 0
              ? <StatTile label="目標まで" value="目標達成" />
              : <StatTile label="目標まであと" value={diff === null ? '—' : Math.abs(diff).toFixed(1)} unit={diff === null ? undefined : 'kg'} />}
          </dl>
          {bmi === null && <p className={ui.muted}>{bmiMessage}</p>}
          {target === null && <p className={ui.muted}>目標体重は未設定です（アカウント画面で登録できます）。</p>}
          {target !== null && diff === null && <p className={ui.muted}>体重を登録すると差を表示します。</p>}
        </div>
      )}
    </SectionCard>
  )
}

// 同じ測定日時で保存した測定値（体重・体脂肪率・ウエスト・腕まわり）を1行にまとめる
function groupMeasurements(values: BodyMeasurement[]): Measurement[] {
  const groups = new Map<string, Measurement>()
  values.forEach((item) => {
    const group = groups.get(item.measuredAt) || { id: item.measuredAt, ids: [], measuredAt: item.measuredAt, values: {} }
    group.ids.push(item.id)
    if (MEASUREMENT_FIELDS.some((field) => field.type === item.type) && group.values[item.type] === undefined) {
      group.values[item.type] = { value: item.value, id: item.id }
    }
    groups.set(item.measuredAt, group)
  })
  return [...groups.values()].sort((a, b) => Date.parse(b.measuredAt) - Date.parse(a.measuredAt))
}

// 体重の移動平均の日数と、1日のミリ秒
const AVERAGE_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

// 測定項目の推移。単位が違うため1つのグラフに重ねず、項目ごとに同じ期間のグラフに分ける（ウエスト・腕まわりは、値があるときだけ出す）
function BodyTrends({ refreshKey }: { refreshKey: string }): JSX.Element {
  const [period, setPeriod] = useState<Period>('3m')
  const [series, setSeries] = useState<Partial<Record<MeasurementType, BodyMeasurement[]>>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const from = periodStart(period)
    // 期間の最初の点でも7日分の平均を出せるよう、体重は期間の開始より6日前から取得し、表示は期間内だけにする
    const weightFrom = from ? new Date(from.getTime() - (AVERAGE_DAYS - 1) * DAY_MS) : null
    setLoading(true)
    Promise.all(MEASUREMENT_FIELDS.map((field) => listMeasurementHistory(field.type, field.type === 'weight_kg' ? weightFrom : from)))
      .then((results) => {
        if (cancelled) return
        const next: Partial<Record<MeasurementType, BodyMeasurement[]>> = {}
        MEASUREMENT_FIELDS.forEach((field, index) => { next[field.type] = results[index] })
        setSeries(next)
        setError(null)
      })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : '推移を取得できませんでした') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [period, refreshKey])

  const toPoints = (values: BodyMeasurement[] = []) => values.map((item) => ({ x: item.measuredAt, y: Number(item.value) }))
  const from = periodStart(period)
  const inPeriod = (point: { x: string }) => from === null || Date.parse(point.x) >= from.getTime()
  const weightPoints = toPoints(series.weight_kg)
  // 体重は日々ぶれるため、7日移動平均の線を重ねて傾向を見えるようにする（ほかの項目は重ねない）
  const averagePoints = movingAverage(weightPoints, AVERAGE_DAYS).filter(inPeriod)

  return (
    <section className={`${ui.card} !p-4`} aria-labelledby="body-trend-heading">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 id="body-trend-heading" className="text-lg font-semibold text-gray-100">推移</h3>
        <PeriodSelect value={period} onChange={setPeriod} label="推移の期間" />
      </div>
      {error && <div role="alert" className={`mb-3 ${ui.error}`}>{error}</div>}
      {loading ? <div className="text-gray-300">読み込み中...</div> : (
        <ChartTabs
          idPrefix="body-trend"
          label="推移の項目"
          items={MEASUREMENT_FIELDS.filter((field) => field.alwaysShow || (series[field.type] ?? []).length > 0).map((field) => ({
            value: field.type,
            label: field.label,
            chart: field.type === 'weight_kg' ? (
              <LineChart
                title={field.label}
                unit={field.unit}
                points={weightPoints.filter(inPeriod)}
                formatX={formatDateTime}
                seriesLabel={field.label}
                secondary={averagePoints.length >= 2 ? { label: `${AVERAGE_DAYS}日移動平均`, points: averagePoints } : undefined}
              />
            ) : (
              <LineChart title={field.label} unit={field.unit} points={toPoints(series[field.type])} formatX={formatDateTime} />
            ),
          }))}
        />
      )}
    </section>
  )
}

// 項目ごとの入力欄の値。空は未入力
type FieldInputs = Partial<Record<MeasurementType, number | ''>>

// 入力値の範囲を検証する。外れた項目があれば、その項目の名前と範囲のメッセージを返す
function validateRanges(inputs: FieldInputs): string | null {
  for (const field of MEASUREMENT_FIELDS) {
    const value = inputs[field.type]
    if (value !== undefined && value !== '' && (value < field.min || value > field.max)) {
      return `${field.label}は${field.min}〜${field.max}の範囲で入力してください`
    }
  }
  return null
}

// 測定日時と測定値を修正する。登録済みの値は同じIDを更新し、未登録の項目に値を入れたときは新しく登録する
function EditMeasurementForm({ item, onSaved, onCancel }: { item: Measurement; onSaved: () => void; onCancel: () => void }): JSX.Element {
  const [measuredAt, setMeasuredAt] = useState(() => localDateTimeInputValue(new Date(item.measuredAt)))
  const [inputs, setInputs] = useState<FieldInputs>(() => {
    const initial: FieldInputs = {}
    MEASUREMENT_FIELDS.forEach((field) => { initial[field.type] = item.values[field.type]?.value ?? '' })
    return initial
  })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function validate(): string | null {
    if (!measuredAt || Number.isNaN(new Date(measuredAt).getTime())) return '測定日時を入力してください'
    if (MEASUREMENT_FIELDS.every((field) => inputs[field.type] === '')) return '測定値を1つ以上入力してください'
    for (const field of MEASUREMENT_FIELDS) {
      if (item.values[field.type] !== undefined && inputs[field.type] === '') {
        return `登録済みの${field.label}は空にできません（削除は一覧の「削除」から行ってください）`
      }
    }
    return validateRanges(inputs)
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const err = validate()
    if (err) return setError(err)
    setError(null)
    setSaving(true)
    try {
      const instant = new Date(measuredAt).toISOString()
      for (const field of MEASUREMENT_FIELDS) {
        const value = inputs[field.type]
        if (value === undefined || value === '') continue
        const registered = item.values[field.type]
        if (registered) await updateBodyMeasurement(registered.id, instant, field.type, Number(value))
        else await createBodyMeasurement(instant, field.type, Number(value))
      }
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした')
    } finally { setSaving(false) }
  }

  return (
    <form onSubmit={save} aria-label="測定値の修正" className="space-y-3">
      <div>
        <label htmlFor="body-edit-measured-at" className={ui.label}>測定日時</label>
        <input id="body-edit-measured-at" type="datetime-local" value={measuredAt} onChange={e => setMeasuredAt(e.target.value)} className={ui.input} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {MEASUREMENT_FIELDS.map((field) => (
          <div key={field.type}>
            <label htmlFor={`body-edit-${field.type}`} className={ui.label}>{`${field.label}(${field.unit})`}</label>
            <input id={`body-edit-${field.type}`} type="number" step="0.1" value={(inputs[field.type] ?? '') as any}
              onChange={e => setInputs((current) => ({ ...current, [field.type]: e.target.value ? Number(e.target.value) : '' }))} className={ui.input} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onCancel} className={ui.btnSecondary}>キャンセル</button>
        <button type="submit" disabled={saving} className={ui.btnSuccess}>{saving ? '保存中...' : '保存'}</button>
      </div>
      {error && <div role="alert" className={ui.error}>{error}</div>}
    </form>
  )
}

// 履歴の1件の測定値を短く並べる。体重・体脂肪率は未登録でも「—」で出し、ウエスト・腕まわりは登録されているときだけ出す
function MeasurementValues({ item }: { item: Measurement }): JSX.Element {
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1">
      {MEASUREMENT_FIELDS.filter((field) => field.alwaysShow || item.values[field.type] !== undefined).map((field) => {
        const registered = item.values[field.type]
        return (
          <div key={field.type} className="flex items-baseline gap-1">
            <dt className="text-xs text-gray-300">{field.label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-gray-100">
              {registered ? registered.value : '—'}
              {registered && <span className="ml-0.5 text-xs font-normal text-gray-300">{field.unit}</span>}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

// 履歴を一度に出す件数
const HISTORY_PAGE_SIZE = 5

type BodyTab = 'register' | 'view' | 'trend'

const TABS: Array<TabItem<BodyTab>> = [
  { value: 'register', label: '登録' },
  { value: 'view', label: '表示' },
  { value: 'trend', label: '推移' },
]

export default function Body(): JSX.Element {
  const [tab, setTab] = useState<BodyTab>('register')
  const [measuredAt, setMeasuredAt] = useState(() => localDateTimeInputValue())
  const [inputs, setInputs] = useState<FieldInputs>({})
  const [items, setItems] = useState<Measurement[]>([])
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editMessage, setEditMessage] = useState<string | null>(null)
  const synced = useHealthSyncCount()
  const [shown, setShown] = useState(HISTORY_PAGE_SIZE)

  async function refresh() {
    setLoading(true)
    try { setItems(groupMeasurements(await listAllBodyMeasurements())); setError(null) }
    catch (e) { setError(e instanceof Error ? e.message : '測定データを取得できませんでした') }
    finally { setLoading(false) }
  }

  // 自動の取り込みが済んだら、体重を読み直す
  useEffect(() => { refresh() }, [synced])

  // 一覧は測定日時の新しい順なので、最初に体重がある行が最新の体重
  const latestWeight = items.find((item) => item.values.weight_kg !== undefined)?.values.weight_kg?.value ?? null

  function validate(): string|null {
    if (!measuredAt || Number.isNaN(new Date(measuredAt).getTime())) return '測定日時を入力してください'
    return validateRanges(inputs)
  }

  async function add(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    const err = validate()
    if (err) return setError(err)
    const values: Array<[MeasurementType, number]> = []
    for (const field of MEASUREMENT_FIELDS) {
      const value = inputs[field.type]
      if (value !== undefined && value !== '') values.push([field.type, Number(value)])
    }
    if (!values.length) return setError('測定値を1つ以上入力してください')
    setError(null)
    try {
      const instant = new Date(measuredAt).toISOString()
      for (const [type, value] of values) await createBodyMeasurement(instant, type, value)
      setInputs({})
      await refresh()
      setMessage('保存しました')
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存できませんでした')
      await refresh()
    }
  }

  const { confirm, dialog } = useConfirm()

  async function remove(item: Measurement) {
    if (!await confirm({ message: 'この測定日時の測定値をすべて削除しますか？', actionLabel: '削除する' })) return
    try {
      await Promise.all(item.ids.map((id) => deleteBodyMeasurement(id)))
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : '削除できませんでした')
      await refresh()
    }
  }

  return (
    <PageContainer>
      <PageHeader title="身体測定" />
      <div className="space-y-4">
        <Tabs idPrefix="body" label="身体測定の表示" items={TABS} value={tab} onChange={setTab} />

        <TabPanel idPrefix="body" value="register" active={tab === 'register'}>
          <form onSubmit={add} className={`${ui.card} !p-4`} aria-labelledby="body-form-heading">
            <h3 id="body-form-heading" className="mb-2 text-lg font-semibold text-gray-100">身体測定を登録</h3>
            <div className="mb-3">
              <label htmlFor="body-measured-at" className={ui.label}>測定日時</label>
              <input id="body-measured-at" type="datetime-local" value={measuredAt} onChange={e => setMeasuredAt(e.target.value)} className={ui.input} />
            </div>
            <div className="mb-3 grid grid-cols-2 gap-3">
              {MEASUREMENT_FIELDS.map((field) => (
                <div key={field.type}>
                  <label htmlFor={`body-${field.type}`} className={ui.label}>{`${field.label}(${field.unit})`}</label>
                  <input id={`body-${field.type}`} type="number" step="0.1" value={(inputs[field.type] ?? '') as any}
                    onChange={e => setInputs((current) => ({ ...current, [field.type]: e.target.value ? Number(e.target.value) : '' }))} className={ui.input} />
                </div>
              ))}
            </div>
            <p className={`mb-3 ${ui.muted}`}>ウエスト・腕まわりは任意です。</p>
            <button type="submit" className={`w-full ${ui.btnSuccess}`}>保存</button>
            {error && <div role="alert" className={`mt-3 ${ui.error}`}>{error}</div>}
            {message && <div role="status" className={`mt-3 ${ui.success}`}>{message}</div>}
          </form>

          <HeightCard />
        </TabPanel>

        <TabPanel idPrefix="body" value="view" active={tab === 'view'}>
          <GoalCard latestWeight={latestWeight} loading={loading} />

          <section aria-labelledby="body-history-heading" className="space-y-2">
            <h3 id="body-history-heading" className="text-lg font-semibold text-gray-100">履歴</h3>
            {loading && <div className="text-gray-300">読み込み中...</div>}
            {!loading && items.length === 0 && <EmptyNote>データがありません</EmptyNote>}
            {editMessage && <div role="status" className={ui.success}>{editMessage}</div>}
            <ul className="space-y-2">
              {items.slice(0, shown).map(i => (
                <li key={i.id} className={`${ui.card} !p-4`}>
                  {editingId === i.id ? (
                    <EditMeasurementForm
                      item={i}
                      onCancel={() => setEditingId(null)}
                      onSaved={async () => {
                        setEditingId(null)
                        setEditMessage('測定値を修正しました')
                        await refresh()
                      }}
                    />
                  ) : (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-gray-100">{formatDateTime(i.measuredAt)}</div>
                        <div className="ml-auto flex shrink-0 gap-1.5">
                          <button type="button" onClick={() => { setEditMessage(null); setEditingId(i.id) }} className={`${ui.btnPrimary} ${ui.btnSmall}`}>編集</button>
                          <button type="button" onClick={() => remove(i)} className={`${ui.btnDanger} ${ui.btnSmall}`}>削除</button>
                        </div>
                      </div>
                      <MeasurementValues item={i} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {items.length > HISTORY_PAGE_SIZE && (
              <div className="flex items-center justify-between gap-3">
                <div className={ui.muted}>合計 {items.length} 件（{Math.min(shown, items.length)} 件表示中）</div>
                {shown < items.length && (
                  <button type="button" onClick={() => setShown((n) => n + HISTORY_PAGE_SIZE)} className={`${ui.btnSecondary} ${ui.btnSmall}`}>さらに表示</button>
                )}
              </div>
            )}
          </section>
        </TabPanel>

        <TabPanel idPrefix="body" value="trend" active={tab === 'trend'}>
          {/* 修正では測定IDが変わらないため、日時と測定値も含めてグラフの再取得の判定に使う */}
          <BodyTrends refreshKey={items.map((item) => [item.ids.join('.'), item.measuredAt, ...MEASUREMENT_FIELDS.map((field) => item.values[field.type]?.value)].join('|')).join(',')} />
        </TabPanel>
      </div>
      {dialog}
    </PageContainer>
  )
}
