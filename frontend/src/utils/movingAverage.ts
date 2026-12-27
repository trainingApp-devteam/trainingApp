export type TimedValue = { x: string; y: number }

const DAY_MS = 24 * 60 * 60 * 1000

// 各点について、その時刻から過去 windowDays 日（その時刻を含む）の測定値の平均を返す（点の数と順番は入力と同じ）。
// 体重は日々ぶれるため、平均の線を重ねて傾向を見る。小数第2位に丸める。points は古い順にそろえて渡す
export function movingAverage(points: TimedValue[], windowDays = 7): TimedValue[] {
  const times = points.map((point) => Date.parse(point.x))
  return points.map((point, index) => {
    const end = times[index]
    const start = end - windowDays * DAY_MS
    let sum = 0
    let count = 0
    for (let i = 0; i <= index; i++) {
      if (times[i] > start && times[i] <= end) {
        sum += points[i].y
        count++
      }
    }
    return { x: point.x, y: Math.round((sum / count) * 100) / 100 }
  })
}
