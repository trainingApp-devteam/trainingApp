import React, { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { listRoutines, Routine } from '../api/routines'
import { EmptyNote, PageContainer, PageHeader } from '../components/Layout'
import MenuCard from '../components/MenuCard'
import { ui } from '../styles/ui'

export default function SelectMenu(): JSX.Element {
  const [savedMenus, setSavedMenus] = useState<Routine[]>([])
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  // 記録方法の選択画面で選んだ進め方を記録画面へ引き継ぐ
  const [searchParams] = useSearchParams()
  const flowQuery = searchParams.get('flow') === 'step' ? '&flow=step' : ''

  useEffect(() => {
    listRoutines().then(setSavedMenus).catch((e) => setError(e instanceof Error ? e.message : 'メニューを取得できませんでした'))
  }, [])

  return (
    <PageContainer>
      <PageHeader title="保存済みメニューを選択" />
      <div className="space-y-4">
        {error && <div role="alert" className={ui.error}>{error}</div>}
        {savedMenus.length === 0 && <EmptyNote>保存されたメニューがありません。</EmptyNote>}
        {savedMenus.map((m) => (
          <MenuCard key={m.id} menu={m}>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(m.id) }} className={`${ui.btnSecondary} ${ui.btnSmall}`}>IDコピー</button>
            <button type="button" onClick={() => navigate(`/record?menuId=${encodeURIComponent(m.id)}&autoStart=1${flowQuery}`)} className={`${ui.btnPrimary} ${ui.btnSmall}`}>選択して記録へ</button>
          </MenuCard>
        ))}
      </div>
    </PageContainer>
  )
}
