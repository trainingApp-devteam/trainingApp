import { movingAverage } from '../movingAverage'

const day = (n: number, hour = 8) => new Date(2026, 11, n, hour).toISOString()

describe('movingAverage', () => {
  test('averages the measurements of the last 7 days, including the current one', () => {
    const result = movingAverage([
      { x: day(1), y: 70 },
      { x: day(2), y: 72 },
      { x: day(3), y: 71 },
    ])
    expect(result.map((p) => p.y)).toEqual([70, 71, 71])
    expect(result.map((p) => p.x)).toEqual([day(1), day(2), day(3)])
  })

  test('drops measurements older than the window', () => {
    // 12/1 の測定は、12/8 の7日間（12/1 8:00 を含まない）に入らない
    const result = movingAverage([
      { x: day(1), y: 80 },
      { x: day(8), y: 70 },
      { x: day(9), y: 72 },
    ])
    expect(result.map((p) => p.y)).toEqual([80, 70, 71])
  })

  test('averages several measurements on the same day and rounds to two decimals', () => {
    const result = movingAverage([
      { x: day(1, 7), y: 70 },
      { x: day(1, 20), y: 70.5 },
      { x: day(2, 8), y: 71.1 },
    ])
    expect(result.map((p) => p.y)).toEqual([70, 70.25, 70.53])
  })

  test('returns nothing for no measurements', () => {
    expect(movingAverage([])).toEqual([])
  })

  test('supports another window length', () => {
    const result = movingAverage([
      { x: day(1), y: 70 },
      { x: day(4), y: 76 },
    ], 3)
    // 12/4 8:00 の3日間は 12/1 8:00 を含まない（境界は含めない）
    expect(result.map((p) => p.y)).toEqual([70, 76])
  })
})
