export class BusyError extends Error {
  constructor() {
    super('A different ingestion or removal is in progress')
  }
}

/** Lets only one job change the graph at a time. */
export function createJobLock() {
  let busy = false
  return function acquire(): () => void {
    if (busy) throw new BusyError()
    busy = true
    return () => { busy = false }
  }
}
