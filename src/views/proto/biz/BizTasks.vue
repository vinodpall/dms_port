<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { message, Modal } from 'ant-design-vue'
import dayjs, { type Dayjs } from 'dayjs'
import { InfoCircleOutlined } from '@ant-design/icons-vue'
import { bizApi, type BizChainStepIn, type BizScheduleOut, type BizTaskChainOut } from '@/api/biz'
import {
  curNumId,
  currentRun, canTask, canOperate,
  fmtShortTime,
  groupById,
  isOnline,
  openLaunch,
  paramOptionsList,
  pointParams,
  refreshAssets,
  schedules,
  taskChains,
  taskGroups,
} from './store'

const props = defineProps<{ sub: string }>()
const sub = computed(() => (props.sub === 'sched' ? 'sched' : 'multi'))
const run = currentRun

/* ---------- 多任务组 ---------- */
const mid = ref<number | undefined>()
watch(
  [curNumId, taskChains],
  () => {
    if (!taskChains.value.some((m) => m.id === mid.value)) mid.value = taskChains.value[0]?.id
  },
  { immediate: true },
)
const multi = computed<BizTaskChainOut | undefined>(() => taskChains.value.find((m) => m.id === mid.value))

function stepsToInput(list: BizTaskChainOut['steps']): BizChainStepIn[] {
  return (list ?? []).map((s) => ({
    group_id: s.group_id,
    laps: s.laps ?? 1,
    params: s.params ?? null,
  }))
}

async function saveChainSteps(nextSteps: BizChainStepIn[], msg = '已保存') {
  const c = multi.value
  if (!c) return
  if (!nextSteps.length) return message.warning('多任务组至少需要保留 1 个步骤')
  try {
    await bizApi.updateTaskChain(c.id, { steps: nextSteps, version: c.version })
    message.success(msg)
    await refreshAssets(curNumId.value)
  } catch (e: any) {
    message.error(e?.message || '更新多任务组失败')
  }
}

const move = (i: number, d: number) => {
  if (!multi.value) return
  const list = stepsToInput(multi.value.steps)
  const [x] = list.splice(i, 1)
  list.splice(i + d, 0, x)
  saveChainSteps(list, '顺序已更新')
}

const delStep = (i: number) => {
  if (!multi.value) return
  if (multi.value.steps.length <= 1) return message.warning('多任务组至少保留 1 个步骤，如需清空请删除该多任务组')
  Modal.confirm({
    title: '删除步骤',
    content: `确定删除第 ${i + 1} 个步骤吗？`,
    okButtonProps: { danger: true },
    onOk: () => {
      const list = stepsToInput(multi.value!.steps)
      list.splice(i, 1)
      return saveChainSteps(list, '步骤已删除')
    },
  })
}

/* 添加/编辑步骤 */
const stepOpen = ref(false)
const stepIdx = ref(-1)
const st = reactive({
  group_id: undefined as number | undefined,
  laps: 1,
  params: {} as Record<string, any>,
})

const openStep = (i = -1) => {
  stepIdx.value = i
  if (i >= 0 && multi.value?.steps[i]) {
    const s = multi.value.steps[i]
    st.group_id = s.group_id
    st.laps = s.laps ?? 1
    st.params = { ...(s.params ?? {}) }
  } else {
    st.group_id = taskGroups.value[0]?.id
    st.laps = 1
    st.params = {}
  }
  stepOpen.value = true
}

const okStep = async () => {
  if (!multi.value) return
  if (!st.group_id) return message.error('请选择任务组')
  const list = stepsToInput(multi.value.steps)
  const entry: BizChainStepIn = {
    group_id: st.group_id,
    laps: Math.max(1, Math.min(100, Number(st.laps || 1))),
    params: Object.keys(st.params).length ? { ...st.params } : null,
  }
  if (stepIdx.value >= 0) list[stepIdx.value] = entry
  else list.push(entry)
  await saveChainSteps(list, '步骤已保存')
  stepOpen.value = false
}

