export class BusyError extends Error {
  constructor() {
    super('A different ingestion or removal is in progress')
  }
}

/** Runs one piece of work at a time, in the order of the calls. */
export function createMutex() {
  let last: Promise<unknown> = Promise.resolve()
  return function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const result = last.then(work)
    last = result.catch(() => {})
    return result
  }
}
