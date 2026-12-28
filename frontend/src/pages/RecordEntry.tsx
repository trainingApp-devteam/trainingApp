import React, { useState } from 'react'
import { useLocation } from 'react-router-dom'
import Record from './Record'
import SelectRecordMode from './SelectRecordMode'

// 「記録」のタブやメニュー（/record）は、記録方法の選択を開く。
// 記録画面を開いたあとにタブを押し直しても、入力中や実行中の内容が消えないよう、そのまま記録画面を出す
export default function RecordEntry(): JSX.Element {
  const { search } = useLocation()
  const [opened, setOpened] = useState(search !== '')
  if (!opened && search !== '') setOpened(true)
  return opened || search !== '' ? <Record /> : <SelectRecordMode />
}
