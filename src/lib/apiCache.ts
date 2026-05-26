import type { AxiosResponse } from 'axios'
import api from './api'

type CacheEntry = { data: unknown; cachedAt: number }
const cache = new Map<string, CacheEntry>()

export function invalidateCache(urlPrefix: string): void {
  for (const key of cache.keys()) {
    if (key.startsWith(urlPrefix)) cache.delete(key)
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function cachedGet(url: string, ttlMs: number): Promise<AxiosResponse<any>> {
  const entry = cache.get(url)
  if (entry && Date.now() - entry.cachedAt < ttlMs) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { data: entry.data as any, status: 200, statusText: 'OK (cached)', headers: {}, config: {} as any }
  }
  const res = await api.get(url)
  cache.set(url, { data: res.data, cachedAt: Date.now() })
  return res
}
