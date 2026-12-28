import React, { useState } from 'react'
import { TabPanel, Tabs } from './Tabs'

export type ChartTab = { value: string; label: string; chart: React.ReactNode }

// グラフを縦に並べず、タブで1つずつ見る（身体測定の推移・種目別の推移・歩数の推移）。
// 1つしかないときはタブを出さない。選んでいたグラフがなくなったら先頭を出す
export default function ChartTabs({ idPrefix, label, items }: { idPrefix: string; label: string; items: ChartTab[] }): JSX.Element | null {
  const [selected, setSelected] = useState('')
  if (items.length === 0) return null
  if (items.length === 1) return <>{items[0].chart}</>
  const value = items.some((item) => item.value === selected) ? selected : items[0].value
  return (
    <div className="space-y-3">
      <Tabs idPrefix={idPrefix} label={label} items={items} value={value} onChange={setSelected} />
      {items.map((item) => (
        <TabPanel key={item.value} idPrefix={idPrefix} value={item.value} active={item.value === value}>
          {item.chart}
        </TabPanel>
      ))}
    </div>
  )
}
