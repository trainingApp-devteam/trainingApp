import { downloadExport } from '../exports'
import { apiDownload } from '../client'

vi.mock('../client', () => ({ apiDownload: vi.fn() }))

describe('downloadExport', () => {
  beforeEach(() => {
    vi.mocked(apiDownload).mockReset().mockResolvedValue(new Blob(['日付'], { type: 'text/csv;charset=UTF-8' }))
    URL.createObjectURL = vi.fn(() => 'blob:csv')
    URL.revokeObjectURL = vi.fn()
  })

  test('fetches the training session CSV from the API and saves it through a download link', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.href).toBe('blob:csv')
      expect(this.download).toBe('training-sessions.csv')
    })

    await downloadExport('training-sessions')

    expect(apiDownload).toHaveBeenCalledWith('/exports/training-sessions.csv')
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledTimes(1)
    expect(document.querySelector('a[download]')).toBeNull()
    click.mockRestore()
  })

  test('uses the body measurement file name for the body measurement export', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('body-measurements.csv')
    })

    await downloadExport('body-measurements')

    expect(apiDownload).toHaveBeenCalledWith('/exports/body-measurements.csv')
    expect(click).toHaveBeenCalledTimes(1)
    click.mockRestore()
  })

  test('uses the daily steps file name for the steps export', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('daily-steps.csv')
    })

    await downloadExport('daily-steps')

    expect(apiDownload).toHaveBeenCalledWith('/exports/daily-steps.csv')
    expect(click).toHaveBeenCalledTimes(1)
    click.mockRestore()
  })

  test('does not start a download when the API rejects', async () => {
    vi.mocked(apiDownload).mockRejectedValue(new Error('APIエラー (401)'))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await expect(downloadExport('training-sessions')).rejects.toThrow('APIエラー (401)')
    expect(click).not.toHaveBeenCalled()
    click.mockRestore()
  })
})
