import React, { useEffect, useRef, useState } from 'react'
import type { Exercise } from '../../api/exercises'
import type { SetItem } from '../../api/records'
import { ui } from '../../styles/ui'
import { setKcalText, setName } from './recordUtils'
import { ExerciseTable, groupByExercise, KindBadge } from './RecordSummaryView'
import { ActionBar, SectionCard, StatTile } from '../Layout'
import SetKindSelect from './SetKindSelect'
import RestTimer from './RestTimer'

type Props = {
  sets: SetItem[]
  exercises: Exercise[]
  currentIndex: number
  heading: string
  // 最後のセットでの次へボタンの文言（「この種目を完了」「完了して記録」など）
  finishLabel: string
  // 現在のセットの実際のきつさ（初期値は予定のRPE）。記録時はこの値で消費カロリーを計算し直す
  rpe: number
  onRpeChange: (rpe: number) => void
  remaining: number | null
  isTimerRunning: boolean
  onToggleTimer: () => void
  onKindChange: (kind: SetItem['kind']) => void
  onNext: () => void
  onStop: () => void
  // セット間の休憩（null=休憩なし、1以上=休憩中、0=休憩終了）と、休憩時間の設定
  restRemaining: number | null
  restSeconds: number
  onRestSecondsChange: (seconds: number) => void
  onExtendRest: () => void
  onSkipRest: () => void
  error: string | null
}

// メニュー実行中の表示（現在のセット、休憩タイマー、時間セットのタイマー、全メニュー一覧）
export default function SessionView(props: Props): JSX.Element {
  const { sets, currentIndex, exercises } = props
  const current = sets[currentIndex]
  const [showAllSets, setShowAllSets] = useState(false)
  const currentRowRef = useRef<HTMLTableRowElement | null>(null)

  useEffect(() => {
    if (!showAllSets) return
    const el = currentRowRef.current
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [currentIndex, showAllSets])

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-gray-300">{props.heading}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-2xl font-semibold text-gray-100">{setName(current, exercises)}</h3>
          <KindBadge kind={current.kind} />
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2" aria-label="このセットの内容">
        <StatTile label="重量" value={current.weight ? String(current.weight) : '—'} unit={current.weight ? 'kg' : undefined} />
        {current.type === 'reps'
          ? <StatTile label="回数" value={String(current.reps ?? '—')} unit="回" />
          : <StatTile label="時間" value={String(current.timeSeconds ?? '—')} unit="秒" />}
        <StatTile label="セット" value={`${currentIndex + 1}/${sets.length}`} />
      </dl>

      {props.error && <div role="alert" className={ui.error}>{props.error}</div>}

      <SectionCard label="このセットの記録" className="space-y-3">
        <div className="flex items-center gap-2 text-sm text-gray-200">
          このセットの種別
          <SetKindSelect label="このセットの種別" value={current.kind} onChange={props.onKindChange} />
        </div>
        <div>
          <label className="flex items-center gap-2">
            <span className="shrink-0 text-sm text-gray-200">きつさ（RPE）</span>
            <input type="range" min={1} max={10} step={1} aria-label="このセットのきつさ（RPE 1〜10）" value={props.rpe} onChange={(e) => props.onRpeChange(Number(e.target.value))} className="min-w-0 flex-1" />
            <span className="w-6 shrink-0 text-right text-lg font-semibold tabular-nums text-gray-100">{props.rpe}</span>
          </label>
          <p className="text-xs text-gray-300">終わったら、あと何回できそうだったかで選ぶ</p>
        </div>
      </SectionCard>

      <SectionCard label="タイマー">
        <RestTimer
          remaining={props.restRemaining}
          restSeconds={props.restSeconds}
          onRestSecondsChange={props.onRestSecondsChange}
          onExtend={props.onExtendRest}
          onSkip={props.onSkipRest}
        />
        {current.type === 'time' && (
          <div className="mt-3 text-center">
            <div className="font-mono text-6xl tabular-nums text-gray-100">{props.remaining !== null ? `${props.remaining}s` : ''}</div>
          </div>
        )}
      </SectionCard>

      <ActionBar>
        <div className="flex gap-3">
          <button type="button" onClick={props.onStop} className={ui.btnSecondary}>中止</button>
          {current.type === 'time' && (
            <button
              type="button"
              onClick={props.onToggleTimer}
              className={ui.btnSuccess}
              aria-pressed={props.isTimerRunning}
              aria-label={props.isTimerRunning ? '一時停止' : '開始'}
            >
              {props.isTimerRunning ? '一時停止' : '開始'}
            </button>
          )}
          <button type="button" onClick={props.onNext} className={`flex-1 ${ui.btnPrimary}`}>{currentIndex + 1 < sets.length ? '次のメニューへ' : props.finishLabel}</button>
        </div>
      </ActionBar>

      <SectionCard
        title="全メニュー一覧"
        aside={
          <button
            type="button"
            onClick={() => setShowAllSets((s) => !s)}
            aria-expanded={showAllSets}
            className={`${ui.btnSecondary} ${ui.btnSmall}`}
          >
            {showAllSets ? '折りたたむ' : `展開する (${sets.length} 件)`}
          </button>
        }
      >
        {showAllSets ? (
          <div className="max-h-96 space-y-4 overflow-auto">
            {groupByExercise(sets).map((block) => (
              <div key={`${block.key}-${block.sets[0].index}`}>
                <h4 className="mb-1 font-semibold text-gray-100">{setName(sets[block.sets[0].index], exercises)}</h4>
                <ExerciseTable block={block} currentIndex={currentIndex} currentRowRef={currentRowRef} kcalText={setKcalText} />
              </div>
            ))}
          </div>
        ) : (
          <p className={ui.muted}>全 {sets.length} 件 — 展開して詳細を表示</p>
        )}
      </SectionCard>
    </div>
  )
}
