/**
 * The eleven `ProjectionsPort` reads, retried by kind (0108 §24, #1598).
 * None takes a transaction context. `transact`, `advance`, `register`, `rewind` and
 * `close` are never wrapped, and a typed `ProjectionShapeError` passes through untried.
 */
import { retryStoreRead } from '@lingtai/event-store/store-retry'

import type { ProjectionsPort } from './store.ts'

export function retryProjectionReads(port: ProjectionsPort): ProjectionsPort {
  return {
    ...port,
    checkpoint: (...a) => retryStoreRead(port.checkpoint(...a)),
    columnsOf: (...a) => retryStoreRead(port.columnsOf(...a)),
    lag: (...a) => retryStoreRead(port.lag(...a)),
    lags: (...a) => retryStoreRead(port.lags(...a)),
    tasks: (...a) => retryStoreRead(port.tasks(...a)),
    taskStates: (...a) => retryStoreRead(port.taskStates(...a)),
    taskProjects: (...a) => retryStoreRead(port.taskProjects(...a)),
    backlog: (...a) => retryStoreRead(port.backlog(...a)),
    spend: (...a) => retryStoreRead(port.spend(...a)),
    ticketReport: (...a) => retryStoreRead(port.ticketReport(...a)),
    landed: (...a) => retryStoreRead(port.landed(...a)),
  }
}
