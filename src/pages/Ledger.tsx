import PageLoader from '../components/PageLoader'
import React, { useEffect, useState, useRef } from 'react'
import api from '../lib/api'
import { readTTL, writeTTL } from '../lib/holdingsCache'
import SearchSelect from '../components/SearchSelect'
import DatePicker from '../components/DatePicker'

const LEDGER_TTL = 2 * 60 * 1000
const PAGE_SIZE  = 50
const MAX_USER_IDS = 50   // must match MAX_USER_IDS in the backend ledger routes
const MAX_FILE_SIZE  = 10 * 1024 * 1024
const MAX_PER_ENTRY  = 20   // must match MAX_PER_ENTRY in the backend ledger-attachments routes
// Must stay in step with ALLOWED_TYPES in the backend ledger-attachments routes.
const ALLOWED_TYPES  = new Set([
  'application/pdf',
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
])
const ALLOWED_EXT    = '.pdf,.jpg,.jpeg,.png,.webp,.xls,.xlsx'

interface Member { id: string; name: string; access_level: string }
interface LedgerEntry {
  id: string; user_id: string; entry_date: string; amount: string; currency: string
  direction: 'CR' | 'DR'; category: string | null; description: string | null
  entry_code: string; created_at: string; owner_name?: string
}
interface EditState { id: string; category: string; description: string }
interface Attachment {
  id: string; s3_key: string; file_name: string; file_size: number
  mime_type: string; created_at: string
}
// One row of an in-progress batch. The File itself is kept so a failed item can be retried
// without asking the user to pick it again.
interface UploadItem {
  key: string
  file: File
  status: 'pending' | 'uploading' | 'done' | 'error'
  error?: string
}

type ViewMode = 'me' | 'all' | string

function fmtAmount(minor: string, decimals: number): string {
  const n = BigInt(minor)
  const factor = 10n ** BigInt(decimals)
  const whole = n / factor
  const frac  = n % factor
  const w = whole.toLocaleString('en-IN')
  return decimals > 0 ? `${w}.${frac.toString().padStart(decimals, '0')}` : w
}

function fmtDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number)
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${day} ${months[month - 1]} ${year}`
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Pure queue patch, kept outside the component so the state updaters below stay one-liners.
function patchItem(
  q: Record<string, UploadItem[]>, entryId: string, key: string, patch: Partial<UploadItem>,
): Record<string, UploadItem[]> {
  return { ...q, [entryId]: (q[entryId] ?? []).map(i => (i.key === key ? { ...i, ...patch } : i)) }
}

const BLANK_FORM = { entry_date: '', amount: '', currency: 'INR', direction: 'DR', category: '', description: '' }

export default function Ledger() {
  const myId = localStorage.getItem('sch_uid') ?? ''

  const [members, setMembers] = useState<Member[]>(() => {
    const raw = readTTL<Member[]>('sch_members', 30 * 60 * 1000) ?? []
    return raw.every(m => 'access_level' in m) ? raw : []
  })
  const [viewMode, setViewMode] = useState<ViewMode>('me')
  const targetId = viewMode === 'me' ? myId : viewMode === 'all' ? '' : viewMode

  const cacheKey = (uid: string) => `sch_ledger_${uid}`

  const [entries, setEntries]   = useState<LedgerEntry[]>(() => readTTL<LedgerEntry[]>(cacheKey(myId), LEDGER_TTL) ?? [])
  const [total, setTotal]       = useState(0)
  const [page, setPage]         = useState(1)
  const [loading, setLoading]   = useState(() => (readTTL<LedgerEntry[]>(cacheKey(myId), LEDGER_TTL) ?? []).length === 0)
  const [loadingMore, setLoadingMore] = useState(false)
  // Set when a page comes back empty. Without it, any disagreement between the accumulated
  // count and the server's total would spin the cascade-fill effect forever.
  const [exhausted, setExhausted]     = useState(false)
  const [error, setError]       = useState<string | null>(null)
  const [coverage, setCoverage] = useState<{ shown: number; asked: number } | null>(null)

  // filters
  const [fDir, setFDir]         = useState('')
  const [fQ, setFQ]             = useState('')
  const [fStartDate, setFStartDate] = useState('')
  const [fEndDate, setFEndDate]     = useState('')
  const [fCategory, setFCategory]   = useState('')

  // form
  const [showForm, setShowForm] = useState(false)
  const [form, setForm]         = useState({ ...BLANK_FORM })
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving]     = useState(false)
  const [warning, setWarning]   = useState<string | null>(null)
  const [forUser, setForUser]   = useState<{ id: string; label: string }>({ id: '', label: 'Me' })

  // edit
  const [editing, setEditing]   = useState<EditState | null>(null)
  const [editError, setEditError] = useState<string | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)

  // delete
  const [deletingId, setDeletingId] = useState<string | null>(null)

  // autocomplete
  const [categories, setCategories]     = useState<string[]>([])
  const [descriptions, setDescriptions] = useState<string[]>([])

  // attachments
  const [expandedEntry, setExpandedEntry]             = useState<string | null>(null)
  const [attachmentsMap, setAttachmentsMap]           = useState<Record<string, Attachment[]>>({})
  const [attachmentsLoading, setAttachmentsLoading]   = useState<string | null>(null)
  // One queue per entry, not one global "is uploading" flag. A batch is uploaded one file
  // at a time, and each file carries its own outcome, so a single failure in the middle of
  // ten files is reported against that file instead of replacing the whole batch's status.
  const [uploadQueue, setUploadQueue]                 = useState<Record<string, UploadItem[]>>({})
  // Batch-level message, separate from the per-file rows: "5 files skipped, only 3 slots
  // left" belongs to the batch, not to any one file.
  const [uploadNotice, setUploadNotice]               = useState<Record<string, string | null>>({})
  const [deletingAttachId, setDeletingAttachId]       = useState<string | null>(null)
  const [copyMsg, setCopyMsg]                         = useState<string | null>(null)
  const [exporting, setExporting]                     = useState(false)
  const fileInputRef   = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const uploadEntryRef = useRef<string | null>(null)

  const activeFilters = useRef({ fDir, fQ, page, targetId })
  const sentinelRef   = useRef<HTMLDivElement>(null)
  // Bumped whenever the visible query changes. A page-2 request in flight when the user
  // switches filter must not append its rows onto the new, unrelated list.
  const reqGen        = useRef(0)
  const loadingMoreRef = useRef(false)
  // The IntersectionObserver callback closes over the state of the render that created it,
  // so it reads these instead. Updated every render, before any async callback can fire.
  const entriesRef = useRef(entries); entriesRef.current = entries
  const totalRef   = useRef(total);   totalRef.current   = total
  const pageRef    = useRef(page);    pageRef.current    = page
  const exhaustedRef = useRef(exhausted); exhaustedRef.current = exhausted
  const editMembers = members.filter(m => m.access_level === 'edit')
  const editMemberIds = new Set(editMembers.map(m => m.id))
  // Backend rejects more than MAX_USER_IDS (50) at once. Sending the whole list blindly
  // would 400 the All view into a generic "Failed to load ledger" with nothing to act on.
  const allUserIds  = [myId, ...members.map(m => m.id)].slice(0, MAX_USER_IDS)
  const memberIds   = allUserIds.slice(1).join(',')
  const membersTruncated = members.length + 1 > MAX_USER_IDS

  async function fetchEntries(pg = 1, append = false) {
    const gen = reqGen.current
    const isAll = viewMode === 'all'
    const uid = targetId || myId
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), page: String(pg) })
    if (fDir)       params.set('direction', fDir)
    if (fQ)         params.set('q', fQ)
    if (fStartDate) params.set('startDate', fStartDate)
    if (fEndDate)   params.set('endDate', fEndDate)
    if (fCategory)  params.set('category', fCategory)

    if (isAll) {
      // One request across everyone - the server merges, orders, and paginates.
      params.set('forUserIds', allUserIds.join(','))
    } else if (uid !== myId) {
      params.set('forUserId', uid)
    }

    const res = await api.get(`/ledger?${params}`)
    const data = res.data as {
      entries: LedgerEntry[]; total: number; page: number
      userIds?: string[]; requestedUserIds?: string[]; partial?: boolean
    }
    // The filters moved on while this was in flight - its rows describe a query the user is
    // no longer looking at.
    if (gen !== reqGen.current) return

    if (append) {
      // Deduping by id because page numbers address a shifting window: deleting an entry
      // while scrolled in pulls the next row back across a page boundary, and it would
      // otherwise be rendered twice with the same React key.
      setEntries(prev => {
        const seen = new Set(prev.map(e => e.id))
        return [...prev, ...data.entries.filter(e => !seen.has(e.id))]
      })
      if (data.entries.length === 0) setExhausted(true)
    } else {
      setEntries(data.entries)
      setExhausted(data.entries.length === 0)
    }
    setTotal(data.total); setPage(data.page)
    // A revoked connection is dropped server-side rather than failing the whole request,
    // so say so instead of showing an aggregate that quietly omits someone.
    setCoverage(
      isAll && data.partial && data.userIds && data.requestedUserIds
        ? { shown: data.userIds.length, asked: data.requestedUserIds.length }
        : null
    )
    // Only cache an unfiltered first page. All mode spans several users so it has no single
    // key, and any active filter would otherwise persist a narrowed set that later paints
    // as the complete ledger with no filter visible.
    const unfiltered = !fDir && !fQ && !fStartDate && !fEndDate && !fCategory
    if (!isAll && pg === 1 && unfiltered) writeTTL(cacheKey(uid), data.entries)
  }

  useEffect(() => {
    const raw = readTTL<Member[]>('sch_members', 30 * 60 * 1000)
    const valid = raw?.every(m => 'access_level' in m) ? raw : null
    if (!valid) {
      api.get('/connections/members').then(r => {
        const mems = r.data.members as Member[]
        setMembers(mems); writeTTL('sch_members', mems)
      }).catch(() => {})
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    activeFilters.current = { fDir, fQ, page: 1, targetId }
    reqGen.current++
    setLoading(true); setError(null); setExhausted(false)
    fetchEntries(1).catch(() => setError('Failed to load ledger')).finally(() => setLoading(false))
  // memberIds, not members - All mode sends every member id, so it must refetch when the
  // list arrives after first paint, but the array identity changes on every members fetch
  // and would re-fire this in every view mode.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fDir, fQ, fStartDate, fEndDate, fCategory, viewMode, memberIds])

  // Pulls the next server page onto the end of the list. Guarded by a ref rather than the
  // loadingMore state because the observer can fire several times before a re-render lands.
  async function loadMore() {
    if (loadingMoreRef.current || exhaustedRef.current) return
    if (entriesRef.current.length >= totalRef.current) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      await fetchEntries(pageRef.current + 1, true)
    } catch {
      // Leave the rows already on screen alone. Scrolling again retries, which beats
      // replacing a working list with a full-page error.
      setExhausted(true)
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }

  // Fires as the sentinel comes within 400px of the viewport.
  useEffect(() => {
    if (loading) return
    const el = sentinelRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      es => { if (es[0].isIntersecting) loadMore() },
      { rootMargin: '0px 0px 400px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  // Cascade fill. IntersectionObserver only fires on a change of intersection, so on a tall
  // screen the first 50 rows can leave the sentinel still visible and nothing would ever
  // fetch page 2. This tops up until the sentinel is pushed below the fold.
  useEffect(() => {
    if (loading || loadingMore || exhausted) return
    const el = sentinelRef.current
    if (!el) return
    if (el.getBoundingClientRect().top > window.innerHeight + 400) return
    if (entries.length < total) loadMore()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries.length, total, loading, loadingMore, exhausted])

  // Categories drive the filter dropdown, so they load with the page rather than only when
  // the record form opens, and they follow the current view - in a member or All view the
  // caller's own categories are the wrong list. Descriptions are form-only, so they stay
  // behind showForm and stay scoped to the person the entry is being written for.
  useEffect(() => {
    const params = new URLSearchParams()
    if (viewMode === 'all') params.set('forUserIds', allUserIds.join(','))
    else if (targetId && targetId !== myId) params.set('forUserId', targetId)
    api.get(`/ledger/categories?${params}`)
      .then(c => setCategories(c.data.categories))
      .catch(() => setCategories([]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, targetId, memberIds])

  useEffect(() => {
    if (!showForm) return
    api.get('/ledger/descriptions').then(d => setDescriptions(d.data.descriptions)).catch(() => {})
  }, [showForm])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null); setWarning(null); setSaving(true)
    const targetUserId = forUser.id || myId
    try {
      const res = await api.post('/ledger', {
        entry_date:  form.entry_date,
        amount:      parseFloat(form.amount),
        currency:    form.currency,
        direction:   form.direction,
        category:    form.category.trim() || undefined,
        description: form.description.trim() || undefined,
        ...(targetUserId !== myId ? { for_user_id: targetUserId } : {}),
      })
      if (res.data.warning) setWarning(res.data.warning)
      setForm({ ...BLANK_FORM }); setShowForm(false); setForUser({ id: '', label: 'Me' })
      const uid = targetUserId
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), page: '1' })
      if (uid !== myId) params.set('forUserId', uid)
      const fresh = await api.get(`/ledger?${params}`)
      const freshData = fresh.data as { entries: LedgerEntry[]; total: number; page: number }
      writeTTL(cacheKey(uid), freshData.entries)
      // Back to a single page, so cancel any in-flight scroll fetch - its rows belong to
      // the pre-insert ordering and would land as duplicates or gaps.
      reqGen.current++
      setEntries(freshData.entries)
      setTotal(freshData.total); setPage(1); setExhausted(false)
      if (viewMode !== (targetUserId === myId ? 'me' : targetUserId)) {
        setViewMode(targetUserId === myId ? 'me' : targetUserId)
      }
    } catch (err: any) {
      setFormError(err?.response?.data?.error ?? 'Failed to record entry')
    } finally { setSaving(false) }
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    setEditError(null); setSavingEdit(true)
    try {
      const res = await api.patch(`/ledger/${editing.id}`, {
        category:    editing.category    || undefined,
        description: editing.description || undefined,
      })
      setEntries(prev => prev.map(en => en.id === editing.id ? { ...en, ...res.data.entry } : en))
      setEditing(null)
    } catch (err: any) {
      setEditError(err?.response?.data?.error ?? 'Failed to update')
    } finally { setSavingEdit(false) }
  }

  async function handleDelete(id: string) {
    setDeletingId(id)
    try {
      await api.delete(`/ledger/${id}`)
      setEntries(prev => prev.filter(en => en.id !== id))
      setTotal(t => t - 1)
      if (expandedEntry === id) setExpandedEntry(null)
    } catch { alert('Failed to delete entry') }
    finally { setDeletingId(null) }
  }

  // --- Attachment functions ---

  // Files still on their way to S3. The 20-attachment cap has to count these as well as the
  // committed rows, otherwise a batch of 15 queued against 10 existing attachments would
  // look like it still had room and only discover the cap partway through the run.
  const queueFor  = (entryId: string) => uploadQueue[entryId] ?? []
  const inFlight  = (entryId: string) =>
    queueFor(entryId).filter(i => i.status === 'pending' || i.status === 'uploading').length
  const isUploading = (entryId: string) => inFlight(entryId) > 0


  async function toggleAttachments(entryId: string) {
    // The queue and its notice are keyed by entry and deliberately survive a collapse - a
    // batch started here keeps running and its failures are still waiting when the row is
    // reopened.
    if (expandedEntry === entryId) { setExpandedEntry(null); return }
    setExpandedEntry(entryId)
    if (attachmentsMap[entryId]) return
    setAttachmentsLoading(entryId)
    try {
      const res = await api.get(`/ledger/${entryId}/attachments`)
      setAttachmentsMap(m => ({ ...m, [entryId]: res.data.attachments }))
    } catch { setAttachmentsMap(m => ({ ...m, [entryId]: [] })) }
    finally { setAttachmentsLoading(null) }
  }

  function triggerFileInput(entryId: string) {
    uploadEntryRef.current = entryId
    setUploadNotice(n => ({ ...n, [entryId]: null }))
    fileInputRef.current?.click()
  }

  function triggerCameraInput(entryId: string) {
    uploadEntryRef.current = entryId
    setUploadNotice(n => ({ ...n, [entryId]: null }))
    cameraInputRef.current?.click()
  }

  async function handleExportCSV() {
    const uid = targetId || myId
    const params = new URLSearchParams()
    if (fDir)       params.set('direction', fDir)
    if (fQ)         params.set('q', fQ)
    if (fStartDate) params.set('startDate', fStartDate)
    if (fEndDate)   params.set('endDate', fEndDate)
    if (fCategory)  params.set('category', fCategory)
    // Mirrors fetchEntries so the CSV covers exactly the rows on screen.
    if (viewMode === 'all') {
      params.set('forUserIds', allUserIds.join(','))
    } else if (uid !== myId) {
      params.set('forUserId', uid)
    }
    setExporting(true)
    try {
      const res = await api.get(`/ledger/export?${params}`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data as Blob)
      const a = document.createElement('a')
      a.href = url; a.download = 'ledger-export.csv'; a.click()
      URL.revokeObjectURL(url)
      // The table warns about dropped members on screen; without this the CSV would omit
      // the same people silently.
      const partial = res.headers['x-partial-export']
      if (partial) alert(`Note: this export covers ${partial} members. A connection may have been changed or removed.`)
    } catch (err: any) {
      // Errors arrive as a Blob because of responseType, so the JSON body has to be read
      // back out - otherwise a row-cap rejection shows the same useless "Export failed".
      let msg = 'Export failed'
      try {
        const body = err?.response?.data
        if (body instanceof Blob) msg = JSON.parse(await body.text()).error ?? msg
        else if (body?.error) msg = body.error
      } catch { /* keep the generic message */ }
      alert(msg)
    }
    finally { setExporting(false) }
  }

  // Turns a picked batch into queue items. Everything that can be judged before touching the
  // network is judged here, in one pass, so the user is told up front what will not be sent
  // rather than discovering it eight files into the run.
  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? [])
    e.target.value = ''
    const entryId = uploadEntryRef.current
    if (!picked.length || !entryId) return

    setUploadNotice(n => ({ ...n, [entryId]: null }))

    // Slots count committed attachments plus anything already queued, so two batches fired
    // back to back cannot together push the entry over the cap.
    const slots = MAX_PER_ENTRY - (attachmentsMap[entryId] ?? []).length - inFlight(entryId)
    if (slots <= 0) {
      setUploadNotice(n => ({ ...n, [entryId]: `Maximum ${MAX_PER_ENTRY} attachments per entry.` }))
      return
    }

    const accepted: File[] = []
    const rejected: string[] = []
    for (const f of picked) {
      if (!ALLOWED_TYPES.has(f.type)) { rejected.push(`${f.name} (unsupported type)`); continue }
      if (f.size > MAX_FILE_SIZE)     { rejected.push(`${f.name} (over 10 MB)`); continue }
      accepted.push(f)
    }
    const overflow = accepted.length > slots ? accepted.splice(slots) : []

    const notices: string[] = []
    if (rejected.length) notices.push(`Skipped ${rejected.length}: ${rejected.join(', ')}.`)
    if (overflow.length) {
      notices.push(`${overflow.length} more not queued - only ${slots} of ${MAX_PER_ENTRY} slots left.`)
    }
    if (notices.length) setUploadNotice(n => ({ ...n, [entryId]: notices.join(' ') }))
    if (!accepted.length) return

    const items: UploadItem[] = accepted.map((file, idx) => ({
      key: `${Date.now()}-${idx}-${file.name}`,
      file,
      status: 'pending',
    }))
    setUploadQueue(q => ({ ...q, [entryId]: [...(q[entryId] ?? []), ...items] }))
    void runQueue(entryId, items)
  }

  // Sequential by decision: one file at a time, in order. That keeps the "N of M" counter
  // exact and keeps the backend's per-entry count check correct, since no two of our
  // requests are ever in flight together.
  //
  // entryId is a captured argument and is never read back off expandedEntry - collapsing the
  // row or opening a different one mid-batch must not redirect a result onto another entry.
  async function runQueue(entryId: string, items: UploadItem[]) {
    for (const item of items) {
      setUploadQueue(q => patchItem(q, entryId, item.key, { status: 'uploading', error: undefined }))
      try {
        await uploadOne(entryId, item.file)
        setUploadQueue(q => patchItem(q, entryId, item.key, { status: 'done' }))
      } catch (err: any) {
        const msg = err?.response?.data?.error ?? err?.message ?? 'Upload failed'
        setUploadQueue(q => patchItem(q, entryId, item.key, { status: 'error', error: msg }))
      }
    }
    // A file that landed is already visible in the attachment list above, so its queue row
    // would just be saying the same thing twice. Drop the successes once the batch settles
    // and keep only the failures, which still need a retry.
    setUploadQueue(q => ({ ...q, [entryId]: (q[entryId] ?? []).filter(i => i.status !== 'done') }))
  }

  // The three-step upload for one file: sign, PUT to S3, confirm. Throws on any step so
  // runQueue can mark just this item failed and carry on to the next.
  async function uploadOne(entryId: string, file: File) {
    const urlRes = await api.post(`/ledger/${entryId}/attachments/upload-url`, {
      file_name: file.name, file_size: file.size, mime_type: file.type,
    })
    const { upload_url, s3_key } = urlRes.data as { upload_url: string; s3_key: string }

    const putRes = await fetch(upload_url, {
      method: 'PUT', body: file, headers: { 'Content-Type': file.type },
    })
    if (!putRes.ok) throw new Error(`S3 upload failed: ${putRes.status}`)

    const confirmRes = await api.post(`/ledger/${entryId}/attachments`, {
      s3_key, file_name: file.name, file_size: file.size, mime_type: file.type,
    })
    const newAttach = confirmRes.data.attachment as Attachment
    setAttachmentsMap(m => ({ ...m, [entryId]: [...(m[entryId] ?? []), newAttach] }))
  }

  function retryUpload(entryId: string, key: string) {
    const item = queueFor(entryId).find(i => i.key === key)
    if (item) void runQueue(entryId, [item])
  }

  function dismissUpload(entryId: string, key: string) {
    setUploadQueue(q => ({ ...q, [entryId]: (q[entryId] ?? []).filter(i => i.key !== key) }))
  }

  async function handleViewAttachment(attachId: string) {
    try {
      const res = await api.get(`/ledger/attachments/${attachId}/url?mode=view`)
      window.open(res.data.url, '_blank', 'noopener')
    } catch { alert('Failed to get view URL') }
  }

  async function handleExportAttachment(attachId: string) {
    try {
      const res = await api.get(`/ledger/attachments/${attachId}/url?mode=export`)
      await navigator.clipboard.writeText(res.data.url)
      setCopyMsg(attachId)
      setTimeout(() => setCopyMsg(null), 2000)
    } catch { alert('Failed to get export URL') }
  }

  async function handleDeleteAttachment(attachId: string, entryId: string) {
    if (!confirm('Delete this attachment?')) return
    setDeletingAttachId(attachId)
    try {
      await api.delete(`/ledger/attachments/${attachId}`)
      setAttachmentsMap(m => ({ ...m, [entryId]: (m[entryId] ?? []).filter(a => a.id !== attachId) }))
    } catch { alert('Failed to delete attachment') }
    finally { setDeletingAttachId(null) }
  }

  const decimalsFor: Record<string, number> = { INR: 2, USD: 2, BTC: 8, ETH: 8 }
  const showOwner = viewMode === 'all'
  const canWrite  = viewMode !== 'all'
  const colCount  = 7 + (showOwner ? 1 : 0)

  return (
    <div style={S.page}>
      {/* hidden file inputs */}
      <input ref={fileInputRef} type="file" accept={ALLOWED_EXT} multiple style={{ display: 'none' }}
        onChange={handleFileSelected} />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
        onChange={handleFileSelected} />

      <div style={S.pageHeader}>
        <div>
          <h1 style={S.heading}>Ledger</h1>
          {total > 0 && (
            <p style={S.sub}>
              {entries.length < total
                ? `${entries.length.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} entries`
                : `${total.toLocaleString('en-IN')} entries`}
            </p>
          )}
        </div>
        {canWrite && (
          <button style={S.btnGold} onClick={() => { setShowForm(s => !s); setFormError(null); setWarning(null); setForUser({ id: '', label: 'Me' }) }}>
            {showForm ? 'Cancel' : '+ Record'}
          </button>
        )}
      </div>

      {members.length > 0 && (
        <div style={S.bar}>
          {([
            { key: 'me',  label: 'Me' },
            ...members.map(m => ({ key: m.id, label: m.name })),
            { key: 'all', label: 'All' },
          ] as { key: ViewMode; label: string }[]).map(v => (
            <button key={v.key} style={{ ...S.barBtn, ...(viewMode === v.key ? S.barBtnOn : {}) }}
              onClick={() => { setViewMode(v.key); setShowForm(false) }}>{v.label}</button>
          ))}
        </div>
      )}

      {viewMode === 'all' && (coverage || membersTruncated) && (
        <div style={S.warning}>
          {/* Both can be true at once - a large family with a revoked connection. */}
          {membersTruncated && (
            <div>Showing the first {MAX_USER_IDS} of {members.length + 1} members. Pick a member above to see the rest.</div>
          )}
          {coverage && (
            <div>Showing {coverage.shown} of {coverage.asked} members. A connection may have been changed or removed.</div>
          )}
        </div>
      )}

      {showForm && canWrite && (
        <div style={S.formBox}>
          <div style={S.formTitle}>Record Entry</div>
          <form onSubmit={handleSubmit}>
            {editMembers.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ ...S.label, marginBottom: 6 }}>Record for</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {[{ id: '', label: 'Me' }, ...editMembers.map(m => ({ id: m.id, label: m.name }))].map(u => (
                    <button key={u.id || 'me'} type="button"
                      style={{ ...S.barBtn, ...(forUser.id === u.id ? S.barBtnOn : {}) }}
                      onClick={() => setForUser({ id: u.id, label: u.label })}>
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={S.grid}>
              <label style={S.label}>
                Date
                <DatePicker value={form.entry_date} onChange={v => setForm(f => ({ ...f, entry_date: v }))} required />
              </label>
              <label style={S.label}>
                Direction
                <SearchSelect value={form.direction}
                  onChange={v => setForm(f => ({ ...f, direction: v }))}
                  options={[{ value: 'DR', label: 'Expense (DR)' }, { value: 'CR', label: 'Income (CR)' }]} />
              </label>
              <label style={S.label}>
                Amount ({form.currency})
                <input style={S.input} type="number" step="any" min="0.01" required
                  value={form.amount} placeholder="e.g. 5000"
                  onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
              </label>
              <label style={S.label}>
                Category
                <SearchSelect value={form.category}
                  onChange={v => setForm(f => ({ ...f, category: v }))}
                  options={categories.map(c => ({ value: c, label: c }))}
                  placeholder="e.g. Groceries" allowFreeInput />
              </label>
              <label style={S.label}>
                Description <span style={S.muted}>(optional)</span>
                <SearchSelect value={form.description}
                  onChange={v => setForm(f => ({ ...f, description: v }))}
                  options={descriptions.map(d => ({ value: d, label: d }))}
                  placeholder="e.g. Weekly grocery run" allowFreeInput />
              </label>
            </div>
            {formError && <div style={S.err}>{formError}</div>}
            <div style={{ marginTop: 14 }}>
              <button type="submit" style={S.btnGold} disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
            </div>
          </form>
        </div>
      )}

      {warning && <div style={S.warning}>{warning}</div>}

      <div style={S.filters}>
        <button style={{ ...S.dirBtn, ...(fDir === '' ? S.dirBtnOn : {}) }} onClick={() => setFDir('')}>All</button>
        <button style={{ ...S.dirBtn, ...(fDir === 'DR' ? S.dirBtnDR : {}) }} onClick={() => setFDir(fDir === 'DR' ? '' : 'DR')}>Expenses</button>
        <button style={{ ...S.dirBtn, ...(fDir === 'CR' ? S.dirBtnCR : {}) }} onClick={() => setFDir(fDir === 'CR' ? '' : 'CR')}>Income</button>
        <input style={{ ...S.input, flex: 1, minWidth: 140 }} placeholder="Search..."
          value={fQ} onChange={e => setFQ(e.target.value)} />
        {/* An explicit "All categories" option is the reset - SearchSelect has no clear
            affordance of its own, and a filter you cannot switch off is a trap. */}
        <div style={{ minWidth: 150 }}>
          <SearchSelect
            value={fCategory}
            onChange={setFCategory}
            options={[{ value: '', label: 'All categories' }, ...categories.map(c => ({ value: c, label: c }))]}
            placeholder="All categories"
          />
        </div>
        <DatePicker value={fStartDate} onChange={setFStartDate} placeholder="From" />
        <DatePicker value={fEndDate}   onChange={setFEndDate}   placeholder="To" />
        {(fStartDate || fEndDate) && (
          <button style={S.dirBtn} onClick={() => { setFStartDate(''); setFEndDate('') }}>Clear dates</button>
        )}
        <button style={S.btnSmOut} onClick={handleExportCSV} disabled={exporting}>
          {exporting ? 'Exporting...' : 'Export CSV'}
        </button>
      </div>

      {loading ? <PageLoader /> : error ? (
        <div style={S.empty}>{error}</div>
      ) : entries.length === 0 ? (
        <div style={S.empty}>No entries yet.</div>
      ) : (
        <>
          <div style={S.tableWrap}>
            <table style={S.table}>
              <thead>
                <tr>
                  {['Date', ...(showOwner ? ['Owner'] : []), 'Code', 'Type', 'Amount', 'Category', 'Description', ''].map(h => (
                    <th key={h} style={S.th}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {entries.map(en => {
                  const dec    = decimalsFor[en.currency] ?? 2
                  const isEdit = editing?.id === en.id
                  const isOwn  = en.user_id === myId
                  // Mirrors canEditUser on the server, which is what PATCH /ledger/:id,
                  // DELETE /ledger/:id and the attachment writes all check. Seeing an entry
                  // is enough to read its files; changing anything needs edit access on its
                  // owner. Gating on ownership alone hid Edit and Del on a member's entries
                  // even when the connection granted edit, so the API allowed a change the
                  // UI gave you no way to make.
                  const canModify = isOwn || editMemberIds.has(en.user_id)
                  const isOpen = expandedEntry === en.id
                  const attList = attachmentsMap[en.id] ?? []
                  const attCount = attList.length
                  const queue      = queueFor(en.id)
                  const busy       = isUploading(en.id)
                  const queueDone  = queue.filter(i => i.status === 'done').length
                  const notice     = uploadNotice[en.id]
                  // Queued files hold a slot as surely as committed ones do.
                  const slotsLeft  = MAX_PER_ENTRY - attCount - inFlight(en.id)

                  return (
                    <React.Fragment key={en.id}>
                      <tr style={{ ...S.tr, ...(isOpen ? { background: '#0F1520' } : {}) }}>
                        <td style={S.td}>{fmtDate(en.entry_date)}</td>
                        {showOwner && <td style={{ ...S.td, color: '#6B7A90', fontSize: 12 }}>{isOwn ? 'Me' : en.owner_name}</td>}
                        <td style={{ ...S.td, fontFamily: 'monospace', fontSize: 11, color: '#4A4F5E' }}>{en.entry_code}</td>
                        <td style={S.td}>
                          <span style={{ fontWeight: 700, fontSize: 11, color: en.direction === 'CR' ? '#3CB371' : '#E05555' }}>
                            {en.direction === 'CR' ? 'IN' : 'OUT'}
                          </span>
                        </td>
                        <td style={{ ...S.td, fontFamily: 'monospace', color: en.direction === 'CR' ? '#3CB371' : '#E8E8E8' }}>
                          {en.direction === 'DR' ? '-' : '+'}{en.currency} {fmtAmount(en.amount, dec)}
                        </td>
                        <td style={S.td}>
                          {isEdit
                            ? <input style={{ ...S.input, width: 120 }} value={editing.category}
                                onChange={e => setEditing(v => v && ({ ...v, category: e.target.value }))}
                                placeholder="Category" autoFocus />
                            : <span style={{ color: en.category ? '#B0B8C8' : '#4A4F5E' }}>{en.category ?? '-'}</span>}
                        </td>
                        <td style={S.td}>
                          {isEdit
                            ? <input style={{ ...S.input, width: 180 }} value={editing.description}
                                onChange={e => setEditing(v => v && ({ ...v, description: e.target.value }))}
                                placeholder="Description" />
                            : <span style={{ color: en.description ? '#B0B8C8' : '#4A4F5E' }}>{en.description ?? '-'}</span>}
                        </td>
                        <td style={{ ...S.td, whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            {/* paperclip - the entry is visible, so its attachments are readable */}
                            <button style={{ ...S.btnSmOut, ...(isOpen ? { borderColor: '#C9973A', color: '#C9973A' } : {}) }}
                              onClick={() => toggleAttachments(en.id)} title="Attachments">
                              {attCount > 0 ? `📎 ${attCount}` : '📎'}
                            </button>
                            {canModify && (isEdit ? (
                              <>
                                <button style={S.btnSm} onClick={handleEdit} disabled={savingEdit}>{savingEdit ? '...' : 'Save'}</button>
                                <button style={S.btnSmOut} onClick={() => { setEditing(null); setEditError(null) }}>Cancel</button>
                              </>
                            ) : (
                              <>
                                <button style={S.btnSmOut}
                                  onClick={() => setEditing({ id: en.id, category: en.category ?? '', description: en.description ?? '' })}>
                                  Edit
                                </button>
                                <button style={S.btnDanger}
                                  onClick={() => { if (confirm('Delete this entry? The linked bank balance change will also be removed.')) handleDelete(en.id) }}
                                  disabled={deletingId === en.id}>
                                  {deletingId === en.id ? '...' : 'Del'}
                                </button>
                              </>
                            ))}
                          </div>
                        </td>
                      </tr>

                      {/* attachment panel */}
                      {isOpen && (
                        <tr key={`${en.id}-attach`} style={{ background: '#0A0F18', borderBottom: '1px solid #1E2733' }}>
                          <td colSpan={colCount} style={{ padding: '12px 16px 16px 48px' }}>
                            {attachmentsLoading === en.id ? (
                              <span style={{ color: '#4A4F5E', fontSize: 12 }}>Loading...</span>
                            ) : (
                              <div>
                                {attList.length > 0 && (
                                  <div style={{ marginBottom: 10 }}>
                                    {attList.map(a => (
                                      <div key={a.id} style={S.attachRow}>
                                        <span style={S.attachName} title={a.file_name}>{a.file_name}</span>
                                        <span style={S.attachMeta}>{fmtSize(a.file_size)}</span>
                                        <span style={S.attachMeta}>{fmtDate(a.created_at)}</span>
                                        <div style={{ display: 'flex', gap: 6 }}>
                                          <button style={S.btnSmOut} onClick={() => handleViewAttachment(a.id)}>View</button>
                                          <button style={S.btnSmOut} onClick={() => handleExportAttachment(a.id)}>
                                            {copyMsg === a.id ? 'Copied!' : 'Export URL'}
                                          </button>
                                          {canModify && (
                                            <button style={S.btnDanger}
                                              onClick={() => handleDeleteAttachment(a.id, en.id)}
                                              disabled={deletingAttachId === a.id}>
                                              {deletingAttachId === a.id ? '...' : 'Del'}
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {attList.length === 0 && queue.length === 0 && (
                                  <div style={{ color: '#4A4F5E', fontSize: 12, marginBottom: 10 }}>No attachments yet.</div>
                                )}

                                {/* Batch progress. While the run is on this lists every file in
                                    the batch; once it settles only the failures remain, since a
                                    file that landed is already in the list above. */}
                                {queue.length > 0 && (
                                  <div style={{ marginBottom: 10 }}>
                                    <div style={{ color: '#6B7A90', fontSize: 11, marginBottom: 4 }}>
                                      {busy
                                        ? `Uploading - ${queueDone} of ${queue.length} done`
                                        : `${queue.length} file${queue.length === 1 ? '' : 's'} failed`}
                                    </div>
                                    {queue.map(i => (
                                      <div key={i.key} style={S.queueRow}>
                                        <span style={S.attachName} title={i.file.name}>{i.file.name}</span>
                                        <span style={S.attachMeta}>{fmtSize(i.file.size)}</span>
                                        <span style={i.status === 'error' ? S.queueErr : S.queueStat}>
                                          {i.status === 'uploading' ? 'Uploading...'
                                            : i.status === 'done'    ? 'Done'
                                            : i.status === 'error'   ? (i.error ?? 'Failed')
                                            : 'Queued'}
                                        </span>
                                        {i.status === 'error' && canModify && (
                                          <div style={{ display: 'flex', gap: 6 }}>
                                            <button style={S.btnSmOut} disabled={busy}
                                              onClick={() => retryUpload(en.id, i.key)}>Retry</button>
                                            <button style={S.btnSmOut}
                                              onClick={() => dismissUpload(en.id, i.key)}>Dismiss</button>
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {canModify && slotsLeft > 0 && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                    <button style={S.btnSmOut}
                                      onClick={() => triggerFileInput(en.id)}
                                      disabled={busy}>
                                      {busy ? 'Uploading...' : '📎 Files'}
                                    </button>
                                    <button style={S.btnSmOut}
                                      onClick={() => triggerCameraInput(en.id)}
                                      disabled={busy}>
                                      📷 Camera
                                    </button>
                                    <span style={{ color: '#4A4F5E', fontSize: 11 }}>
                                      PDF, JPG, PNG, WEBP, XLS, XLSX - max 10 MB each, {slotsLeft} slot{slotsLeft === 1 ? '' : 's'} left
                                    </span>
                                  </div>
                                )}
                                {notice && (
                                  <div style={{ ...S.err, marginTop: 6 }}>{notice}</div>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          {editError && <div style={S.err}>{editError}</div>}

          {/* Infinite scroll sentinel. Sits outside the table's horizontal scroll wrapper so
              it tracks the page's vertical position, not the table's. */}
          <div ref={sentinelRef} style={{ height: 1 }} />

          {loadingMore && <div style={S.scrollNote}>Loading more...</div>}
          {!loadingMore && total > PAGE_SIZE && entries.length >= total && (
            <div style={S.scrollNote}>All {total.toLocaleString('en-IN')} entries loaded</div>
          )}
          {/* Only reachable if a fetch failed - the sentinel is already past, so give an
              explicit way back rather than asking the user to scroll up and down again. */}
          {!loadingMore && exhausted && entries.length < total && (
            <div style={S.scrollNote}>
              <button style={S.btnSmOut} onClick={() => { setExhausted(false); loadMore() }}>
                Load more
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  page:       { padding: '32px 24px', width: '100%', boxSizing: 'border-box' },
  pageHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, flexWrap: 'wrap', gap: 12 },
  heading:    { fontSize: 22, fontWeight: 600, color: '#E8E8E8', margin: 0 },
  sub:        { fontSize: 12, color: '#4A4F5E', margin: '4px 0 0' },
  bar:        { display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' },
  barBtn:     { background: 'transparent', border: '1px solid #1E2733', borderRadius: 6, color: '#6B7A90', fontSize: 12, padding: '5px 14px', cursor: 'pointer', fontFamily: 'inherit' },
  barBtnOn:   { background: '#1E2733', color: '#E8E8E8', borderColor: '#2A3444' },
  formBox:    { background: '#161C26', border: '1px solid #1E2733', borderRadius: 12, padding: 24, marginBottom: 20 },
  formTitle:  { fontSize: 12, fontWeight: 600, color: '#6B7A90', textTransform: 'uppercase' as const, letterSpacing: 0.6, marginBottom: 16 },
  grid:       { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 16, alignItems: 'end' },
  label:      { display: 'flex', flexDirection: 'column' as const, gap: 6, fontSize: 12, color: '#6B7A90', fontWeight: 500 },
  input:      { background: '#0D1117', border: '1px solid #1E2733', borderRadius: 6, color: '#E8E8E8', fontSize: 13, padding: '8px 10px', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' as const },
  muted:      { color: '#4A4F5E', fontWeight: 400 },
  err:        { color: '#E05555', fontSize: 12, marginTop: 8 },
  warning:    { background: '#2A2010', border: '1px solid #6B5020', borderRadius: 8, color: '#C9973A', fontSize: 12, padding: '10px 14px', marginBottom: 16 },
  filters:    { display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' },
  dirBtn:     { background: 'transparent', border: '1px solid #1E2733', borderRadius: 6, color: '#6B7A90', fontSize: 12, padding: '6px 14px', cursor: 'pointer', fontFamily: 'inherit' },
  dirBtnOn:   { background: '#1E2733', color: '#E8E8E8' },
  dirBtnDR:   { background: '#2A1515', border: '1px solid #6B2020', color: '#E05555' },
  dirBtnCR:   { background: '#152A1E', border: '1px solid #206B3A', color: '#3CB371' },
  tableWrap:  { overflowX: 'auto' as const, width: '100%' },
  table:      { width: '100%', borderCollapse: 'collapse' as const, fontSize: 13, minWidth: 600 },
  th:         { textAlign: 'left' as const, color: '#4A4F5E', fontWeight: 500, fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: 0.5, padding: '6px 12px', borderBottom: '1px solid #1E2733', whiteSpace: 'nowrap' as const },
  tr:         { borderBottom: '1px solid #111820' },
  td:         { padding: '10px 12px', color: '#B0B8C8', verticalAlign: 'middle' as const, whiteSpace: 'nowrap' as const },
  empty:      { color: '#4A4F5E', fontSize: 13, padding: '32px 0' },
  btnGold:    { background: '#C9973A', border: 'none', borderRadius: 6, color: '#0D1117', fontSize: 13, fontWeight: 600, padding: '8px 18px', cursor: 'pointer', fontFamily: 'inherit' },
  btnSm:      { background: '#C9973A', border: 'none', borderRadius: 4, color: '#0D1117', fontSize: 11, fontWeight: 600, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit' },
  btnSmOut:   { background: 'transparent', border: '1px solid #1E2733', borderRadius: 4, color: '#6B7A90', fontSize: 11, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit' },
  btnDanger:  { background: 'transparent', border: '1px solid #4A1515', borderRadius: 4, color: '#E05555', fontSize: 11, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit' },
  pager:      { display: 'flex', gap: 12, alignItems: 'center', marginTop: 20, justifyContent: 'center' },
  scrollNote: { display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 16, minHeight: 32, color: '#6B7A90', fontSize: 12 },
  attachRow:  { display: 'flex', alignItems: 'center', gap: 12, padding: '6px 0', borderBottom: '1px solid #0F1520' },
  attachName: { color: '#B0B8C8', fontSize: 12, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const, maxWidth: 260 },
  attachMeta: { color: '#4A4F5E', fontSize: 11, whiteSpace: 'nowrap' as const },
  // Wraps, unlike attachRow: a status cell can hold a full error sentence, which would
  // otherwise push the row wider than a phone screen.
  queueRow:   { display: 'flex', alignItems: 'center', gap: 12, padding: '6px 0', borderBottom: '1px solid #0F1520', flexWrap: 'wrap' as const },
  queueStat:  { color: '#6B7A90', fontSize: 11 },
  queueErr:   { color: '#E05555', fontSize: 11 },
}
