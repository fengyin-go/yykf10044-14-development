import type { EntryRow } from '@/data/types'

// 覆根整床领材：一个批单一床，批单下每个袋号一行，跟踪从供苗出库到覆根完工的实物去向。
export const MODULE = 'mulchreq'
export const ENTITY = '领材袋'
export const NAME = '覆根领材'
export const OPERATION_TERM = '手机签收'
export const FIELDS = ['领料批单', '苗床编号', '袋号', '供应批次', '实铺厚度厘米', '登记编号', '负责人', '附注']
export const REQUIRED_FIELDS = ['领料批单', '苗床编号', '袋号']
export const STATUS_ORDER = ['待领取', '已签收', '已使用', '退回中', '已退仓']
export const ACTION_RULES: Record<string, string> = { 手机签收: '已签收', 登记退回: '退回中', 确认退仓: '已退仓' }

const TERMINAL_STATUSES = ['已使用', '已退仓']

// 手机端离线产生、恢复网络后回传的事件。
export type PhoneEventType = '签收' | '使用' | '退回'
export type SyncEvent = {
  id: string
  device: string
  bag: string
  type: PhoneEventType
  thickness?: number
  reason?: string
  at: string
}

// 已铺入的袋被发现受潮时留下的复做待办。
export type ReworkItem = {
  批单: string
  苗床: string
  袋号: string
  原因: string
  状态: string
}

export type ApplyOutcome = 'applied' | 'duplicate' | 'conflict' | 'rejected'

export type ApplyResult = {
  rows: EntryRow[]
  outcome: ApplyOutcome
  message: string
  rework?: ReworkItem
}

export type WarehouseResult = {
  ok: boolean
  rows: EntryRow[]
  message: string
  rework?: ReworkItem
}

export type SlipInput = {
  批单: string
  苗床: string
  需求袋数: number
  目标厚度厘米: number
  袋号列表: string[]
  批次: string
  负责人: string
}

