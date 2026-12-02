import { listRows, resetRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'
import {
  MODULE,
  applyPhoneEvent,
  bedReconciliation,
  completeBed as completeBedRows,
  createSlipRows,
  findBagIndex,
  warehouseConfirmReturn as confirmReturnRows,
  warehouseMarkDamp as markDampRows,
  warehouseReissue as reissueRows,
} from '@/domain/mulchreq'
import type { ReworkItem, SlipInput, SlipSummary, SyncEvent } from '@/domain/mulchreq'

// 手机离线队列与同步结果单独存一份，和领材台账（local-store 的 mulchreq）分开。
const SYNC_KEY = 'nursery-marker:mulchreq-sync'

export type DuplicateLog = { 事件编号: string; 袋号: string; 类型: string; 说明: string; at: string }
export type ConflictLog = { 事件编号: string; 袋号: string; 说明: string; at: string }

type SyncState = {
  seq: number
  outbox: SyncEvent[]
  appliedIds: string[]
  duplicates: DuplicateLog[]
  conflicts: ConflictLog[]
  rework: ReworkItem[]
}

export type SyncSummary = ActionResult & { applied: number; duplicated: number; conflicted: number }

const EMPTY_STATE: SyncState = { seq: 0, outbox: [], appliedIds: [], duplicates: [], conflicts: [], rework: [] }

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

let syncCache: SyncState | null = null

function loadSync(): SyncState {
  if (syncCache) {
    return syncCache
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    const raw = window.localStorage.getItem(SYNC_KEY)
    if (raw) {
      try {
        syncCache = { ...clone(EMPTY_STATE), ...(JSON.parse(raw) as Partial<SyncState>) }
        return syncCache
      } catch {
        window.localStorage.removeItem(SYNC_KEY)
      }
    }
  }
  syncCache = clone(EMPTY_STATE)
  return syncCache
}

function saveSync(state: SyncState): void {
  syncCache = state
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(SYNC_KEY, JSON.stringify(state))
  }
}

export function resetSyncState(): void {
  syncCache = null
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(SYNC_KEY)
  }
}

function now(): string {
  return new Date().toISOString()
}

function addRework(items: ReworkItem[], item: ReworkItem): ReworkItem[] {
  if (items.some((existing) => existing.袋号 === item.袋号 && existing.状态 === '待复做')) {
    return items
  }
  return [...items, item]
}

// ---- 查询 ----

export function ledger(): EntryRow[] {
  return listRows(MODULE)
}

export function slipNumbers(): string[] {
  const seen: string[] = []
  for (const row of listRows(MODULE)) {
    const slip = String(row['领料批单'] ?? '')
    if (slip && !seen.includes(slip)) {
      seen.push(slip)
    }
  }
  return seen
}

export function slipSummaries(): SlipSummary[] {
  const rows = listRows(MODULE)
  return slipNumbers().map((slip) => bedReconciliation(rows, slip))
}

export function outboxEvents(): SyncEvent[] {
  return loadSync().outbox
}

export function duplicateLogs(): DuplicateLog[] {
  return loadSync().duplicates
}

export function conflictLogs(): ConflictLog[] {
  return loadSync().conflicts
}

export function reworkItems(): ReworkItem[] {
  return loadSync().rework
}

// ---- 手机领料操作：离线时先存本机队列，恢复网络后同步 ----

function enqueue(device: string, bag: string, type: SyncEvent['type'], extra: Partial<SyncEvent>, online: boolean): ActionResult {
  const name = device.trim() || '手机'
  const bagNo = bag.trim()
  if (!bagNo) {
    return { ok: false, message: '请先扫或填写袋号' }
  }
  if (findBagIndex(listRows(MODULE), bagNo) < 0) {
    return { ok: false, message: `袋号 ${bagNo} 没有供苗出库记录，不能扫码登记` }
  }
  const state = loadSync()
  const event: SyncEvent = { id: `${name}-${state.seq + 1}`, device: name, bag: bagNo, type, ...extra, at: now() }
  saveSync({ ...state, seq: state.seq + 1, outbox: [...state.outbox, event] })
  if (online) {
    return syncOutbox()
  }
  return { ok: true, message: `已存入本机离线队列：${bagNo} ${type}，恢复网络后同步` }
}

export function phoneScan(device: string, bag: string, online: boolean): ActionResult {
  return enqueue(device, bag, '签收', {}, online)
}

export function phoneUse(device: string, bag: string, thickness: number, online: boolean): ActionResult {
  if (!Number.isFinite(thickness) || thickness <= 0) {
    return { ok: false, message: '登记使用需要填写大于 0 的实铺厚度' }
  }
  return enqueue(device, bag, '使用', { thickness }, online)
}

