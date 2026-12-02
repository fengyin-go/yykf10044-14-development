// 覆根整床领材的端到端场景测试。
// 运行：npm test（先用 esbuild 打包，再交给 node --test）。
import test from 'node:test'
import assert from 'node:assert/strict'

import { listRows, resetRows } from '../src/data/local-store'
import type { EntryRow } from '../src/data/types'
import * as svc from '../src/api/mulchreq-service'

function fresh(): void {
  resetRows('mulchreq')
  resetRows('mulch')
  svc.resetSyncState()
}

function bag(no: string): EntryRow {
  const row = listRows('mulchreq').find((entry) => entry['袋号'] === no)
  assert.ok(row, `台账里应该有袋号 ${no}`)
  return row
}

function recon(slip: string) {
  const summary = svc.slipSummaries().find((item) => item.批单 === slip)
  assert.ok(summary, `应该有批单 ${slip} 的核对结果`)
  return summary
}

function f1MulchRecord(): EntryRow {
  const record = listRows('mulch').find((entry) => String(entry['覆盖面积']).includes('F1'))
  assert.ok(record, '覆根记录里应该有 F1 的完工记录')
  return record
}

test('主流程：A04 受潮退回、B16 补发，F1 完工与 F2 补领互不阻塞', () => {
  fresh()
  // F1 先领 A01、A02 并施工，完工 4 厘米。
  assert.ok(svc.phoneScan('手机F1', 'A01', true).ok)
  assert.ok(svc.phoneScan('手机F1', 'A02', true).ok)
  assert.ok(svc.phoneUse('手机F1', 'A01', 4, true).ok)
  assert.ok(svc.phoneUse('手机F1', 'A02', 4, true).ok)
  const done1 = svc.completeBed('REQ-F1-001', 4, '施工一组')
  assert.ok(done1.ok, done1.message)
  assert.equal(f1MulchRecord()['覆盖厚度'], '4厘米')

  // F2 接手人离线扫了 A03、A04，供苗侧还没看到签收。
  assert.ok(svc.phoneScan('手机F2', 'A03', false).ok)
  assert.ok(svc.phoneScan('手机F2', 'A04', false).ok)
  assert.equal(svc.outboxEvents().length, 2)
  assert.equal(bag('A03').status, '待领取')
  assert.equal(bag('A04').status, '待领取')

  // 供苗侧登记 A04 受潮并补送 B16（F1 已完工不阻塞 F2 补领）。
  assert.ok(svc.warehouseMarkDamp('A04').ok)
  assert.equal(bag('A04')['受潮标记'], true)
  assert.ok(svc.warehouseReissue('REQ-F2-001', 'B16', 'B', '供苗区').ok)
  assert.equal(bag('B16').status, '待领取')

  // F2 手机离线确认只铺了 A03，原 A04 交回仓管。
  assert.ok(svc.phoneUse('手机F2', 'A03', 4, false).ok)
  assert.ok(svc.phoneReturn('手机F2', 'A04', '受潮', false).ok)
  assert.equal(svc.outboxEvents().length, 4)

  // 仓管用供苗记录提交 A04 受潮且已收到退袋。
  const confirmed = svc.warehouseConfirmReturn('A04')
  assert.ok(confirmed.ok, confirmed.message)
  assert.equal(bag('A04').status, '已退仓')

  // 恢复两端同步：A03 签收+铺用生效；A04 的迟到签收/退回幂等，不重复扣减。
  const sync = svc.syncOutbox()
  assert.ok(sync.ok)
  assert.equal(bag('A03').status, '已使用')
  assert.equal(bag('A03')['实铺厚度厘米'], '4')
  assert.equal(bag('A04').status, '已退仓')
  assert.ok(svc.duplicateLogs().length >= 2, 'A04 的迟到签收与退回应记为重复扫码')

  // 覆根页面接着领取 B16 并铺入，F2 完工。
  assert.ok(svc.phoneScan('手机F2', 'B16', true).ok)
  assert.ok(svc.phoneUse('手机F2', 'B16', 4, true).ok)
  const done2 = svc.completeBed('REQ-F2-001', 4, '施工二组')
  assert.ok(done2.ok, done2.message)

  // 核对 F2：两袋合格实领（A03、B16），A04 已退且没算进厚度，账实平衡。
  const summary = recon('REQ-F2-001')
  assert.deepEqual([...summary.合格实领袋号].sort(), ['A03', 'B16'])
  assert.ok(summary.退回袋号.includes('A04'))
  assert.ok(summary.已使用.every((used) => used.袋号 !== 'A04'), 'A04 已退，不能算进厚度')
  assert.equal(summary.平衡, true)
  assert.equal(summary.完工, true)

  // F1 原完工不受影响。
  assert.equal(f1MulchRecord()['覆盖厚度'], '4厘米')
  assert.equal(f1MulchRecord().status, '已确认')
  assert.equal(bag('A01').status, '已使用')
  assert.equal(bag('A01')['完工标记'], true)
  assert.equal(bag('A02')['完工标记'], true)

  // 重复扫码：A03 再扫一次只记重复，不重复扣减。
  const before = svc.duplicateLogs().length
  svc.phoneScan('手机F2', 'A03', true)
  assert.equal(bag('A03').status, '已使用')
  assert.ok(svc.duplicateLogs().length > before)
})

