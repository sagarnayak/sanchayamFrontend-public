// Bump CACHE_V whenever the shape of any cached value changes.
// Readers that encounter a different version treat it as a cache miss.
const CACHE_V = 1

const KEY   = (uid: string) => `sch_h_${uid}`
const P_KEY = (uid: string) => `sch_p_${uid}`

interface TTLEntry { v: number; data: unknown; savedAt: number }

export function readTTL<T>(key: string, ttlMs: number): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const entry = JSON.parse(raw) as TTLEntry
    if (entry.v !== CACHE_V) return null
    if (Date.now() - entry.savedAt > ttlMs) return null
    return entry.data as T
  } catch { return null }
}

export function writeTTL(key: string, data: unknown): void {
  try { localStorage.setItem(key, JSON.stringify({ v: CACHE_V, data, savedAt: Date.now() })) } catch {}
}

interface Versioned<T> { v: number; payload: T }

function readVersioned<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const entry = JSON.parse(raw) as Versioned<T>
    if (entry.v !== CACHE_V) return null
    return entry.payload
  } catch { return null }
}

function writeVersioned(key: string, payload: unknown): void {
  try { localStorage.setItem(key, JSON.stringify({ v: CACHE_V, payload })) } catch {}
}

export interface UserHoldingsCache {
  holdings: object[]
  lots: object[]
  values: object[]
}

export function readHoldingsCache(uid: string): UserHoldingsCache | null {
  return readVersioned<UserHoldingsCache>(KEY(uid))
}

export function writeHoldingsCache(uid: string, data: UserHoldingsCache): void {
  writeVersioned(KEY(uid), data)
}

export function clearHoldingsCache(uid: string): void {
  try { localStorage.removeItem(KEY(uid)) } catch {}
}

export function readPortfolioCache(uid: string): object | null {
  return readVersioned<object>(P_KEY(uid))
}

export function writePortfolioCache(uid: string, data: object): void {
  writeVersioned(P_KEY(uid), data)
}

const LS_KEY = (uid: string) => `sch_ls_${uid}`

export function readLiveSummaryCache(uid: string): object | null {
  return readVersioned<object>(LS_KEY(uid))
}

export function writeLiveSummaryCache(uid: string, data: object): void {
  writeVersioned(LS_KEY(uid), data)
}

const FP_KEY  = (uid: string) => `sch_fp_${uid}`
const FLS_KEY = (uid: string) => `sch_fls_${uid}`

export function readFamilyPortfolioCache(uid: string): object | null {
  return readVersioned<object>(FP_KEY(uid))
}

export function writeFamilyPortfolioCache(uid: string, data: object): void {
  writeVersioned(FP_KEY(uid), data)
}

export function readFamilyLiveSummaryCache(uid: string): object | null {
  return readVersioned<object>(FLS_KEY(uid))
}

export function writeFamilyLiveSummaryCache(uid: string, data: object): void {
  writeVersioned(FLS_KEY(uid), data)
}