/* 新建 / 删除多任务组（ChainIn 要求至少 1 个步骤） */
const mgOpen = ref(false)
const mgForm = reactive({ name: '', remark: '', firstGroupId: undefined as number | undefined, laps: 1 })
const openMg = () => {
  mgForm.name = ''
  mgForm.remark = ''
  mgForm.firstGroupId = taskGroups.value[0]?.id
  mgForm.laps = 1
  mgOpen.value = true
}
const okMg = async () => {
  if (!mgForm.name.trim()) return message.error('请输入多任务组名称')
  if (!mgForm.firstGroupId) return message.error('请至少选择一个初始任务组')
  try {
    const created = await bizApi.createTaskChain({
      device_id: curNumId.value,
      name: mgForm.name.trim(),
      remark: mgForm.remark.trim() || null,
      steps: [{ group_id: mgForm.firstGroupId, laps: Math.max(1, Number(mgForm.laps || 1)) }],
    })
    message.success('多任务组已创建')
    mgOpen.value = false
    await refreshAssets(curNumId.value)
    mid.value = created.id
  } catch (e: any) {
    message.error(e?.message || '新建多任务组失败')
  }
}

const delMg = () => {
  const c = multi.value
  if (!c) return
  Modal.confirm({
    title: '删除多任务组',
    content: `确定删除「${c.name}」吗？`,
    okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await bizApi.deleteTaskChain(c.id)
        message.success('已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除失败')
      }
    },
  })
}

const startMulti = () => {
  if (!mid.value) return
  openLaunch('chain', { chainId: mid.value })
}

const mCols = [
  { title: '序号', key: 'i', width: 60 },
  { title: '任务组', key: 'group' },
  { title: '类型', key: 'type', width: 96 },
  { title: '关联路线 / 地图', key: 'loc' },
  { title: '圈数', dataIndex: 'laps', width: 70 },
  { title: '扩展参数覆盖', key: 'params' },
  { title: '操作', key: 'op', width: 170 },
]

const formatStepParams = (p?: Record<string, unknown> | null) => {
  if (!p || !Object.keys(p).length) return '默认'
  return Object.entries(p)
    .map(([k, v]) => {
      const def = pointParams.value.find((x) => x.key === k)
      const label = def?.label || k
      const opts = def ? paramOptionsList(def) : []
      const valText = opts.find((o) => o.value === String(v))?.label ?? String(v)
      return `${label}: ${valText}`
    })
    .join(' · ')
}

/* ---------- 定时任务 ---------- */
const WEEK_OPTS = [
  { value: 1, label: '周一' },
  { value: 2, label: '周二' },
  { value: 3, label: '周三' },
  { value: 4, label: '周四' },
  { value: 5, label: '周五' },
  { value: 6, label: '周六' },
  { value: 7, label: '周日' },
]
const fmtWeekdays = (days?: number[] | null) => {
  if (!days || !days.length || days.length === 7) return '每天'
  return days.map((d) => WEEK_OPTS.find((w) => w.value === d)?.label ?? `周${d}`).join('、')
}

const scOpen = ref(false)
const scEditId = ref<number | null>(null)
const sc = reactive({
  target_type: 'group' as 'group' | 'chain',
  target_id: undefined as number | undefined,
  laps: 1,
  time: null as Dayjs | null,
  weekdays: [] as number[],
  enabled: true,
  remark: '',
})

const targetOpts = computed(() =>
  sc.target_type === 'group'
    ? taskGroups.value.map((g) => ({ value: g.id, label: `${g.name} (${g.type === 'point' ? '发布点' : g.route_name || '循迹'})` }))
    : taskChains.value.map((c) => ({ value: c.id, label: `${c.name} (${c.steps.length} 步)` })),
)

const openSc = (row?: BizScheduleOut) => {
  if (row) {
    scEditId.value = row.id
    sc.target_type = row.target_type
    sc.target_id = row.target_id
    sc.laps = row.laps ?? 1
    sc.time = dayjs(row.run_time.slice(0, 5), 'HH:mm')
    sc.weekdays = row.weekdays ? [...row.weekdays] : []
    sc.enabled = row.enabled
    sc.remark = row.remark ?? ''
  } else {
    scEditId.value = null
    sc.target_type = taskGroups.value.length ? 'group' : 'chain'
    sc.target_id = sc.target_type === 'group' ? taskGroups.value[0]?.id : taskChains.value[0]?.id
    sc.laps = 1
    sc.time = dayjs('08:30', 'HH:mm')
    sc.weekdays = []
    sc.enabled = true
    sc.remark = ''
  }
  scOpen.value = true
}

