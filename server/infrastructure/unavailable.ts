import { Unavailable } from '../domain/ports'

/** Makes each method of an adapter throw `Unavailable` if the service behind it does not respond. */
export function reportOutages<T extends object>(adapter: T, isOutage: (error: unknown) => boolean): T {
  return Object.fromEntries(Object.entries(adapter).map(([name, method]) => [name, (...args: unknown[]) =>
    (method as (...args: unknown[]) => Promise<unknown>)(...args).catch((error: unknown) => {
      throw isOutage(error) ? new Unavailable((error as Error).message, { cause: error }) : error
    })])) as T
}
