import React from 'react'
import { PageContainer, PageHeader } from '../components/Layout'
import TrainingCalendar from '../components/TrainingCalendar'

export default function Calendar(): JSX.Element {
  return (
    <PageContainer>
      <PageHeader title="カレンダー" />
      <TrainingCalendar />
    </PageContainer>
  )
}