test('分支：F2 撤回前已铺入 A04，保留真实用途和复做待办，不算仓里退货', () => {
  fresh()
  // F1 照常完工 4 厘米。
  assert.ok(svc.phoneScan('手机F1', 'A01', true).ok)
  assert.ok(svc.phoneScan('手机F1', 'A02', true).ok)
  assert.ok(svc.phoneUse('手机F1', 'A01', 4, true).ok)
  assert.ok(svc.phoneUse('手机F1', 'A02', 4, true).ok)
  assert.ok(svc.completeBed('REQ-F1-001', 4, '施工一组').ok)

  // F2 已把 A03、A04 都铺入（撤回之前）。
  assert.ok(svc.phoneScan('手机F2', 'A03', true).ok)
  assert.ok(svc.phoneScan('手机F2', 'A04', true).ok)
  assert.ok(svc.phoneUse('手机F2', 'A03', 4, true).ok)
  assert.ok(svc.phoneUse('手机F2', 'A04', 4, true).ok)
  assert.equal(bag('A04').status, '已使用')

  // 仓管登记 A04 受潮：保留所到苗床和实际厚度，生成复做待办。
  const damp = svc.warehouseMarkDamp('A04')
  assert.ok(damp.ok, damp.message)
  assert.equal(bag('A04').status, '已使用')
  assert.equal(bag('A04')['苗床编号'], 'F2')
  assert.equal(bag('A04')['实铺厚度厘米'], '4')
  assert.equal(bag('A04')['受潮标记'], true)
  assert.ok(svc.reworkItems().some((item) => item.袋号 === 'A04' && item.状态 === '待复做'))

  // 仓管确认退袋被拒：已铺入的袋不能当成仓里收到的退货。
  const ret = svc.warehouseConfirmReturn('A04')
  assert.equal(ret.ok, false)
  assert.equal(bag('A04').status, '已使用')

  // 受潮袋不算合格实领，F2 暂不能完工；补发 B16 铺入后完工。
  const early = svc.completeBed('REQ-F2-001', 4, '施工二组')
  assert.equal(early.ok, false)
  assert.ok(svc.warehouseReissue('REQ-F2-001', 'B16', 'B', '供苗区').ok)
  assert.ok(svc.phoneScan('手机F2', 'B16', true).ok)
  assert.ok(svc.phoneUse('手机F2', 'B16', 4, true).ok)
  assert.ok(svc.completeBed('REQ-F2-001', 4, '施工二组').ok)

  // 核对：合格实领是 A03、B16；A04 是已使用的受潮袋，保留在用途里。
  const summary = recon('REQ-F2-001')
  assert.deepEqual([...summary.合格实领袋号].sort(), ['A03', 'B16'])
  const a04 = summary.已使用.find((used) => used.袋号 === 'A04')
  assert.ok(a04, 'A04 的真实用途要保留')
  assert.equal(a04.受潮, true)
  assert.equal(a04.厚度, '4')
  assert.equal(summary.退回袋号.includes('A04'), false)

  // F1 原完工不受影响。
  assert.equal(f1MulchRecord()['覆盖厚度'], '4厘米')
  assert.equal(bag('A01')['完工标记'], true)
})

test('重复扫码与跨机重传：同一袋号只扣减一次', () => {
  fresh()
  // 两部手机离线扫同一袋，同步后只生效一次。
  assert.ok(svc.phoneScan('手机甲', 'A01', false).ok)
  assert.ok(svc.phoneScan('手机乙', 'A01', false).ok)
  const sync = svc.syncOutbox()
  assert.equal(sync.applied, 1)
  assert.equal(sync.duplicated, 1)
  assert.equal(bag('A01').status, '已签收')

  // 两部手机先后登记同一袋使用，厚度不重复登记。
  assert.ok(svc.phoneUse('手机甲', 'A03', 4, false).ok)
  assert.ok(svc.phoneUse('手机乙', 'A03', 4, false).ok)
  svc.syncOutbox()
  assert.equal(bag('A03').status, '已使用')
  assert.equal(bag('A03')['实铺厚度厘米'], '4')
  assert.ok(svc.duplicateLogs().some((log) => log.袋号 === 'A03'))

  // 只送到现场就发现受潮的袋允许手机登记退回；仓管重复确认幂等。
  assert.ok(svc.phoneScan('手机甲', 'A02', true).ok)
  assert.ok(svc.phoneReturn('手机甲', 'A02', '受潮', true).ok)
  assert.equal(bag('A02').status, '退回中')
  assert.ok(svc.warehouseConfirmReturn('A02').ok)
  assert.ok(svc.warehouseConfirmReturn('A02').ok)
  assert.equal(bag('A02').status, '已退仓')

  // 没出库过的袋号不能扫码登记。
  assert.equal(svc.phoneScan('手机甲', 'Z99', true).ok, false)

  // 台账总量不变：重传没有凭空新增或重复扣减。
  assert.equal(listRows('mulchreq').length, 4)
  const summary = recon('REQ-F1-001')
  assert.equal(summary.平衡, true)
})