// 一床一票的核对结果：供苗出库与覆根完工按实物使用和退料结果对账。
export type SlipSummary = {
  批单: string
  苗床: string
  需求袋数: number
  目标厚度厘米: number
  出库袋号: string[]
  合格实领袋号: string[]
  已使用: { 袋号: string; 厚度: string; 受潮: boolean }[]
  退回袋号: string[]
  签收待铺袋号: string[]
  在途袋号: string[]
  平衡: boolean
  完工: boolean
  可完工: boolean
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

function isTerminal(status: string): boolean {
  return TERMINAL_STATUSES.includes(status)
}

function withStatus(row: EntryRow, status: string, extra: Record<string, string | number | boolean> = {}): EntryRow {
  return { ...row, ...extra, status, pending: !isTerminal(status) }
}

export function findBagIndex(rows: EntryRow[], bag: string): number {
  return rows.findIndex((row) => String(row['袋号'] ?? '') === bag)
}

function replaceRow(rows: EntryRow[], index: number, row: EntryRow): EntryRow[] {
  const next = [...rows]
  next[index] = row
  return next
}

function appendNote(row: EntryRow, note: string): string {
  const base = String(row['附注'] ?? '').trim()
  return base ? `${base}；${note}` : note
}

// 合格实领：现场已签收或已铺入，且没有受潮标记；退回中和已退仓的不算。
function isQualified(row: EntryRow): boolean {
  return (row.status === '已签收' || row.status === '已使用') && row['受潮标记'] !== true
}

// 应用一条手机回传事件。同一个袋号跨设备重传时状态机幂等，不会重复扣减。
export function applyPhoneEvent(rows: EntryRow[], event: SyncEvent): ApplyResult {
  const index = findBagIndex(rows, event.bag)
  if (index < 0) {
    return { rows, outcome: 'rejected', message: `袋号 ${event.bag} 没有供苗出库记录，手机${event.type}被拒` }
  }
  const row = rows[index]
  const status = String(row.status)
  if (event.type === '签收') {
    if (status === '待领取') {
      return { rows: replaceRow(rows, index, withStatus(row, '已签收')), outcome: 'applied', message: `${event.bag} 已扫码签收` }
    }
    return { rows, outcome: 'duplicate', message: `重复扫码：${event.bag} 当前「${status}」，签收不重复生效` }
  }
  if (event.type === '使用') {
    const cm = Number(event.thickness)
    if (!Number.isFinite(cm) || cm <= 0) {
      return { rows, outcome: 'rejected', message: `${event.bag} 登记使用需要填写大于 0 的实铺厚度` }
    }
    if (status === '待领取' || status === '已签收') {
      const updated = withStatus(row, '已使用', { 实铺厚度厘米: String(cm) })
      return { rows: replaceRow(rows, index, updated), outcome: 'applied', message: `${event.bag} 已铺入 ${row['苗床编号']} 苗床，实铺 ${cm} 厘米` }
    }
    if (status === '已使用') {
      return { rows, outcome: 'duplicate', message: `重复扫码：${event.bag} 已铺入 ${row['苗床编号']}，使用不重复扣减` }
    }
    return { rows, outcome: 'conflict', message: `${event.bag} 已${status}，现场使用登记与退料结果冲突，以退料为准` }
  }
  const reason = event.reason?.trim() || '受潮'
  if (status === '待领取' || status === '已签收') {
    const updated = withStatus(row, '退回中', { 附注: appendNote(row, `退回原因：${reason}`) })
    return { rows: replaceRow(rows, index, updated), outcome: 'applied', message: `${event.bag} 退回已登记（${reason}），待仓管确认` }
  }
  if (status === '退回中' || status === '已退仓') {
    return { rows, outcome: 'duplicate', message: `重复扫码：${event.bag} 已在退料流程（${status}），不重复扣减` }
  }
  // 已铺入的袋不能按退回处理：保留所到苗床和实际厚度，留下复做待办。
  const updated: EntryRow = { ...row, 受潮标记: reason.includes('受潮') ? true : row['受潮标记'], abnormal: true }
  const rework: ReworkItem = {
    批单: String(row['领料批单'] ?? ''),
    苗床: String(row['苗床编号'] ?? ''),
    袋号: event.bag,
    原因: `退回登记时袋已铺入（${reason}），保留真实用途并安排复做`,
    状态: '待复做',
  }
  return {
    rows: replaceRow(rows, index, updated),
    outcome: 'conflict',
    message: `${event.bag} 已铺入 ${row['苗床编号']}，不能按退回处理，已生成复做待办`,
    rework,
  }
}

// 仓管登记受潮。已铺入的保留真实用途并生成复做待办。
export function warehouseMarkDamp(rows: EntryRow[], bag: string): WarehouseResult {
  const index = findBagIndex(rows, bag)
  if (index < 0) {
    return { ok: false, rows, message: `袋号 ${bag} 没有供苗出库记录` }
  }
  const row = rows[index]
  if (row['受潮标记'] === true) {
    return { ok: true, rows, message: `${bag} 已登记过受潮，不重复登记` }
  }
  const updated: EntryRow = { ...row, 受潮标记: true, abnormal: true, 附注: appendNote(row, '仓管登记受潮') }
  const next = replaceRow(rows, index, updated)
  if (row.status === '已使用') {
    const rework: ReworkItem = {
      批单: String(row['领料批单'] ?? ''),
      苗床: String(row['苗床编号'] ?? ''),
      袋号: bag,
      原因: '受潮登记时袋已铺入，保留真实用途，需起出复做',
      状态: '待复做',
    }
    return { ok: true, rows: next, message: `${bag} 已铺入 ${row['苗床编号']}，受潮登记保留真实用途并生成复做待办，不能按退货处理`, rework }
  }
  return { ok: true, rows: next, message: `${bag} 受潮已登记，待现场退回或退仓确认` }
}

// 仓管确认收到退袋。已铺入的袋以实物使用为准，不能当成仓里收到的退货。
export function warehouseConfirmReturn(rows: EntryRow[], bag: string): WarehouseResult {
  const index = findBagIndex(rows, bag)
  if (index < 0) {
    return { ok: false, rows, message: `袋号 ${bag} 没有供苗出库记录` }
  }
  const row = rows[index]
  if (row.status === '已使用') {
    const rework: ReworkItem = {
      批单: String(row['领料批单'] ?? ''),
      苗床: String(row['苗床编号'] ?? ''),
      袋号: bag,
      原因: '退袋确认时袋已铺入，保留真实用途，需复做',
      状态: '待复做',
    }
    return { ok: false, rows, message: `${bag} 已铺入 ${row['苗床编号']} 苗床，以实物使用为准，不能当成仓里收到的退货`, rework }
  }
  if (row.status === '已退仓') {
    return { ok: true, rows, message: `${bag} 已在仓，重复确认不再扣减` }
  }
  const updated = withStatus(row, '已退仓', { 附注: appendNote(row, '仓管确认收到退袋') })
  return { ok: true, rows: replaceRow(rows, index, updated), message: `${bag} 退袋已收妥，登记已退仓` }
}

// 供苗区补发：新材料不够时在原批单上补一袋出库，袋号全台账唯一。
export function warehouseReissue(rows: EntryRow[], slip: string, bag: string, batch: string, actor: string): WarehouseResult {
  const slipRows = rows.filter((row) => row['领料批单'] === slip)
  if (!slipRows.length) {
    return { ok: false, rows, message: `没有找到领料批单 ${slip}` }
  }
  const bagNo = bag.trim()
  if (!bagNo) {
    return { ok: false, rows, message: '补发需要填写新袋号' }
  }
  if (findBagIndex(rows, bagNo) >= 0) {
    return { ok: false, rows, message: `袋号 ${bagNo} 已存在，补发不能使用重复袋号` }
  }
  if (!batch.trim()) {
    return { ok: false, rows, message: '补发需要填写供应批次' }
  }
  const first = slipRows[0]
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    status: '待领取',
    pending: true,
    abnormal: false,
    领料批单: slip,
    苗床编号: first['苗床编号'],
    袋号: bagNo,
    供应批次: batch.trim(),
    实铺厚度厘米: '',
    登记编号: `MREQ-${String(id).padStart(4, '0')}`,
    负责人: actor.trim() || '供苗区',
    附注: `供苗区补发（${batch.trim()}批）`,
    需求袋数: first['需求袋数'] ?? 0,
    目标厚度厘米: first['目标厚度厘米'] ?? 0,
    受潮标记: false,
    完工标记: false,
  }
  return { ok: true, rows: [...rows, entry], message: `${bagNo} 已补发出库到批单 ${slip}，等待现场领取` }
}

