/** Runs the work now and then again after each interval. Runs do not overlap. Returns a stop function. */
export function repeatEvery(ms: number, work: () => Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const run = async () => {
    try {
      await work()
    } catch (error) {
      console.error((error as Error).message)
    }
    if (stopped) return
    timer = setTimeout(run, ms)
    timer.unref?.()
  }
  void run()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
