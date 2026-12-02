import { EventsPage, eventsMetadata } from '../../../docs/events/events-page'

export const metadata = eventsMetadata('en')

export default async function Events() {
  return <EventsPage lang="en" />
}