// 施工人整床批量领材：一张批单登记一床所需的全部袋号，袋号全台账唯一。
export function createSlipRows(rows: EntryRow[], input: SlipInput): WarehouseResult {
  const bed = input.苗床.trim()
  if (!bed) {
    return { ok: false, rows, message: '整床领材需要填写苗床编号' }
  }
  const slip = input.批单.trim()
  if (!slip) {
    return { ok: false, rows, message: '整床领材需要领料批单号' }
  }
  if (rows.some((row) => row['领料批单'] === slip)) {
    return { ok: false, rows, message: `领料批单 ${slip} 已存在，不能重复登记` }
  }
  const bags = input.袋号列表.map((bag) => bag.trim()).filter(Boolean)
  if (!bags.length) {
    return { ok: false, rows, message: '整床领材至少需要登记一个袋号' }
  }
  const dupInList = [...new Set(bags.filter((bag, i) => bags.indexOf(bag) !== i))]
  if (dupInList.length) {
    return { ok: false, rows, message: `批单内袋号重复：${dupInList.join('、')}` }
  }
  const clash = bags.filter((bag) => findBagIndex(rows, bag) >= 0)
  if (clash.length) {
    return { ok: false, rows, message: `袋号 ${clash.join('、')} 已有出库记录，不能重复登记` }
  }
  if (!Number.isFinite(input.需求袋数) || input.需求袋数 < 1) {
    return { ok: false, rows, message: '需求袋数至少 1 袋' }
  }
  if (!Number.isFinite(input.目标厚度厘米) || input.目标厚度厘米 <= 0) {
    return { ok: false, rows, message: '目标厚度要大于 0 厘米' }
  }
  if (!input.批次.trim()) {
    return { ok: false, rows, message: '整床领材需要填写供应批次' }
  }
  const baseId = Math.max(0, ...rows.map((row) => Number(row.id) || 0))
  const entries: EntryRow[] = bags.map((bag, i) => {
    const id = baseId + i + 1
    return {
      id,
      status: '待领取',
      pending: true,
      abnormal: false,
      领料批单: slip,
      苗床编号: bed,
      袋号: bag,
      供应批次: input.批次.trim(),
      实铺厚度厘米: '',
      登记编号: `MREQ-${String(id).padStart(4, '0')}`,
      负责人: input.负责人.trim() || '施工组',
      附注: `${input.批次.trim()}批出库待领`,
      需求袋数: input.需求袋数,
      目标厚度厘米: input.目标厚度厘米,
      受潮标记: false,
      完工标记: false,
    }
  })
  return { ok: true, rows: [...rows, ...entries], message: `批单 ${slip} 已登记：${bed} 苗床整床领材 ${bags.length} 袋（${input.批次.trim()}批）` }
}

