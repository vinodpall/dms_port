<script setup lang="ts">
/** 任务下发：选择目标 → 后端前置检查 (/biz/runs/check) → 下发 (/biz/runs)，全模块共用 */
import { computed, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { CheckCircleFilled, CloseCircleFilled, ReloadOutlined } from '@ant-design/icons-vue'
import { bizApi, type BizCheckItem } from '@/api/biz'
import { ApiError } from '@/api/client'
import {
  curNumId, canTask,
  launchReq,
  pointGroups,
  refreshHome,
  routes,
  taskChains,
  trackGroups,
} from './store'

const emit = defineEmits<{ go: [tab: string, sub?: string] }>()

const kind = computed(() => launchReq.kind)
const kindTitle = computed(() =>
  kind.value === 'track' ? '循迹任务' : kind.value === 'point' ? '发布点任务' : '多任务组',
)

const rid = ref<number | undefined>()
const gid = ref<number | undefined>()
const cid = ref<number | undefined>()
const laps = ref(1)

const checking = ref(false)
const submitting = ref(false)
const checks = ref<BizCheckItem[]>([])
const checkOk = ref(false)

const routeTrackGroups = computed(() =>
  rid.value ? trackGroups.value.filter((g) => g.route_id === rid.value) : trackGroups.value,
)

const targetType = computed<'group' | 'chain'>(() => (kind.value === 'chain' ? 'chain' : 'group'))
const targetId = computed<number | undefined>(() => (kind.value === 'chain' ? cid.value : gid.value))

let checkSeq = 0
async function runPrecheck() {
  const seq = ++checkSeq
  checkOk.value = false
  checking.value = false
  if (!launchReq.open || !curNumId.value || !targetId.value) {
    checks.value = []
    checkOk.value = false
    return
  }
  checking.value = true
  try {
    const res = await bizApi.checkRun({
      device_id: curNumId.value,
      target_type: targetType.value,
      target_id: targetId.value,
      laps: targetType.value === 'group' ? laps.value : 1,
    })
    if (seq !== checkSeq) return
    checks.value = res.checks ?? []
    checkOk.value = Boolean(res.ok ?? res.ready ?? checks.value.every((c) => c.ok))
  } catch (e: any) {
    if (seq !== checkSeq) return
    checks.value = [{ item: '前置检查', ok: false, message: e?.message || '检查失败' }]
    checkOk.value = false
  } finally {
    if (seq === checkSeq) checking.value = false
  }
}

watch(
  () => launchReq.n,
  () => {
    laps.value = 1
    if (kind.value === 'track') {
      rid.value = launchReq.routeId ?? routes.value[0]?.id
      const list = rid.value ? trackGroups.value.filter((g) => g.route_id === rid.value) : trackGroups.value
      gid.value = launchReq.groupId && list.some((g) => g.id === launchReq.groupId) ? launchReq.groupId : list[0]?.id
    } else if (kind.value === 'point') {
      gid.value = launchReq.groupId ?? pointGroups.value[0]?.id
    } else {
      cid.value = launchReq.chainId ?? taskChains.value[0]?.id
    }
    runPrecheck()
  },
)

const pickRoute = (v: number) => {
  rid.value = v
  const list = trackGroups.value.filter((g) => g.route_id === v)
  gid.value = list[0]?.id
}

watch([targetType, targetId, laps], () => {
  if (launchReq.open) runPrecheck()
})

const checkLabel = (c: BizCheckItem) => c.item || c.label || c.t || c.key || '检查项'
const checkMsg = (c: BizCheckItem) => c.message || c.m || checkLabel(c)

const close = () => {
  launchReq.open = false
}

const fixAction = (label: string) => {
  if (label.includes('导航') || label.includes('定位') || label.includes('地图')) {
    return { l: '去导航定位', f: () => { close(); emit('go', 'nav', 'loc') } }
  }
  if (label.includes('任务点') || label.includes('路线')) {
    return { l: '去配置', f: () => { close(); emit('go', 'task', kind.value === 'point' ? 'pub' : 'route') } }
  }
  if (label.includes('多任务组')) {
    return { l: '去配置', f: () => { close(); emit('go', 'task', 'multi') } }
  }
  return null
}

async function submitRun() {
  if (!canTask.value || !checkOk.value || checking.value || submitting.value) return
  if (!curNumId.value || !targetId.value) return message.error('请选择执行目标')
  submitting.value = true
  try {
    await bizApi.createRun({
      device_id: curNumId.value,
      target_type: targetType.value,
      target_id: targetId.value,
      laps: targetType.value === 'group' ? laps.value : 1,
    })
    message.success('任务下发成功')
    close()
    await refreshHome(curNumId.value)
  } catch (e: any) {
    if (e instanceof ApiError && e.code === 40901) {
      const detail = e.data as { checks?: BizCheckItem[] } | undefined
      if (Array.isArray(detail?.checks)) {
        checks.value = detail.checks
        checkOk.value = false
      }
      message.error(e.message || '前置检查未通过，无法下发任务')
    } else {
      message.error(e?.message || '下发任务失败')
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <a-modal
    v-model:open="launchReq.open"
    :title="`下发${kindTitle}`"
    :width="520"
    ok-text="开始任务"
    :confirm-loading="submitting"
    :ok-button-props="{ disabled: !canTask || !targetId || checking || !checkOk }"
    @ok="submitRun"
  >
    <a-form layout="vertical" class="bz-form tl">
      <template v-if="kind === 'track'">
        <a-form-item label="循迹路线">
          <a-select
            :value="rid"
            placeholder="请选择路线"
            :options="routes.map((r) => ({ value: r.id, label: r.name }))"
            @change="(v: any) => pickRoute(Number(v))"
          />
        </a-form-item>
        <a-form-item label="任务组">
          <a-select
            v-model:value="gid"
            placeholder="请选择任务组"
            :options="routeTrackGroups.map((g) => ({ value: g.id, label: `${g.name}（${g.point_count ?? g.points?.length ?? 0} 个任务点）` }))"
          />
        </a-form-item>
      </template>

      <a-form-item v-else-if="kind === 'point'" label="发布点任务组">
        <a-select
          v-model:value="gid"
          placeholder="请选择任务组"
          :options="pointGroups.map((g) => ({ value: g.id, label: `${g.name}（${g.point_count ?? g.points?.length ?? 0} 个任务点）` }))"
        />
      </a-form-item>

      <a-form-item v-else label="多任务组">
        <a-select
          v-model:value="cid"
          placeholder="请选择多任务组"
          :options="taskChains.map((c) => ({ value: c.id, label: `${c.name}（${c.steps.length} 个步骤）` }))"
        />
      </a-form-item>

      <a-form-item v-if="kind !== 'chain'" label="循环圈数">
        <a-input-number v-model:value="laps" :min="1" :max="100" style="width:140px" />
      </a-form-item>
      <p v-else class="muted tl-note">多任务组按顺序执行，每一步使用其自身配置的圈数与参数。</p>

      <div class="tl-h">
        <span>启动前检查</span>
        <span>
          {{ checks.filter((c) => c.ok).length }} / {{ checks.length }}
          <a style="margin-left:8px" @click="runPrecheck"><ReloadOutlined /> 刷新</a>
        </span>
      </div>
      <a-spin :spinning="checking">
        <ul class="bz-check tl-check">
          <li v-for="(c, idx) in checks" :key="idx">
            <CheckCircleFilled v-if="c.ok" class="ok" />
            <CloseCircleFilled v-else class="no" />
            <span :class="{ muted: c.ok, bad: !c.ok }">{{ c.ok ? checkLabel(c) : `${checkLabel(c)}：${checkMsg(c)}` }}</span>
            <a v-if="!c.ok && fixAction(checkLabel(c))" @click="fixAction(checkLabel(c))!.f()">{{ fixAction(checkLabel(c))!.l }}</a>
          </li>
          <li v-if="!checks.length && !checking" class="muted">请先选择目标任务</li>
        </ul>
      </a-spin>
    </a-form>
  </a-modal>
</template>

<style scoped>
.tl { margin-top: 14px; }
.tl-h { display: flex; justify-content: space-between; margin: 4px 0 6px; font-size: 13px; font-weight: 600; color: var(--text); }
.tl-h span:last-child { font-weight: 400; font-size: 12px; color: var(--muted); }
.tl-check { margin-bottom: 10px; padding: 6px 12px; background: rgba(46,211,230,.04); border: 1px solid var(--line); border-radius: 7px; min-height: 44px; }
.tl-check .bad { color: var(--crit); }
.tl-note { margin: 0 0 12px; font-size: 12.5px; }
</style>