export function phoneReturn(device: string, bag: string, reason: string, online: boolean): ActionResult {
  return enqueue(device, bag, '退回', { reason: reason.trim() || '受潮' }, online)
}

// 恢复同步：按顺序应用离线队列。同一事件重传、同一袋号跨机重扫都只生效一次。
export function syncOutbox(): SyncSummary {
  const state = loadSync()
  if (!state.outbox.length) {
    return { ok: true, message: '没有待同步的手机记录', applied: 0, duplicated: 0, conflicted: 0 }
  }
  let rows = listRows(MODULE)
  let applied = 0
  let duplicated = 0
  let conflicted = 0
  let duplicates = [...state.duplicates]
  let conflicts = [...state.conflicts]
  let rework = [...state.rework]
  const appliedIds = [...state.appliedIds]
  for (const event of state.outbox) {
    if (appliedIds.includes(event.id)) {
      duplicated += 1
      duplicates = [...duplicates, { 事件编号: event.id, 袋号: event.bag, 类型: event.type, 说明: '同一事件重传，已忽略，不重复扣减', at: now() }]
      continue
    }
    const result = applyPhoneEvent(rows, event)
    rows = result.rows
    appliedIds.push(event.id)
    if (result.outcome === 'applied') {
      applied += 1
    } else if (result.outcome === 'duplicate') {
      duplicated += 1
      duplicates = [...duplicates, { 事件编号: event.id, 袋号: event.bag, 类型: event.type, 说明: result.message, at: now() }]
    } else {
      conflicted += 1
      conflicts = [...conflicts, { 事件编号: event.id, 袋号: event.bag, 说明: result.message, at: now() }]
      if (result.rework) {
        rework = addRework(rework, result.rework)
      }
    }
  }
  saveRows(MODULE, rows)
  saveSync({ ...state, outbox: [], appliedIds, duplicates, conflicts, rework })
  return { ok: true, message: `同步完成：生效 ${applied} 条，重复 ${duplicated} 条，冲突 ${conflicted} 条`, applied, duplicated, conflicted }
}

// ---- 仓管（供苗区）：直接落在台账上 ----

export function warehouseMarkDamp(bag: string): ActionResult {
  const result = markDampRows(listRows(MODULE), bag.trim())
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  saveRows(MODULE, result.rows)
  if (result.rework) {
    const state = loadSync()
    saveSync({ ...state, rework: addRework(state.rework, result.rework) })
  }
  return { ok: true, message: result.message }
}

export function warehouseConfirmReturn(bag: string): ActionResult {
  const result = confirmReturnRows(listRows(MODULE), bag.trim())
  if (result.rework) {
    const state = loadSync()
    saveSync({ ...state, rework: addRework(state.rework, result.rework) })
  }
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  saveRows(MODULE, result.rows)
  return { ok: true, message: result.message }
}

export function warehouseReissue(slip: string, bag: string, batch: string, actor: string): ActionResult {
  const result = reissueRows(listRows(MODULE), slip, bag, batch, actor)
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  saveRows(MODULE, result.rows)
  return { ok: true, message: result.message }
}

// ---- 整床领材登记与完工 ----

function nextSlipNo(rows: EntryRow[], bed: string): string {
  const count = new Set(rows.filter((row) => row['苗床编号'] === bed).map((row) => String(row['领料批单']))).size
  return `REQ-${bed || 'X'}-${String(count + 1).padStart(3, '0')}`
}

export function createSlip(input: SlipInput): ActionResult {
  const rows = listRows(MODULE)
  const slip = input.批单.trim() || nextSlipNo(rows, input.苗床.trim())
  const result = createSlipRows(rows, { ...input, 批单: slip })
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  saveRows(MODULE, result.rows)
  return { ok: true, message: result.message }
}

export function completeBed(slip: string, cm: number, actor: string): ActionResult {
  const result = completeBedRows(listRows(MODULE), listRows('mulch'), slip, cm, actor, now().slice(0, 10))
  if (!result.ok) {
    return { ok: false, message: result.message }
  }
  saveRows(MODULE, result.rows)
  saveRows('mulch', result.mulchRows)
  return { ok: true, message: result.message }
}

export function resolveRework(bag: string): ActionResult {
  const state = loadSync()
  const item = state.rework.find((entry) => entry.袋号 === bag && entry.状态 === '待复做')
  if (!item) {
    return { ok: false, message: `${bag} 没有待复做事项` }
  }
  saveSync({ ...state, rework: state.rework.map((entry) => (entry === item ? { ...entry, 状态: '已复做' } : entry)) })
  return { ok: true, message: `${bag} 复做已办结` }
}

export function resetAll(): void {
  resetRows(MODULE)
  resetSyncState()
}