// 整床完工：合格实领（已使用且未受潮）达到需求袋数才允许完工，
// 完工把覆盖厚度写进覆根记录；各批单互相独立，一床完工不阻塞另一床补领。
export function completeBed(
  rows: EntryRow[],
  mulchRows: EntryRow[],
  slip: string,
  cm: number,
  actor: string,
  today: string,
): { ok: boolean; rows: EntryRow[]; mulchRows: EntryRow[]; message: string } {
  const slipRows = rows.filter((row) => row['领料批单'] === slip)
  if (!slipRows.length) {
    return { ok: false, rows, mulchRows, message: `没有找到领料批单 ${slip}` }
  }
  if (slipRows.some((row) => row['完工标记'] === true)) {
    return { ok: false, rows, mulchRows, message: `批单 ${slip} 已完工，不重复登记` }
  }
  const need = Number(slipRows[0]['需求袋数']) || 0
  const qualifiedUsed = slipRows.filter((row) => row.status === '已使用' && row['受潮标记'] !== true)
  if (!need || qualifiedUsed.length < need) {
    return {
      ok: false,
      rows,
      mulchRows,
      message: `${slipRows[0]['苗床编号']} 苗床合格实领 ${qualifiedUsed.length}/${need} 袋，材料不够，请交供苗区补发后再完工`,
    }
  }
  if (!Number.isFinite(cm) || cm <= 0) {
    return { ok: false, rows, mulchRows, message: '完工需要填写大于 0 的覆盖厚度' }
  }
  const nextRows = rows.map((row) => (row['领料批单'] === slip ? { ...row, 完工标记: true } : row))
  const bed = String(slipRows[0]['苗床编号'] ?? '')
  const bags = qualifiedUsed.map((row) => String(row['袋号'] ?? ''))
  const batches = [...new Set(qualifiedUsed.map((row) => String(row['供应批次'] ?? '')))].filter(Boolean)
  const id = Math.max(0, ...mulchRows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    覆根日期: today,
    覆盖材料: `${batches.join('、')}批覆盖材料`,
    覆盖厚度: `${cm}厘米`,
    覆盖面积: `${bed}苗床`,
    登记编号: `MULC-${String(id).padStart(4, '0')}`,
    负责人: actor.trim() || String(slipRows[0]['负责人'] ?? ''),
    附注: `批单 ${slip} 整床完工，实领合格袋：${bags.join('、')}`,
  }
  return {
    ok: true,
    rows: nextRows,
    mulchRows: [...mulchRows, entry],
    message: `${bed} 苗床覆根完工，覆盖厚度 ${cm} 厘米，实领合格 ${qualifiedUsed.length} 袋（${bags.join('、')}）`,
  }
}

// 按批单核对：出库 = 已使用 + 退回 + 签收待铺 + 在途，退回的袋不算进厚度。
export function bedReconciliation(rows: EntryRow[], slip: string): SlipSummary {
  const slipRows = rows.filter((row) => row['领料批单'] === slip)
  const first = slipRows[0]
  const used = slipRows.filter((row) => row.status === '已使用')
  const returned = slipRows.filter((row) => row.status === '退回中' || row.status === '已退仓')
  const signed = slipRows.filter((row) => row.status === '已签收')
  const pending = slipRows.filter((row) => row.status === '待领取')
  const need = Number(first?.['需求袋数']) || 0
  const qualifiedUsed = used.filter((row) => row['受潮标记'] !== true)
  const done = slipRows.some((row) => row['完工标记'] === true)
  return {
    批单: slip,
    苗床: String(first?.['苗床编号'] ?? ''),
    需求袋数: need,
    目标厚度厘米: Number(first?.['目标厚度厘米']) || 0,
    出库袋号: slipRows.map((row) => String(row['袋号'] ?? '')),
    合格实领袋号: slipRows.filter(isQualified).map((row) => String(row['袋号'] ?? '')),
    已使用: used.map((row) => ({
      袋号: String(row['袋号'] ?? ''),
      厚度: String(row['实铺厚度厘米'] ?? ''),
      受潮: row['受潮标记'] === true,
    })),
    退回袋号: returned.map((row) => String(row['袋号'] ?? '')),
    签收待铺袋号: signed.map((row) => String(row['袋号'] ?? '')),
    在途袋号: pending.map((row) => String(row['袋号'] ?? '')),
    平衡: slipRows.length === used.length + returned.length + signed.length + pending.length,
    完工: done,
    可完工: !done && need > 0 && qualifiedUsed.length >= need,
  }
}

// 共享工作台的动作入口：走同一套状态机，不直接改状态。
export function runRowAction(rows: EntryRow[], index: number, action: string): { ok: boolean; message: string; rows: EntryRow[] } {
  const row = rows[index]
  if (!row) {
    return { ok: false, message: '没有找到这条领材记录', rows }
  }
  const bag = String(row['袋号'] ?? '')
  if (action === '手机签收' || action === '登记退回') {
    const event: SyncEvent = {
      id: `workbench-${bag}-${action}`,
      device: '工作台',
      bag,
      type: action === '手机签收' ? '签收' : '退回',
      reason: '受潮',
      at: new Date().toISOString(),
    }
    const result = applyPhoneEvent(rows, event)
    return { ok: result.outcome === 'applied', message: result.message, rows: result.rows }
  }
  if (action === '确认退仓') {
    const result = warehouseConfirmReturn(rows, bag)
    return { ok: result.ok, message: result.message, rows: result.rows }
  }
  return { ok: false, message: `覆根领材没有登记「${action}」这个动作`, rows }
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
