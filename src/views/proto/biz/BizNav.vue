<script setup lang="ts">
import { computed, h, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { Checkbox, message, Modal } from 'ant-design-vue'
import {
  BuildOutlined,
  DeleteOutlined,
  ReloadOutlined,
  DragOutlined,
  EditOutlined,
  ClearOutlined,
  UndoOutlined,
  SaveOutlined,
  InfoCircleOutlined,
  MinusOutlined,
  PlusOutlined,
  CloudUploadOutlined,
  SyncOutlined,
} from '@ant-design/icons-vue'
import MapSlot from './MapSlot.vue'
import { toFrame, toReal, type P } from './geo'
import { bizApi, type BizMapEdit, type BizMapOut, type BizMapZone } from '@/api/biz'
import {
  bags,
  bizCaps,
  canNavSupport,
  curDevice,
  curNumId,
  currentRun,
  fmtBytes,
  fmtSec,
  fmtTime,
  framePose,
  hasNav,
  isGpsMap,
  isOnline,
  locText,
  maps,
  navMapName,
  navMapObj,
  navPaused,
  navState,
  refreshAssets,
  refreshHome,
  routes,
  runBizOp,
  shortRouteName,
  startBuildProgress,
  syncRobotData,
  taskGroups,
  uiState,
  worldPose,
  zoneTypes,
} from './store'

const props = defineProps<{ sub: string }>()
const emit = defineEmits<{ 'update:sub': [string]; go: [tab: string, sub?: string] }>()
const subs = computed(() => {
  const arr: { value: string; label: string }[] = []
  if (bizCaps.value.map) arr.push({ value: 'build', label: '录包建图' })
  if (bizCaps.value.navigation) arr.push({ value: 'loc', label: '导航定位' })
  if (bizCaps.value.map && !isGpsMap.value) arr.push({ value: 'edit', label: '地图编辑' })
  if (bizCaps.value.map || bizCaps.value.navigation) arr.push({ value: 'file', label: '文件管理' })
  return arr
})
const sub = computed({
  get: () => (subs.value.some((s) => s.value === props.sub) ? props.sub : (subs.value[0]?.value ?? 'build')),
  set: (v) => emit('update:sub', v),
})

const ts = ref(Date.now())
const tm = window.setInterval(() => {
  ts.value = Date.now()
}, 1000)
onBeforeUnmount(() => window.clearInterval(tm))
const mmss = (t0: number) => {
  const s = Math.max(0, Math.round((ts.value - t0) / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

const syncing = ref(false)
async function onSync() {
  syncing.value = true
  try {
    await syncRobotData()
  } finally {
    syncing.value = false
  }
}

/* ---------- 录包建图 ---------- */
const dlg = reactive({ bag: false, map: false })
const form = reactive({ bag: '', mapBag: '', mapName: '', mapKind: '点云地图' })
const openBag = () => {
  if (currentRun.value) return message.error('任务执行中，无法录包')
  const d = new Date()
  form.bag = `bag_${d.toISOString().slice(0, 10).replace(/-/g, '')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
  dlg.bag = true
}
async function okBag() {
  const name = form.bag.trim()
  if (!name) return message.error('请输入数据包名称')
  const ok = await runBizOp('map.record.start', { name }, '已开始录包，请遥控机器人遍历巡检区域')
  if (ok) {
    uiState.bagRec = { name, t0: Date.now() }
    dlg.bag = false
  }
}
async function stopBag() {
  const ok = await runBizOp('map.record.stop', {}, '已发送结束录包指令，数据包将自动入库')
  if (ok) {
    uiState.bagRec = null
    window.setTimeout(() => refreshAssets(curNumId.value), 800)
  }
}
const openMap = (kind = '点云地图') => {
  form.mapBag = bags.value[0]?.name ?? ''
  form.mapName = ''
  form.mapKind = kind
  dlg.map = true
}
async function okMap() {
  if (!form.mapBag) return message.error('请选择数据包')
  const name = form.mapName.trim()
  if (!name) return message.error('请输入地图名称')
  const ok = await runBizOp(
    'map.build',
    { name, bag: form.mapBag, kind: form.mapKind },
    `已提交建图任务「${name}」，完成后地图自动入库`,
  )
  if (ok) {
    startBuildProgress(form.mapKind, name)
    dlg.map = false
  }
}

/* ---------- 地图编辑 ---------- */
const editMapId = ref<number | undefined>()
const editMapDetail = ref<BizMapOut | null>(null)
const editName = ref('')
const editZones = ref<BizMapZone[]>([])
const editStrokes = ref<BizMapEdit[]>([])
const savingMap = ref(false)
const applyingMap = ref(false)

watch(
  [curNumId, maps],
  () => {
    if (!maps.value.some((m) => m.id === editMapId.value)) {
      editMapId.value = maps.value[0]?.id
    }
  },
  { immediate: true },
)

async function loadEditMap(id?: number) {
  if (!id) {
    editMapDetail.value = null
    editZones.value = []
    editStrokes.value = []
    return
  }
  try {
    const d = await bizApi.getMap(id)
    editMapDetail.value = d
    editName.value = d.name
    editZones.value = Array.isArray(d.zones) ? d.zones.map((z) => ({ ...z, pts: z.pts ? [...z.pts] : [] })) : []
    editStrokes.value = Array.isArray(d.edits) ? d.edits.map((e) => ({ ...e, pts: e.pts ? [...e.pts] : [] })) : []
  } catch (e: any) {
    message.error(e?.message || '加载地图详情失败')
  }
}

watch(
  [editMapId, sub],
  ([id, s]) => {
    if (s === 'edit' && id) loadEditMap(id)
  },
  { immediate: true },
)

const tool = ref<'pan' | 'pen' | 'eraser'>('pan')
const editOn = ref(false)
const zonePanel = ref(false)
const zonePreview = ref(true)
const drawing = ref(false)
const draftPts = ref<P[]>([])
const zoneSel = ref('')
const brush = ref(5)
const zoneOpen = ref(false)
const zf = reactive({ name: '', type: 'forbid', shape: 'polygon' as 'polygon' | 'line' })

const customZonesFrame = computed(() =>
  editZones.value.map((z) => ({
    name: z.name,
    type: z.type,
    shape: z.shape || 'polygon',
    pts: (z.pts ?? []).map(([x, y]) => {
      const f = toFrame(x, y)
      return [f.x, f.y] as P
    }),
  })),
)

const startDraw = () => {
  drawing.value = true
  zonePreview.value = true
  draftPts.value = []
  message.info(`请在地图上依次点击绘制${zf.shape === 'line' ? '线段（至少 2 个点）' : '多边形（至少 3 个点）'}`)
}
const undoDraft = () => {
  if (draftPts.value.length) draftPts.value.pop()
  else if (editStrokes.value.length) editStrokes.value.pop()
}
const onEditPick = (fx: number, fy: number) => {
  if (drawing.value) {
    draftPts.value.push([fx, fy])
    return
  }
  if (editOn.value && (tool.value === 'pen' || tool.value === 'eraser')) {
    const r = toReal(fx, fy)
    editStrokes.value.push({
      op: tool.value === 'pen' ? 'draw' : 'erase',
      size: brush.value,
      pts: [[r.x, r.y]],
    })
    message.info(`已记录${tool.value === 'pen' ? '障碍物绘制' : '橡皮擦'}点 (${r.x}, ${r.y})`)
  }
}
const openZoneSubmit = () => {
  const minPts = zf.shape === 'line' ? 2 : 3
  if (draftPts.value.length < minPts) return message.warning(`请至少在地图上点击 ${minPts} 个点`)
  zf.name = ''
  zoneOpen.value = true
}
const confirmAddZone = () => {
  if (!zf.name.trim()) return message.error('请输入功能区名称')
  const worldPts = draftPts.value.map(([fx, fy]) => {
    const r = toReal(fx, fy)
    return [r.x, r.y] as [number, number]
  })
  editZones.value.push({
    name: zf.name.trim(),
    type: zf.type,
    shape: zf.shape,
    pts: worldPts,
  })
  zoneOpen.value = false
  drawing.value = false
  draftPts.value = []
  message.success('功能区已添加，请点击「保存地图」提交')
}
const delZone = (i: number) => {
  const z = editZones.value[i]
  if (!z) return
  Modal.confirm({
    title: '删除功能区',
    content: `确定删除「${z.name}」吗？`,
    okButtonProps: { danger: true },
    onOk: () => {
      editZones.value.splice(i, 1)
      zoneSel.value = ''
    },
  })
}
const resetMapEdits = () => {
  Modal.confirm({
    title: '重新加载地图',
    content: '将丢弃未保存的修改并重新从服务器加载地图数据？',
    onOk: () => loadEditMap(editMapId.value),
  })
}
async function saveMapEdits() {
  const m = editMapDetail.value
  if (!m) return
  savingMap.value = true
  try {
    const updated = await bizApi.updateMap(m.id, {
      name: editName.value.trim() || m.name,
      zones: editZones.value,
      edits: editStrokes.value,
      version: m.version,
    })
    editMapDetail.value = updated
    await refreshAssets(curNumId.value)
    message.success('地图编辑已保存，可点击「下发至机器人」同步生效')
  } catch (e: any) {
    if (e?.code === 40905) {
      message.warning('地图已被他人修改，正在重新加载最新版本')
      await loadEditMap(m.id)
    } else {
      message.error(e?.message || '保存地图失败')
    }
  } finally {
    savingMap.value = false
  }
}
async function applyMapToRobot() {
  const m = editMapDetail.value
  if (!m) return
  applyingMap.value = true
  try {
    const res = await bizApi.applyMap(m.id)
    editMapDetail.value = res
    await refreshAssets(curNumId.value)
    message.success('已将地图编辑下发至机器人')
  } catch (e: any) {
    message.error(e?.message || '下发地图失败')
  } finally {
    applyingMap.value = false
  }
}

/* ---------- 导航定位 ---------- */
const navMapId = ref<number | undefined>()
const navModeSel = ref('激光导航')
watch(
  [curNumId, maps, navMapObj, isGpsMap],
  () => {
    navMapId.value = navMapObj.value?.id ?? maps.value[0]?.id
    if (isGpsMap.value && navModeSel.value === '激光导航') navModeSel.value = '卫星定位'
  },
  { immediate: true },
)
const locViewMode = ref<'cloud' | 'grid' | 'sat'>('grid')
watch(
  [curNumId, isGpsMap],
  () => {
    locViewMode.value = isGpsMap.value ? 'sat' : 'grid'
  },
  { immediate: true },
)

const relo = ref(false)
const arrow = ref<{ x: number; y: number; yaw: number } | null>(null)
const startRelo = () => {
  if (!hasNav.value) return message.error('请先开启导航定位')
  relo.value = true
  arrow.value = null
  message.info('请在地图上点击机器人实际位置以设置初始位姿')
}
const onLocPick = (x: number, y: number) => {
  if (!relo.value) return
  arrow.value = { x, y, yaw: worldPose.value?.yaw ?? 0 }
}
async function okRelo() {
  if (!arrow.value) return
  const real = toReal(arrow.value.x, arrow.value.y)
  const ok = await runBizOp(
    'nav.relocate',
    { pose: { x: real.x, y: real.y, yaw: arrow.value.yaw } },
    '重定位指令已发送',
  )
  if (ok) {
    relo.value = false
    arrow.value = null
    window.setTimeout(() => refreshHome(curNumId.value), 800)
  }
}

async function onStartNav(mode: string) {
  if (!isOnline.value) return message.error('设备离线')
  if (hasNav.value) {
    if (currentRun.value) return message.error('任务执行中，请先终止任务')
    Modal.confirm({
      title: '关闭定位',
      content: '确定要关闭当前定位吗？',
      onOk: () => runBizOp('nav.stop', {}, '已发送关闭定位指令'),
    })
    return
  }
  if (!isGpsMap.value && !navMapId.value) return message.error('请先选择地图')
  navModeSel.value = mode
  const params: Record<string, unknown> = { mode }
  if (!isGpsMap.value && navMapId.value) params.map_id = navMapId.value
  await runBizOp('nav.start', params, `已发送开启${mode}指令`)
}

/* ---------- 文件管理 ---------- */
const fMapId = ref<number | undefined>()
const fBagId = ref<number | undefined>()
watch(
  [curNumId, maps],
  () => {
    if (!maps.value.some((m) => m.id === fMapId.value)) fMapId.value = navMapObj.value?.id ?? maps.value[0]?.id
  },
  { immediate: true },
)
watch(
  [curNumId, bags],
  () => {
    if (!bags.value.some((b) => b.id === fBagId.value)) fBagId.value = bags.value[0]?.id
  },
  { immediate: true },
)

const fileRoutes = computed(() =>
  routes.value.filter((r) => (!fMapId.value ? true : r.map_id === fMapId.value || (!r.map_id && isGpsMap.value))),
)
const pointGroupsOfMap = computed(() =>
  taskGroups.value.filter((g) => g.type === 'point' && (!fMapId.value || g.map_id === fMapId.value || !g.map_id)),
)
const groupsOfRoute = (routeId: number) => taskGroups.value.filter((g) => g.route_id === routeId)

function confirmDeleteWithRemote(title: string, descText: string, remoteLabel: string, onConfirm: (remote: boolean) => Promise<void>) {
  let remote = false
  Modal.confirm({
    title,
    okText: '删除',
    cancelText: '取消',
    okButtonProps: { danger: true },
    content: () =>
      h('div', { style: 'display:flex;flex-direction:column;gap:10px;margin-top:8px' }, [
        h('div', descText),
        h(
          Checkbox,
          {
            onChange: (e: any) => {
              remote = !!e.target.checked
            },
          },
          () => remoteLabel,
        ),
      ]),
    onOk: () => onConfirm(remote),
  })
}

const delMap = () => {
  const m = maps.value.find((x) => x.id === fMapId.value)
  if (!m) return
  confirmDeleteWithRemote(
    `删除地图「${m.name}」`,
    '删除后平台记录不可恢复。',
    '同时删除机器人上的地图文件（remote=true）',
    async (remote) => {
      try {
        await bizApi.deleteMap(m.id, remote)
        message.success('地图已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除地图失败')
      }
    },
  )
}

const delBag = () => {
  const b = bags.value.find((x) => x.id === fBagId.value)
  if (!b) return
  Modal.confirm({
    title: `删除数据包「${b.name}」`,
    content: '仅删除平台上的数据包记录，不删除机器人上的原始文件。',
    okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await bizApi.deleteBag(b.id)
        message.success('数据包记录已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除数据包失败')
      }
    },
  })
}

const delRoute = (routeId: number, name: string) => {
  confirmDeleteWithRemote(
    `删除路线「${name}」`,
    '路线下若仍有任务组需先删除任务组。',
    '同时删除机器人上的路线文件（remote=true）',
    async (remote) => {
      try {
        await bizApi.deleteRoute(routeId, remote)
        message.success('路线已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除路线失败')
      }
    },
  )
}

const delGroup = (groupId: number, name: string) => {
  Modal.confirm({
    title: `删除任务组「${name}」`,
    content: '删除后不可恢复，确定删除吗？',
    okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await bizApi.deleteTaskGroup(groupId)
        message.success('任务组已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除任务组失败')
      }
    },
  })
}
</script>

<template>
  <!-- ================= 录包建图 ================= -->
  <div v-if="sub === 'build'" class="bz-2 bz-fit">
    <div class="pp-panel">
      <div class="bz-sec">
        <h4>
          <span class="n">1</span>同步与采集地图数据
          <a-button size="small" class="r" :loading="syncing" :disabled="!isOnline" @click="onSync">
            <template #icon><SyncOutlined /></template>同步地图和路线
          </a-button>
        </h4>
        <div class="bz-status" :class="{ on: uiState.bagRec }">
          <i class="dot" />
          <template v-if="uiState.bagRec">
            <span>录包中 · <b>{{ uiState.bagRec.name }}</b></span>
            <span class="mono">{{ mmss(uiState.bagRec.t0) }}</span>
          </template>
          <span v-else>未在录包，可先同步机器人已有数据或开始录包（当前 {{ bags.length }} 个数据包）</span>
        </div>
        <div class="bz-btns">
          <a-button type="primary" :disabled="!!uiState.bagRec || !isOnline" @click="openBag">开始录包</a-button>
          <a-button :disabled="!uiState.bagRec" danger @click="stopBag">完成录制</a-button>
          <a-tooltip title="后端暂未开放独立实时建图接口">
            <a-button disabled>实时建图</a-button>
          </a-tooltip>
        </div>
      </div>

      <div class="bz-sec">
        <h4><span class="n">2</span>创建地图（当前 {{ maps.length }} 张）</h4>
        <div class="bz-btns">
          <a-button type="primary" :disabled="!!uiState.bagRec || !bags.length || !isOnline" @click="openMap('点云地图')">生成点云地图</a-button>
          <a-button :disabled="!!uiState.bagRec || !bags.length || !isOnline" @click="openMap('融合地图')">新建融合地图</a-button>
          <a-tooltip title="后端暂未开放单独生成栅格地图接口，建图时自动生成栅格">
            <a-button disabled>单独生成栅格</a-button>
          </a-tooltip>
        </div>
      </div>

      <div class="bz-sec">
        <h4><span class="n">3</span>建图进度<span class="r">{{ uiState.job ? uiState.job.kind + ' · ' + uiState.job.name : '无进行中的建图任务' }}</span></h4>
        <div style="display:flex;align-items:center;gap:12px">
          <a-progress :percent="uiState.job?.progress ?? 0" stroke-color="#26C6DA" style="flex:1;margin:0" />
        </div>
      </div>

      <div class="bz-sec">
        <div class="bz-hint"><InfoCircleOutlined /><span>录包或同步完成后生成地图，再前往「导航定位」选择地图开启定位，最后到「任务管理」录制循迹路线。</span></div>
      </div>
    </div>

    <div class="pp-panel bz-fill">
      <div class="pp-panel-h">
        <h3>建图预览</h3>
        <span class="muted" style="font-size:12px;margin-left:6px">{{ uiState.bagRec ? '实时录包中' : '' }}</span>
      </div>
      <div class="bz-canvas">
        <MapSlot v-if="uiState.bagRec" mode="grid" :zones="false" :labels="false" live :robot="framePose" />
        <div v-else class="nv-blank"><BuildOutlined /><span>开始录包后，此处显示机器人实时位姿与栅格预览</span></div>
      </div>
    </div>
  </div>

  <!-- ================= 地图编辑 ================= -->
  <div v-else-if="sub === 'edit'" class="bz-fit nv-edit">
    <div class="pp-panel bz-fill">
      <div class="pp-panel-h">
        <h3>地图编辑</h3>
        <a-select
          v-model:value="editMapId"
          size="small"
          style="width:180px;margin-left:12px"
          :placeholder="maps.length ? '请选择地图' : '暂无地图'"
          :options="maps.map((m) => ({ value: m.id, label: m.name + (m.pending_apply ? '（待下发）' : '') }))"
        />
        <a-input v-if="editMapDetail" v-model:value="editName" size="small" style="width:160px;margin-left:8px" placeholder="地图名称" />
        <a-tag v-if="editMapDetail?.pending_apply" color="orange" style="margin-left:8px">待下发</a-tag>
        <span class="bz-panel-tools">
          <a-button size="small" :type="zonePanel ? 'primary' : 'default'" :disabled="!editMapDetail" @click="zonePanel = !zonePanel">功能区 ({{ editZones.length }})</a-button>
          <a-button size="small" :type="editOn ? 'primary' : 'default'" :disabled="!editMapDetail" @click="editOn = !editOn; tool = editOn ? 'pen' : 'pan'">栅格编辑</a-button>
          <a-button size="small" type="primary" :loading="savingMap" :disabled="!editMapDetail" @click="saveMapEdits">保存地图</a-button>
          <a-button size="small" :loading="applyingMap" :disabled="!editMapDetail || !isOnline" @click="applyMapToRobot">
            <template #icon><CloudUploadOutlined /></template>下发至机器人
          </a-button>
        </span>
      </div>
      <div class="bz-canvas">
        <MapSlot
          v-if="editMapDetail"
          mode="grid"
          :zones="zonePreview"
          :custom-zones="customZonesFrame"
          :draft-pts="draftPts"
          :edit="editOn"
          :pick="drawing || (editOn && tool !== 'pan')"
          light
          :controls="!drawing && tool === 'pan'"
          @pick="onEditPick"
        />
        <div v-else class="nv-blank"><span>暂无地图，请先在「录包建图」中同步或生成</span></div>

        <!-- 编辑工具条 -->
        <div v-if="editOn && editMapDetail" class="nv-tools">
          <a-tooltip title="拖动" placement="right"><button type="button" :class="{ on: tool === 'pan' }" @click="tool = 'pan'"><DragOutlined /></button></a-tooltip>
          <a-tooltip title="画笔（障碍物）" placement="right"><button type="button" :class="{ on: tool === 'pen' }" @click="tool = 'pen'"><EditOutlined /></button></a-tooltip>
          <a-tooltip title="橡皮擦" placement="right"><button type="button" :class="{ on: tool === 'eraser' }" @click="tool = 'eraser'"><ClearOutlined /></button></a-tooltip>
          <a-tooltip title="撤销" placement="right"><button type="button" @click="undoDraft"><UndoOutlined /></button></a-tooltip>
          <a-tooltip title="重新加载" placement="right"><button type="button" @click="resetMapEdits"><ReloadOutlined /></button></a-tooltip>
          <div class="sz"><small>大小</small><a-slider v-model:value="brush" vertical :min="1" :max="20" style="height:80px;margin:6px auto" /><small class="mono">{{ brush }}</small></div>
          <a-tooltip title="保存地图" placement="right"><button type="button" class="save" @click="saveMapEdits"><SaveOutlined /></button></a-tooltip>
        </div>

        <!-- 功能区面板 -->
        <div v-if="zonePanel && editMapDetail" class="nv-zp">
          <div class="seg">
            <button type="button" :class="{ on: zf.shape === 'polygon' }" @click="zf.shape = 'polygon'">多边形</button>
            <button type="button" :class="{ on: zf.shape === 'line' }" @click="zf.shape = 'line'">线段</button>
          </div>
          <div class="row">
            <a-button size="small" :type="drawing ? 'primary' : 'default'" @click="startDraw">{{ drawing ? `已点 ${draftPts.length}` : '绘制' }}</a-button>
            <a-button size="small" :disabled="!drawing || !draftPts.length" @click="undoDraft">撤销点</a-button>
          </div>
          <div class="types">
            <label v-for="z in zoneTypes" :key="z.value" :class="{ on: zf.type === z.value }" @click="zf.type = z.value">
              <i :style="{ borderColor: z.c, background: z.c + '33' }" />{{ z.label }}
            </label>
          </div>
          <div class="hr" />
          <a-select
            v-model:value="zoneSel"
            size="small"
            style="width:100%"
            :options="[{ value: '', label: '全部功能区' }, ...editZones.map((z, i) => ({ value: String(i), label: z.name }))]"
          />
          <div class="row">
            <a-button size="small" danger :disabled="zoneSel === ''" @click="delZone(+zoneSel)">删除</a-button>
            <a-button size="small" :type="zonePreview ? 'primary' : 'default'" @click="zonePreview = !zonePreview">预览</a-button>
          </div>
          <a-button size="small" type="primary" block :disabled="!drawing" @click="openZoneSubmit">完成绘制</a-button>
        </div>

        <div v-if="editMapDetail && zonePreview" class="bz-legend">
          <span v-for="z in zoneTypes" :key="z.value"><i :style="{ borderColor: z.c, background: z.c + '33' }" />{{ z.label }}</span>
        </div>
      </div>
    </div>
  </div>

  <!-- ================= 导航定位 ================= -->
  <div v-else-if="sub === 'loc'" class="bz-2 bz-fit">
    <div class="pp-panel nv-left">
      <div class="bz-sec">
        <h4>定位方式<span class="r">{{ locText }}</span></h4>
        <div class="nv-field">
          <span>地图</span>
          <a-select
            v-model:value="navMapId"
            :disabled="hasNav || isGpsMap"
            style="flex:1"
            :placeholder="isGpsMap ? '卫星定位无需地图' : maps.length ? '请选择地图' : '暂无地图'"
            :options="maps.map((m) => ({ value: m.id, label: m.name }))"
          />
        </div>
        <div class="nv-sw">
          <button type="button" :class="{ on: hasNav && navModeSel === '激光导航' }" :disabled="!isOnline || (!hasNav && !isGpsMap && !navMapId)" @click="onStartNav('激光导航')">
            <b>导航</b><small>{{ hasNav && navModeSel === '激光导航' ? '点击关闭' : '激光导航' }}</small>
          </button>
          <button type="button" :class="{ on: hasNav && navModeSel === 'INS' }" :disabled="!isOnline" @click="onStartNav('INS')">
            <b>INS</b><small>{{ hasNav && navModeSel === 'INS' ? '点击关闭' : '组合导航' }}</small>
          </button>
          <button type="button" :class="{ on: hasNav && navModeSel === 'MSF 融合定位' }" :disabled="!isOnline" @click="onStartNav('MSF 融合定位')">
            <b>MSF</b><small>{{ hasNav && navModeSel === 'MSF 融合定位' ? '点击关闭' : '多源融合' }}</small>
          </button>
        </div>
        <div v-if="!isGpsMap && !maps.length" class="bz-hint warn" style="margin-top:10px">
          <InfoCircleOutlined /><span>暂无地图，请先在「录包建图」中同步或生成地图。</span>
        </div>
      </div>

      <div class="bz-sec">
        <h4>导航控制</h4>
        <div class="nv-ops">
          <a-button size="small" :disabled="!hasNav || !isOnline" @click="runBizOp(navPaused ? 'nav.resume' : 'nav.pause', {}, navPaused ? '恢复导航指令已发送' : '暂停导航指令已发送')">
            {{ navPaused ? '恢复导航' : '暂停导航' }}
          </a-button>
          <a-tooltip :title="canNavSupport('relocate') ? '' : '当前设备不支持重定位'">
            <a-button size="small" :disabled="!hasNav || !isOnline || !canNavSupport('relocate')" @click="startRelo">重定位</a-button>
          </a-tooltip>
          <a-button size="small" :loading="syncing" :disabled="!isOnline" @click="onSync">同步数据</a-button>
          <a-tooltip title="后端暂未开放独立暂停停障接口"><a-button size="small" disabled>暂停停障</a-button></a-tooltip>
          <a-tooltip title="后端暂未开放原点设置接口"><a-button size="small" disabled>原点设置</a-button></a-tooltip>
          <a-tooltip title="后端暂未开放独立GPS开关接口"><a-button size="small" disabled>开启GPS</a-button></a-tooltip>
        </div>
      </div>

      <div class="bz-sec">
        <h4>任务速度<span class="r">后端暂未开放调速接口</span></h4>
        <div class="nv-speed">
          <a-button size="small" disabled><MinusOutlined /></a-button>
          <b class="mono">-- m/s</b>
          <a-button size="small" disabled><PlusOutlined /></a-button>
        </div>
      </div>

      <div class="bz-sec">
        <h4>状态信息</h4>
        <div class="nv-st">
          <div><small>定位模式</small><b>{{ navState?.mode || '未开启' }}</b></div>
          <div><small>角度 θ</small><b class="mono">{{ worldPose ? Math.round(worldPose.yaw) : '—' }}<em>°</em></b></div>
          <div class="w"><small>位姿 (x, y)</small><b class="mono">{{ worldPose ? `${worldPose.x.toFixed(2)}, ${worldPose.y.toFixed(2)}` : '—' }}</b></div>
          <div><small>当前地图</small><b>{{ navMapName || '—' }}</b></div>
          <div><small>定位状态</small><b><a-badge :status="hasNav ? (navState?.localized ? 'success' : 'processing') : 'default'" :text="hasNav ? (navState?.localized ? '已定位' : '定位中') : '未开启'" /></b></div>
          <div class="w"><small>GPS 坐标</small><b class="mono">{{ navState?.gps ? `${navState.gps.lng.toFixed(6)}, ${navState.gps.lat.toFixed(6)}` : '未上报' }}</b></div>
        </div>
      </div>
    </div>

    <div class="pp-panel bz-fill">
      <div class="pp-panel-h">
        <h3>导航地图</h3>
        <span class="muted" style="font-size:12px;margin-left:6px">{{ hasNav ? navMapName || navModeSel : maps.find((m) => m.id === navMapId)?.name || '未选择地图' }}</span>
        <span class="bz-panel-tools">
          <template v-if="relo">
            <a-button size="small" @click="relo = false; arrow = null">取消</a-button>
            <a-button size="small" type="primary" :disabled="!arrow" @click="okRelo">确认重定位</a-button>
          </template>
          <a-radio-group v-else v-model:value="locViewMode" size="small">
            <a-radio-button value="cloud">点云</a-radio-button>
            <a-radio-button value="grid">栅格</a-radio-button>
            <a-radio-button value="sat">卫星</a-radio-button>
          </a-radio-group>
        </span>
      </div>
      <div class="bz-canvas">
        <MapSlot
          :mode="navMapId || hasNav || isGpsMap ? locViewMode : 'blank'"
          :zones="locViewMode === 'grid'"
          :robot="hasNav ? framePose : null"
          :robot-label="curDevice?.category_name || '机器人'"
          :pick="relo"
          :arrow="arrow"
          :cloud-bar="false"
          @pick="onLocPick"
        />
      </div>
    </div>
  </div>

  <!-- ================= 文件管理 ================= -->
  <div v-else-if="sub === 'file'" class="bz-fit nv-file">
    <div class="pp-panel bz-fill">
      <div class="nv-ftb">
        <span>地图</span>
        <a-select v-model:value="fMapId" style="width:200px" :placeholder="maps.length ? '请选择地图' : '暂无地图'" :options="maps.map((m) => ({ value: m.id, label: m.name }))" />
        <a-button danger :disabled="!fMapId || hasNav" @click="delMap">删除地图</a-button>
        <span style="margin-left:16px">数据包</span>
        <a-select v-model:value="fBagId" style="width:220px" :placeholder="bags.length ? '请选择数据包' : '暂无数据包'" :options="bags.map((b) => ({ value: b.id, label: `${b.name} (${b.size_text || fmtBytes(b.size_bytes)})` }))" />
        <a-button danger :disabled="!fBagId" @click="delBag">删除数据包</a-button>
        <span style="margin-left:auto" />
        <a-button size="small" :loading="syncing" :disabled="!isOnline" @click="onSync"><SyncOutlined /> 同步</a-button>
      </div>

      <div class="nv-board">
        <div v-for="r in fileRoutes" :key="r.id" class="nv-fc">
          <div class="nv-fch">
            <i />循迹路线：<b>{{ shortRouteName(r) }}</b>
            <span class="muted mono" style="font-size:11.5px;margin-left:6px">{{ (r.length ?? r.length_m ?? 0).toFixed(1) }} m</span>
            <a class="danger" :class="{ dis: hasNav }" @click="!hasNav && delRoute(r.id, r.name)"><DeleteOutlined /> 删除</a>
          </div>
          <div class="nv-fcm">{{ groupsOfRoute(r.id).length }} 个任务组 · 创建：{{ fmtTime(r.created_at) }}</div>
          <div v-for="g in groupsOfRoute(r.id)" :key="g.id" class="nv-fi">
            <span class="t g">循迹任务组</span>
            <span class="n" :title="g.name">{{ g.name }}（{{ g.point_count ?? g.points?.length ?? 0 }} 点）</span>
            <span class="tm mono">{{ fmtTime(g.created_at).slice(5, 16) }}</span>
            <a class="danger" @click="delGroup(g.id, g.name)">删除</a>
          </div>
          <div v-if="!groupsOfRoute(r.id).length" class="nv-fi"><span class="muted">暂无关联任务组</span></div>
        </div>

        <div v-if="pointGroupsOfMap.length" class="nv-fc">
          <div class="nv-fch"><i />发布点任务组</div>
          <div class="nv-fcm">{{ pointGroupsOfMap.length }} 个任务组</div>
          <div v-for="g in pointGroupsOfMap" :key="g.id" class="nv-fi">
            <span class="t p">发布点</span>
            <span class="n" :title="g.name">{{ g.name }}（{{ g.point_count ?? g.points?.length ?? 0 }} 点）</span>
            <span class="tm mono">{{ fmtTime(g.created_at).slice(5, 16) }}</span>
            <a class="danger" @click="delGroup(g.id, g.name)">删除</a>
          </div>
        </div>

        <div v-if="!fileRoutes.length && !pointGroupsOfMap.length" class="nv-blank">
          <span>{{ fMapId ? '该地图下暂无路线与任务组文件' : '暂无地图或路线文件，可点击右上角「同步」拉取' }}</span>
        </div>
      </div>
    </div>
  </div>

  <!-- 弹窗：录包 / 建图 / 添加功能区 -->
  <a-modal v-model:open="dlg.bag" title="开始录包 - 输入数据包名称" ok-text="开始录包" @ok="okBag">
    <a-input v-model:value="form.bag" placeholder="请输入数据包名称" style="margin-top:12px" />
  </a-modal>
  <a-modal v-model:open="dlg.map" :title="`生成地图（${form.mapKind}）`" ok-text="开始建图" @ok="okMap">
    <a-form layout="vertical" style="margin-top:12px">
      <a-form-item label="选择数据包">
        <a-select
          v-model:value="form.mapBag"
          :options="bags.map((b) => ({ value: b.name, label: `${b.name}（${b.duration_text || fmtSec(b.duration_s ?? b.duration_sec)}）` }))"
        />
      </a-form-item>
      <a-form-item label="地图名称"><a-input v-model:value="form.mapName" placeholder="请输入地图名称" /></a-form-item>
    </a-form>
  </a-modal>
  <a-modal v-model:open="zoneOpen" title="保存功能区" ok-text="确定" @ok="confirmAddZone">
    <a-form layout="vertical" style="margin-top:12px">
      <a-form-item label="功能区类型">
        <a-select v-model:value="zf.type" :options="zoneTypes.map((z) => ({ value: z.value, label: z.label }))" />
      </a-form-item>
      <a-form-item label="功能区名称"><a-input v-model:value="zf.name" placeholder="如：禁行区-配电柜前" /></a-form-item>
    </a-form>
  </a-modal>
</template>

<style scoped>
.nv-field { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; font-size: 13px; color: var(--muted); }
.nv-sw { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.nv-sw button { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 0; font: inherit; cursor: pointer; color: var(--text); background: rgba(46,211,230,.05); border: 1px solid var(--line-strong); border-radius: 7px; }
.nv-sw button b { font-size: 14px; } .nv-sw button small { font-size: 11px; color: var(--muted); }
.nv-sw button:hover:not(:disabled) { border-color: var(--cyan); } .nv-sw button:disabled { cursor: not-allowed; opacity: .4; }
.nv-sw button.on { color: #0B1C2E; background: var(--cyan); border-color: var(--cyan); } .nv-sw button.on small { color: #0B1C2E; }
.nv-ops { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; } .nv-ops :deep(.ant-btn) { padding: 0 4px; height: 30px; }
.nv-left { overflow: hidden; display: flex; flex-direction: column; }
.nv-left > .bz-sec { padding: 10px 14px; } .nv-left .bz-sec h4 { margin-bottom: 8px; } .nv-left .nv-field { margin-bottom: 8px; }
.nv-left > .bz-sec:last-child { flex: 1; display: flex; flex-direction: column; }
.nv-blank { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--faint); font-size: 13px; } .nv-blank .anticon { font-size: 34px; opacity: .5; }
.nv-st { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: minmax(44px, 1fr); gap: 8px; }
.nv-st > div { display: flex; flex-direction: column; justify-content: center; gap: 3px; min-width: 0; padding: 6px 12px; background: rgba(46,211,230,.05); border: 1px solid rgba(46,211,230,.12); border-radius: 7px; } .nv-st > div.w { grid-column: span 2; }
.nv-st small { font-size: 11.5px; color: var(--muted); } .nv-st b { font-size: 14px; font-weight: 600; color: #fff; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .nv-st em { font-style: normal; font-size: 11px; color: var(--muted); margin-left: 3px; }
.nv-edit, .nv-file { display: flex; } .nv-edit > .pp-panel, .nv-file > .pp-panel { flex: 1; }
.nv-tools .sz { display: flex; flex-direction: column; align-items: center; padding: 4px 0; font-size: 11px; color: var(--muted); } .nv-tools button.save { color: var(--cyan); }
.nv-zp { position: absolute; z-index: 2; right: 58px; top: 10px; width: 210px; display: flex; flex-direction: column; gap: 8px; padding: 10px; background: rgba(13,28,47,.92); border: 1px solid var(--line-strong); border-radius: 8px; }
.nv-zp .seg { display: flex; } .nv-zp .seg button { flex: 1; height: 26px; font: inherit; font-size: 12px; color: var(--muted); cursor: pointer; background: rgba(46,211,230,.05); border: 1px solid var(--line-strong); } .nv-zp .seg button.on { color: #0B1C2E; background: var(--cyan); border-color: var(--cyan); }
.nv-zp .row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.nv-zp .types { display: flex; flex-direction: column; gap: 2px; } .nv-zp .types label { display: flex; align-items: center; gap: 8px; padding: 4px 8px; font-size: 12.5px; color: var(--muted); cursor: pointer; border-radius: 7px; } .nv-zp .types label.on { color: #fff; background: var(--accent-soft); } .nv-zp .types i { width: 12px; height: 12px; border: 1px solid; }
.nv-zp .hr { height: 1px; background: var(--line); }
.nv-ftb { display: flex; align-items: center; gap: 10px; padding: 14px 16px; font-size: 13px; color: var(--muted); border-bottom: 1px solid var(--line); flex-wrap: wrap; }
.nv-board { position: relative; flex: 1; min-height: 0; overflow: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-content: start; gap: 14px; padding: 14px 16px; }
.nv-fc { padding: 12px 14px; background: rgba(46,211,230,.04); border: 1px solid rgba(46,211,230,.14); border-radius: 8px; }
.nv-fch { display: flex; align-items: center; gap: 6px; font-size: 13.5px; } .nv-fch i { width: 7px; height: 7px; border-radius: 50%; background: var(--cyan); } .nv-fch b { color: #fff; font-weight: 500; } .nv-fch a { margin-left: auto; font-size: 12px; }
.nv-fcm { margin: 4px 0 8px 13px; font-size: 11.5px; color: var(--faint); }
.nv-fi { display: flex; align-items: center; gap: 10px; padding: 7px 4px; font-size: 12.5px; border-top: 1px dashed var(--line); }
.nv-fi .t { flex: none; padding: 0 6px; font-size: 11px; line-height: 18px; border-radius: 5px; } .nv-fi .t.g { color: #26C6DA; background: rgba(38,198,218,.12); } .nv-fi .t.p { color: #B48CFF; background: rgba(180,140,255,.14); }
.nv-fi .n { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .nv-fi .tm { font-size: 11.5px; color: var(--muted); }
.nv-speed { display: flex; align-items: center; gap: 14px; } .nv-speed b { width: 80px; text-align: center; font-size: 15px; }
.nv-tools { position: absolute; z-index: 1; right: 10px; top: 10px; display: flex; flex-direction: column; gap: 4px; padding: 4px; background: rgba(13,28,47,.82); border: 1px solid var(--line); border-radius: 8px; }
.nv-tools button { width: 30px; height: 30px; display: grid; place-items: center; font-size: 15px; color: var(--muted); cursor: pointer; background: none; border: 1px solid transparent; border-radius: 7px; }
.nv-tools button:hover { color: #fff; } .nv-tools button.on { color: #fff; background: var(--accent-soft); border-color: var(--accent); }
.danger { color: #FF7A7A; } .danger.dis { color: var(--faint); cursor: not-allowed; }
</style>
