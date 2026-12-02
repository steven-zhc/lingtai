import { EventsPage, eventsMetadata } from '../../../../docs/events/events-page'

export const metadata = eventsMetadata('zh')

export default async function Events() {
  return <EventsPage lang="zh" />
}
