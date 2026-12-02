<template>
  <section class="page" data-module="mulchreq">
    <header class="page-head">
      <div>
        <h2>覆根领材</h2>
        <p class="page-desc">
          施工人整床批量领材后，按覆根领料批单核对每床领到几袋、做到多厚；材料不够时交供苗区补发。
          手机可离线扫码，恢复网络后同步，同一袋号跨手机重传不会重复扣减。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" data-testid="export" type="button" @click="exportRows">导出领材台账</button>
        <button class="btn ghost" data-testid="reset" type="button" @click="doReset">重置示例</button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <section class="panel" aria-label="整床领材登记">
      <h3>整床领材登记</h3>
      <form class="filter-bar" @submit.prevent="doCreateSlip">
        <label class="filter-item">
          <span>苗床编号</span>
          <input v-model="slipForm.苗床" data-testid="slip-bed" placeholder="如 F3" />
        </label>
        <label class="filter-item">
          <span>需求袋数</span>
          <input v-model="slipForm.需求袋数" data-testid="slip-need" type="number" min="1" />
        </label>
        <label class="filter-item">
          <span>目标厚度厘米</span>
          <input v-model="slipForm.目标厚度" data-testid="slip-target" type="number" min="1" />
        </label>
        <label class="filter-item">
          <span>袋号列表（逗号或空格分隔）</span>
          <input v-model="slipForm.袋号列表" data-testid="slip-bags" placeholder="如 C01, C02" />
        </label>
        <label class="filter-item">
          <span>供应批次</span>
          <input v-model="slipForm.批次" data-testid="slip-batch" placeholder="如 C" />
        </label>
        <label class="filter-item">
          <span>领料人</span>
          <input v-model="slipForm.负责人" data-testid="slip-actor" placeholder="施工组" />
        </label>
        <button class="btn primary" data-testid="slip-submit" type="submit">登记整床领材</button>
      </form>
    </section>

    <section class="panel" aria-label="手机领料操作">
      <h3>手机领料操作</h3>
      <div class="filter-bar">
        <label class="filter-item">
          <span>设备号</span>
          <input v-model="device" data-testid="phone-device" placeholder="如 手机F2" />
        </label>
        <label class="filter-item checkbox-item">
          <input v-model="offline" data-testid="phone-offline" type="checkbox" />
          <span>离线模式（操作先存本机队列，恢复网络后同步）</span>
        </label>
      </div>
      <div class="filter-bar">
        <label class="filter-item">
          <span>袋号</span>
          <input v-model="phoneBag" data-testid="phone-bag" placeholder="扫码袋号，如 A03" />
        </label>
        <label class="filter-item">
          <span>实铺厚度厘米</span>
          <input v-model="phoneCm" data-testid="phone-cm" type="number" min="1" />
        </label>
        <label class="filter-item">
          <span>退回原因</span>
          <input v-model="phoneReason" data-testid="phone-reason" placeholder="受潮" />
        </label>
      </div>
      <div class="page-actions">
        <button class="btn" data-testid="phone-scan" type="button" @click="doScan">扫码签收</button>
        <button class="btn" data-testid="phone-use" type="button" @click="doUse">登记使用</button>
        <button class="btn" data-testid="phone-return" type="button" @click="doReturn">登记退回</button>
        <button class="btn primary" data-testid="phone-sync" type="button" @click="doSync">
          同步离线队列（{{ pendingEvents.length }}）
        </button>
      </div>
      <ul v-if="pendingEvents.length" class="event-list" data-testid="outbox">
        <li v-for="event in pendingEvents" :key="event.id">
          {{ event.id }}：{{ event.bag }} {{ event.type }}<template v-if="event.type === '使用'">（{{ event.thickness }} 厘米）</template><template v-if="event.type === '退回'">（{{ event.reason }}）</template>
        </li>
      </ul>
    </section>

    <section class="panel" aria-label="仓管供苗区">
      <h3>仓管（供苗区）</h3>
      <div class="filter-bar">
        <label class="filter-item">
          <span>袋号</span>
          <input v-model="whBag" data-testid="wh-bag" placeholder="如 A04" />
        </label>
        <button class="btn" data-testid="wh-damp" type="button" @click="doDamp">登记受潮</button>
        <button class="btn" data-testid="wh-confirm" type="button" @click="doConfirmReturn">确认退袋已收</button>
      </div>
      <div class="filter-bar">
        <label class="filter-item">
          <span>补发到批单</span>
          <select v-model="reissueSlip" data-testid="reissue-slip">
            <option v-for="summary in summaries" :key="summary.批单" :value="summary.批单">
              {{ summary.批单 }}（{{ summary.苗床 }}）
            </option>
          </select>
        </label>
        <label class="filter-item">
          <span>新袋号</span>
          <input v-model="reissueBag" data-testid="reissue-bag" placeholder="如 B16" />
        </label>
        <label class="filter-item">
          <span>供应批次</span>
          <input v-model="reissueBatch" data-testid="reissue-batch" placeholder="如 B" />
        </label>
        <button class="btn primary" data-testid="reissue-submit" type="button" @click="doReissue">补发出库</button>
      </div>
    </section>

    <section v-for="summary in summaries" :key="summary.批单" class="panel slip-card" :data-testid="`slip-${summary.批单}`">
      <h3>
        覆根领料批单 {{ summary.批单 }} · 苗床 {{ summary.苗床 }} · 需求 {{ summary.需求袋数 }} 袋 · 目标 {{ summary.目标厚度厘米 }} 厘米
        <span v-if="summary.完工" class="chip ok">已完工</span>
      </h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>袋号</th><th>供应批次</th><th>当前状态</th><th>受潮</th><th>实铺厚度</th><th>经手人</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in bagsOf(summary.批单)" :key="String(row.id)" :data-testid="`bag-${row['袋号']}`" :data-status="String(row.status)">
              <td>{{ row['袋号'] }}</td>
              <td>{{ row['供应批次'] }}</td>
              <td>{{ row.status }}</td>
              <td>{{ row['受潮标记'] ? '受潮' : '—' }}</td>
              <td>{{ row['实铺厚度厘米'] ? `${row['实铺厚度厘米']} 厘米` : '—' }}</td>
              <td>{{ row['负责人'] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="slip-foot">
        合格实领 {{ summary.合格实领袋号.length }}/{{ summary.需求袋数 }} 袋
        <template v-if="summary.合格实领袋号.length">（{{ summary.合格实领袋号.join('、') }}）</template>
        <template v-if="summary.退回袋号.length">；已退 {{ summary.退回袋号.join('、') }}（不算进厚度）</template>
      </p>
      <div v-if="!summary.完工" class="filter-bar">
        <label class="filter-item">
          <span>完工厚度厘米</span>
          <input v-model="completeCm[summary.批单]" :data-testid="`complete-cm-${summary.批单}`" type="number" min="1" :placeholder="String(summary.目标厚度厘米)" />
        </label>
        <button class="btn primary" :data-testid="`complete-${summary.批单}`" type="button" :disabled="!summary.可完工" @click="doComplete(summary.批单)">
          登记完工
        </button>
        <span v-if="!summary.可完工" class="hint">合格实领不足，材料不够时请仓管补发后再完工</span>
      </div>
    </section>

    <section class="panel" aria-label="供苗出库与覆根完工核对">
      <h3>供苗出库与覆根完工核对</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="recon-table">
          <thead>
            <tr><th>批单</th><th>苗床</th><th>出库袋号</th><th>合格实领</th><th>已使用（厚度）</th><th>退回</th><th>在途待领</th><th>账实平衡</th><th>完工</th></tr>
          </thead>
          <tbody>
            <tr v-for="summary in summaries" :key="summary.批单" :data-testid="`recon-${summary.批单}`">
              <td>{{ summary.批单 }}</td>
              <td>{{ summary.苗床 }}</td>
              <td>{{ summary.出库袋号.join('、') }}</td>
              <td>{{ summary.合格实领袋号.length }} 袋<template v-if="summary.合格实领袋号.length">（{{ summary.合格实领袋号.join('、') }}）</template></td>
              <td>
                <span v-for="used in summary.已使用" :key="used.袋号" class="used-item">
                  {{ used.袋号 }}（{{ used.厚度 }} 厘米<template v-if="used.受潮">，受潮</template>）
                </span>
                <span v-if="!summary.已使用.length">—</span>
              </td>
              <td>{{ summary.退回袋号.length ? summary.退回袋号.join('、') : '—' }}</td>
              <td>{{ summary.在途袋号.length ? summary.在途袋号.join('、') : '—' }}</td>
              <td>{{ summary.平衡 ? '平衡' : '不平' }}</td>
              <td>{{ summary.完工 ? '已完工' : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="log-grid">
        <div>
          <h4>重复扫码结果</h4>
          <ul v-if="dupLogs.length" class="event-list" data-testid="duplicates">
            <li v-for="(log, i) in dupLogs" :key="i">{{ log.事件编号 }}：{{ log.说明 }}</li>
          </ul>
          <p v-else class="hint">暂无重复扫码</p>
        </div>
        <div>
          <h4>冲突处理记录</h4>
          <ul v-if="conflictItems.length" class="event-list" data-testid="conflicts">
            <li v-for="(log, i) in conflictItems" :key="i">{{ log.事件编号 }}：{{ log.说明 }}</li>
          </ul>
          <p v-else class="hint">暂无冲突</p>
        </div>
      </div>
    </section>

    <section v-if="rework.length" class="panel" aria-label="复做待办">
      <h3>复做待办</h3>
      <ul class="event-list" data-testid="rework">
        <li v-for="item in rework" :key="item.袋号">
          {{ item.苗床 }} 苗床 · {{ item.袋号 }}：{{ item.原因 }}（{{ item.状态 }}）
          <button v-if="item.状态 === '待复做'" class="link" type="button" :data-testid="`rework-done-${item.袋号}`" @click="doResolveRework(item.袋号)">
            办结
          </button>
        </li>
      </ul>
    </section>

    <section class="panel" aria-label="领材台账">
      <h3>领材台账</h3>
      <div class="table-scroll">
        <table class="data-table" data-testid="ledger">
          <thead>
            <tr><th>批单</th><th>苗床</th><th>袋号</th><th>批次</th><th>实铺厚度</th><th>状态</th><th>受潮</th><th>附注</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="String(row.id)" :data-status="String(row.status)">
              <td>{{ row['领料批单'] }}</td>
              <td>{{ row['苗床编号'] }}</td>
              <td>{{ row['袋号'] }}</td>
              <td>{{ row['供应批次'] }}</td>
              <td>{{ row['实铺厚度厘米'] ? `${row['实铺厚度厘米']} 厘米` : '—' }}</td>
              <td>{{ row.status }}</td>
              <td>{{ row['受潮标记'] ? '受潮' : '—' }}</td>
              <td>{{ row['附注'] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <footer class="page-foot">
      <span v-if="message" class="ok-text" data-testid="message">{{ message }}</span>
      <span v-if="error" class="error-text" data-testid="error">{{ error }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { downloadEntries } from '@/api/local-service'
import {
  completeBed,
  conflictLogs,
  createSlip,
  duplicateLogs,
  ledger,
  outboxEvents,
  phoneReturn,
  phoneScan,
  phoneUse,
  resetAll,
  resolveRework,
  reworkItems,
  slipSummaries,
  syncOutbox,
  warehouseConfirmReturn,
  warehouseMarkDamp,
  warehouseReissue,
} from '@/api/mulchreq-service'
import type { EntryRow } from '@/data/types'
import type { SlipSummary } from '@/domain/mulchreq'

const rows = ref<EntryRow[]>([])
const summaries = ref<SlipSummary[]>([])
const pendingEvents = ref<ReturnType<typeof outboxEvents>>([])
const dupLogs = ref<ReturnType<typeof duplicateLogs>>([])
const conflictItems = ref<ReturnType<typeof conflictLogs>>([])
const rework = ref<ReturnType<typeof reworkItems>>([])
const message = ref('')
const error = ref('')

const slipForm = ref({ 苗床: '', 需求袋数: '2', 目标厚度: '4', 袋号列表: '', 批次: '', 负责人: '' })
const device = ref('手机F2')
const offline = ref(false)
const phoneBag = ref('')
const phoneCm = ref('4')
const phoneReason = ref('受潮')
const whBag = ref('')
const reissueSlip = ref('')
const reissueBag = ref('')
const reissueBatch = ref('B')
const completeCm = ref<Record<string, string>>({})

const stats = computed(() => [
  { label: '领料批单', value: summaries.value.length },
  { label: '待领取', value: rows.value.filter((row) => row.status === '待领取').length },
  { label: '已签收', value: rows.value.filter((row) => row.status === '已签收').length },
  { label: '已使用', value: rows.value.filter((row) => row.status === '已使用').length },
  { label: '退回/退仓', value: rows.value.filter((row) => row.status === '退回中' || row.status === '已退仓').length },
  { label: '复做待办', value: rework.value.filter((item) => item.状态 === '待复做').length },
])

function reload() {
  rows.value = ledger()
  summaries.value = slipSummaries()
  pendingEvents.value = outboxEvents()
  dupLogs.value = duplicateLogs()
  conflictItems.value = conflictLogs()
  rework.value = reworkItems()
  if (!reissueSlip.value && summaries.value.length) {
    reissueSlip.value = summaries.value[0].批单
  }
}

function report(result: { ok: boolean; message: string }) {
  if (result.ok) {
    message.value = result.message
    error.value = ''
  } else {
    error.value = result.message
    message.value = ''
  }
  reload()
}

function bagsOf(slip: string): EntryRow[] {
  return rows.value.filter((row) => row['领料批单'] === slip)
}

function doCreateSlip() {
  const bags = slipForm.value.袋号列表.split(/[,，\s]+/).map((bag) => bag.trim()).filter(Boolean)
  report(createSlip({
    批单: '',
    苗床: slipForm.value.苗床,
    需求袋数: Number(slipForm.value.需求袋数),
    目标厚度厘米: Number(slipForm.value.目标厚度),
    袋号列表: bags,
    批次: slipForm.value.批次,
    负责人: slipForm.value.负责人,
  }))
  if (!error.value) {
    slipForm.value = { 苗床: '', 需求袋数: '2', 目标厚度: '4', 袋号列表: '', 批次: '', 负责人: '' }
  }
}

function doScan() {
  report(phoneScan(device.value, phoneBag.value, offline.value))
}

function doUse() {
  report(phoneUse(device.value, phoneBag.value, Number(phoneCm.value), offline.value))
}

function doReturn() {
  report(phoneReturn(device.value, phoneBag.value, phoneReason.value, offline.value))
}

function doSync() {
  report(syncOutbox())
}

function doDamp() {
  report(warehouseMarkDamp(whBag.value))
}

function doConfirmReturn() {
  report(warehouseConfirmReturn(whBag.value))
}

function doReissue() {
  report(warehouseReissue(reissueSlip.value, reissueBag.value, reissueBatch.value, '供苗区'))
  if (!error.value) {
    reissueBag.value = ''
  }
}

function doComplete(slip: string) {
  const summary = summaries.value.find((item) => item.批单 === slip)
  const cm = Number(completeCm.value[slip] || summary?.目标厚度厘米 || 0)
  report(completeBed(slip, cm, ''))
}

function doResolveRework(bag: string) {
  report(resolveRework(bag))
}

function doReset() {
  resetAll()
  message.value = '已回到示例数据'
  error.value = ''
  reload()
}

function exportRows() {
  try {
    downloadEntries('mulchreq')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '导出失败'
  }
}

onMounted(reload)
</script>

<style scoped>
.panel {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 16px;
  margin-bottom: 14px;
}
.panel h3 {
  margin: 0 0 10px;
  font-size: 15px;
}
.panel h4 {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--muted);
}
.slip-card {
  border-left: 4px solid var(--brand);
}
.slip-foot {
  margin: 8px 0;
  font-size: 13px;
}
.chip {
  display: inline-block;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  margin-left: 8px;
}
.chip.ok {
  background: #dce9cc;
  color: #163e32;
}
.checkbox-item {
  flex-direction: row;
  align-items: center;
  gap: 6px;
}
.event-list {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 13px;
  line-height: 1.8;
}
.hint {
  color: var(--muted);
  font-size: 12px;
}
.log-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin-top: 10px;
}
.used-item {
  display: inline-block;
  margin-right: 8px;
}
.ok-text {
  color: #1a7f37;
}
select {
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  padding: 8px;
}
@media (max-width: 720px) {
  .log-grid {
    grid-template-columns: 1fr;
  }
}
</style>