const onTargetTypeChange = () => {
  sc.target_id = targetOpts.value[0]?.value
}

const okSc = async () => {
  if (!sc.target_id || !sc.time) return message.error('请完整填写任务目标与执行时间')
  const run_time = sc.time.format('HH:mm')
  const weekdays = sc.weekdays.length ? [...sc.weekdays].sort((a, b) => a - b) : null
  try {
    if (scEditId.value) {
      await bizApi.updateSchedule(scEditId.value, {
        target_type: sc.target_type,
        target_id: sc.target_id,
        laps: sc.target_type === 'group' ? Math.max(1, Number(sc.laps || 1)) : 1,
        run_time,
        weekdays,
        enabled: sc.enabled,
        remark: sc.remark.trim() || null,
      })
      message.success('定时任务已更新')
    } else {
      await bizApi.createSchedule({
        device_id: curNumId.value,
        target_type: sc.target_type,
        target_id: sc.target_id,
        laps: sc.target_type === 'group' ? Math.max(1, Number(sc.laps || 1)) : 1,
        run_time,
        weekdays,
        enabled: sc.enabled,
        remark: sc.remark.trim() || null,
      })
      message.success('定时任务已添加')
    }
    scOpen.value = false
    await refreshAssets(curNumId.value)
  } catch (e: any) {
    message.error(e?.message || '保存定时任务失败')
  }
}

const toggleSched = async (row: BizScheduleOut, checked: boolean) => {
  try {
    await bizApi.updateSchedule(row.id, { enabled: checked })
    row.enabled = checked
    message.success(checked ? '已启用定时任务' : '已停用定时任务')
  } catch (e: any) {
    message.error(e?.message || '更新状态失败')
  }
}

const delSc = (row: BizScheduleOut) => {
  Modal.confirm({
    title: '删除定时任务',
    content: `确定删除 ${row.run_time.slice(0, 5)} 的定时任务吗？`,
    okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await bizApi.deleteSchedule(row.id)
        message.success('已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除失败')
      }
    },
  })
}
</script>

