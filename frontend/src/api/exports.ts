import { apiDownload } from './client'

export type ExportKind = 'training-sessions' | 'body-measurements' | 'daily-steps'

// 本人のデータをCSVで保存する。APIからBlobで取得し、一時URLのダウンロードリンクを押して保存する
// （画面とAPIが別ドメインでも動くよう、リンクのhrefにAPIのURLを直接指定しない）
export async function downloadExport(kind: ExportKind): Promise<void> {
  const blob = await apiDownload(`/exports/${kind}.csv`)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${kind}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
