export interface Failure { time: string; name: string; reason: string; traceId: string }

export interface FailureSource {
  /** The failures that ended after `from` and not after `to`, the oldest first. */
  failures(from: Date, to: Date): Promise<Failure[]>
  trace(traceId: string): Promise<{ name: string; input?: string; output?: string; error?: string }[]>
}

export interface ReportStore {
  lastRun(): Promise<string | undefined>
  setLastRun(time: string): Promise<void>
  write(name: string, text: string): Promise<void>
}
