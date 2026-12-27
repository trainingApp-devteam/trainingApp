import React from 'react'
import TrainingCalendar from '../components/TrainingCalendar'

export default function Calendar(): JSX.Element {
  return (
    <div className="container mx-auto max-w-2xl px-4 py-6">
      <h2 className="mb-4 text-2xl font-semibold">カレンダー</h2>
      <TrainingCalendar />
    </div>
  )
}
