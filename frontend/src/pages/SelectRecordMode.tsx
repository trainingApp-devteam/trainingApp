import React from "react"
import { useNavigate } from "react-router-dom"
import { PageContainer, PageHeader } from "../components/Layout"
import { ui } from "../styles/ui"

const MODES = [
  { title: 'まとめて実行', description: '全種目のセットを組んでから、続けて実行します', to: '/record?mode=create' },
  { title: '1種目ずつ実行', description: '1種目を組んで実行し、終わったら次の種目を設定します', to: '/record?mode=create&flow=step' },
  { title: 'トレーニングメニューから', description: '保存した内容を選んで、すぐに始めます', to: '/record/select-menu' },
]

export default function SelectRecordMode(): JSX.Element {
  const navigate = useNavigate()

  return (
    <PageContainer>
      <PageHeader title="記録方法を選択" />
      <div className="space-y-4">
        {MODES.map((mode) => (
          <button
            key={mode.title}
            type="button"
            onClick={() => navigate(mode.to)}
            className={`${ui.card} !p-4 flex w-full items-center gap-3 text-left hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-300`}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold text-gray-100">{mode.title}</span>
              <span className="block text-sm text-gray-300">{mode.description}</span>
            </span>
            <span aria-hidden="true" className="text-2xl text-indigo-300">›</span>
          </button>
        ))}
      </div>
    </PageContainer>
  )
}