<template>
  <!-- ================= 多任务组 ================= -->
  <div v-if="sub === 'multi'" class="pp-panel">
    <div class="pp-panel-h">
      <h3>多任务组</h3>
      <a-select
        v-model:value="mid"
        size="small"
        style="width:220px;margin-left:12px"
        placeholder="选择多任务组"
        :options="taskChains.map((m) => ({ value: m.id, label: m.name }))"
      />
      <span class="bz-panel-tools">
        <a-button size="small" :disabled="!taskGroups.length" v-if="canOperate" @click="openMg">新建多任务组</a-button>
        <a-button size="small" :disabled="!multi || !taskGroups.length" v-if="canOperate" @click="openStep()">添加步骤</a-button>
        <a-button size="small" danger :disabled="!multi" v-if="canOperate" @click="delMg">删除</a-button>
        <a-button size="small" type="primary" :disabled="!multi || !!run || !canTask" @click="startMulti">启动任务</a-button>
      </span>
    </div>
    <div style="padding:12px 16px 0">
      <div class="bz-hint"><InfoCircleOutlined /><span>多任务组按顺序依次执行各任务组，上一步完成后由平台自动下发下一步。</span></div>
    </div>
    <a-table
      class="bt-center"
      size="small"
      :pagination="false"
      :data-source="multi?.steps ?? []"
      :row-key="(_r: any, i: any) => i"
      :columns="mCols"
      style="margin-top:8px"
    >
      <template #bodyCell="{ column, record, index }">
        <template v-if="column.key === 'i'"><span class="mono">{{ index + 1 }}</span></template>
        <template v-else-if="column.key === 'group'">{{ record.group_name || groupById(record.group_id)?.name || `#${record.group_id}` }}</template>
        <template v-else-if="column.key === 'type'">
          <a-tag :color="(record.group_type || groupById(record.group_id)?.type) === 'point' ? 'purple' : 'cyan'">
            {{ (record.group_type || groupById(record.group_id)?.type) === 'point' ? '发布点' : '循迹' }}
          </a-tag>
        </template>
        <template v-else-if="column.key === 'loc'">
          {{ record.route_name || groupById(record.group_id)?.route_name || record.map_name || groupById(record.group_id)?.map_name || '—' }}
        </template>
        <template v-else-if="column.key === 'params'"><span class="muted">{{ formatStepParams(record.params) }}</span></template>
        <template v-else-if="column.key === 'op'">
          <span v-if="canOperate" class="bz-ops">
            <a @click="openStep(index)">编辑</a>
            <a :class="{ dis: index === 0 }" @click="index > 0 && move(index, -1)">上移</a>
            <a :class="{ dis: index === (multi?.steps.length ?? 0) - 1 }" @click="index < multi!.steps.length - 1 && move(index, 1)">下移</a>
            <a class="d" @click="delStep(index)">删除</a>
          </span>
        </template>
      </template>
      <template #emptyText><div class="bz-empty" style="padding:24px">{{ multi ? '暂无步骤' : '暂无多任务组，请先新建' }}</div></template>
    </a-table>
  </div>

  <!-- ================= 定时任务 ================= -->
  <div v-else class="pp-panel">
    <div class="pp-panel-h">
      <h3>定时任务</h3>
      <span class="muted" style="font-size:12px;margin-left:6px">{{ schedules.length }} 个 · 到点自动下发</span>
      <span class="bz-panel-tools">
        <a-button size="small" type="primary" :disabled="!taskGroups.length && !taskChains.length" v-if="canOperate" @click="openSc()">新增定时任务</a-button>
      </span>
    </div>
    <a-table
      class="bt-center"
      size="small"
      :pagination="false"
      :data-source="schedules"
      row-key="id"
      :columns="[
        { title: '执行时间', key: 'time', width: 96 },
        { title: '重复周期', key: 'week', width: 150 },
        { title: '目标类型', key: 'tt', width: 96 },
        { title: '目标名称', key: 'tn' },
        { title: '圈数', dataIndex: 'laps', width: 64 },
        { title: '启用', key: 'en', width: 76 },
        { title: '上次执行', key: 'last', width: 130 },
        { title: '备注', dataIndex: 'remark', ellipsis: true },
        { title: '操作', key: 'op', width: 110 },
      ]"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'time'"><b class="mono" style="font-size:14px">{{ String(record.run_time || '').slice(0, 5) }}</b></template>
        <template v-else-if="column.key === 'week'">{{ fmtWeekdays(record.weekdays) }}</template>
        <template v-else-if="column.key === 'tt'">
          <a-tag :color="record.target_type === 'chain' ? 'purple' : 'cyan'">{{ record.target_type === 'chain' ? '多任务组' : '任务组' }}</a-tag>
        </template>
        <template v-else-if="column.key === 'tn'">{{ record.target_name || (record.target_type === 'group' ? groupById(record.target_id)?.name : taskChains.find((c) => c.id === record.target_id)?.name) || `#${record.target_id}` }}</template>
        <template v-else-if="column.key === 'en'">
          <a-switch :disabled="!canOperate" :checked="record.enabled" size="small" @change="(v: any) => toggleSched(record, Boolean(v))" />
        </template>
        <template v-else-if="column.key === 'last'"><span class="mono muted">{{ fmtShortTime(record.last_run_at) }}</span></template>
        <template v-else-if="column.key === 'op'">
          <span v-if="canOperate" class="bz-ops">
            <a @click="openSc(record)">编辑</a>
            <a class="d" @click="delSc(record)">删除</a>
          </span>
        </template>
      </template>
      <template #emptyText><div class="bz-empty" style="padding:24px">暂无定时任务</div></template>
    </a-table>
  </div>

  <!-- 弹窗：多任务组步骤 -->
  <a-modal v-model:open="stepOpen" :title="stepIdx >= 0 ? '编辑步骤' : '添加步骤'" :width="520" @ok="okStep">
    <a-form layout="vertical" class="bz-form" style="margin-top:12px">
      <a-row :gutter="12">
        <a-col :span="16">
          <a-form-item label="任务组">
            <a-select
              v-model:value="st.group_id"
              placeholder="请选择任务组"
              :options="taskGroups.map((g) => ({ value: g.id, label: `${g.name} (${g.type === 'point' ? '发布点' : g.route_name || '循迹'})` }))"
            />
          </a-form-item>
        </a-col>
        <a-col :span="8">
          <a-form-item label="圈数"><a-input-number v-model:value="st.laps" :min="1" :max="100" style="width:100%" /></a-form-item>
        </a-col>
      </a-row>
      <a-row v-if="pointParams.length" :gutter="12">
        <a-col v-for="param in pointParams" :key="param.key" :span="12">
          <a-form-item :label="`覆盖 ${param.label}（选填）`">
            <a-select v-if="param.type === 'enum'" v-model:value="st.params[param.key]" allow-clear :options="paramOptionsList(param)" />
            <a-switch v-else-if="param.type === 'boolean'" v-model:checked="st.params[param.key]" />
            <a-input-number v-else-if="param.type === 'number'" v-model:value="st.params[param.key]" :min="param.min" :max="param.max" style="width:100%" />
            <a-input v-else v-model:value="st.params[param.key]" allow-clear />
          </a-form-item>
        </a-col>
      </a-row>
    </a-form>
  </a-modal>

  <!-- 弹窗：新建多任务组 -->
  <a-modal v-model:open="mgOpen" title="新建多任务组" :width="460" @ok="okMg">
    <a-form layout="vertical" class="bz-form" style="margin-top:12px">
      <a-form-item label="多任务组名称"><a-input v-model:value="mgForm.name" placeholder="如：一层全区联巡" :maxlength="64" /></a-form-item>
      <a-row :gutter="12">
        <a-col :span="16">
          <a-form-item label="首个执行任务组">
            <a-select
              v-model:value="mgForm.firstGroupId"
              placeholder="请选择任务组"
              :options="taskGroups.map((g) => ({ value: g.id, label: g.name }))"
            />
          </a-form-item>
        </a-col>
        <a-col :span="8">
          <a-form-item label="圈数"><a-input-number v-model:value="mgForm.laps" :min="1" :max="100" style="width:100%" /></a-form-item>
        </a-col>
      </a-row>
      <a-form-item label="备注"><a-input v-model:value="mgForm.remark" placeholder="选填" :maxlength="255" /></a-form-item>
    </a-form>
  </a-modal>

  <!-- 弹窗：定时任务 -->
  <a-modal v-model:open="scOpen" :title="scEditId ? '编辑定时任务' : '新增定时任务'" :width="480" @ok="okSc">
    <a-form layout="vertical" class="bz-form" style="margin-top:12px">
      <a-row :gutter="12">
        <a-col :span="10">
          <a-form-item label="目标类型">
            <a-radio-group v-model:value="sc.target_type" button-style="solid" @change="onTargetTypeChange">
              <a-radio-button value="group">任务组</a-radio-button>
              <a-radio-button value="chain">多任务组</a-radio-button>
            </a-radio-group>
          </a-form-item>
        </a-col>
        <a-col :span="14">
          <a-form-item label="执行目标"><a-select v-model:value="sc.target_id" placeholder="请选择" :options="targetOpts" /></a-form-item>
        </a-col>
      </a-row>
      <a-row :gutter="12">
        <a-col :span="12"><a-form-item label="执行时间"><a-time-picker v-model:value="sc.time" format="HH:mm" style="width:100%" /></a-form-item></a-col>
        <a-col v-if="sc.target_type === 'group'" :span="6"><a-form-item label="圈数"><a-input-number v-model:value="sc.laps" :min="1" :max="100" style="width:100%" /></a-form-item></a-col>
        <a-col :span="6"><a-form-item label="启用"><a-switch v-model:checked="sc.enabled" /></a-form-item></a-col>
      </a-row>
      <a-form-item label="重复周期（不选表示每天）">
        <a-select v-model:value="sc.weekdays" mode="multiple" allow-clear placeholder="每天" :options="WEEK_OPTS" />
      </a-form-item>
      <a-form-item label="备注"><a-input v-model:value="sc.remark" placeholder="选填" :maxlength="255" /></a-form-item>
    </a-form>
    <div class="bz-hint warn"><InfoCircleOutlined /><span>同一设备同一时间仅可配置一个定时任务；到达执行时间时设备需在线并满足下发前置条件。</span></div>
  </a-modal>
</template>
