<script setup lang="ts">
import { computed, h, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { Checkbox, message, Modal } from 'ant-design-vue'
import { PlusOutlined, DeleteOutlined, InfoCircleOutlined, ArrowUpOutlined, ArrowDownOutlined, EditOutlined } from '@ant-design/icons-vue'
import MapSlot from './MapSlot.vue'
import { toReal } from './geo'
import { bizApi, type BizPointIn, type BizPointOut, type BizRouteOut, type BizTaskGroupOut } from '@/api/biz'
import {
  actionNames,
  canNavSupport, canTask, canOperate,
  controlCurrentRun,
  curNumId,
  currentRun,
  framePose,
  hasNav,
  isGpsMap,
  isOnline,
  maps,
  navMapObj,
  navState,
  openLaunch,
  paramOptionsList,
  actionsFor,
  pointGroups,
  pointParams,
  pointToFrame,
  refreshAssets,
  routes,
  runBizOp,
  shortRouteName,
  taskGroups,
  uiState,
  worldPathToFrame,
  worldPose,
} from './store'

const props = defineProps<{ sub: string }>()
const emit = defineEmits<{ 'update:sub': [string]; go: [tab: string, sub?: string] }>()
const sub = computed(() => (props.sub === 'pub' ? 'pub' : 'route'))

const pointActions = computed(() => actionsFor(sub.value === 'pub' ? 'point' : 'track'))
const ts = ref(Date.now())
const tm = window.setInterval(() => {
  ts.value = Date.now()
}, 1000)
onBeforeUnmount(() => window.clearInterval(tm))
const mmss = (t0: number) => {
  const s = Math.max(0, Math.round((ts.value - t0) / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/* ---------- 左侧：循迹路线 / 发布点任务组（后端为单层 type='point' 任务组） ---------- */
const byMap = computed(() => {
  const out: { map: string; list: BizRouteOut[] }[] = []
  for (const r of routes.value) {
    const k = r.map_name || (isGpsMap.value ? 'GPS 坐标系' : '默认地图')
    let g = out.find((x) => x.map === k)
    if (!g) out.push((g = { map: k, list: [] }))
    g.list.push(r)
  }
  return out
})

const selRouteId = ref<number | undefined>()
const selPubGroupId = ref<number | undefined>()
const routeDetail = ref<BizRouteOut | null>(null)
const groupDetail = ref<BizTaskGroupOut | null>(null)
const loadingGroup = ref(false)

watch(
  [curNumId, routes, pointGroups, sub],
  () => {
    if (sub.value === 'pub') {
      if (!pointGroups.value.some((g) => g.id === selPubGroupId.value)) {
        selPubGroupId.value = pointGroups.value[0]?.id
      }
    } else if (!routes.value.some((r) => r.id === selRouteId.value)) {
      selRouteId.value = routes.value[0]?.id
    }
  },
  { immediate: true },
)

const selRoute = computed(() => routes.value.find((r) => r.id === selRouteId.value))
const groupsOfRoute = (rid: number) => taskGroups.value.filter((g) => g.type === 'track' && g.route_id === rid)

watch(
  [selRouteId, sub],
  async ([id, s]) => {
    if (s !== 'route' || !id) {
      routeDetail.value = null
      return
    }
    try {
      routeDetail.value = await bizApi.getRoute(id)
    } catch {
      routeDetail.value = selRoute.value ?? null
    }
  },
  { immediate: true },
)

/* 当前选中的任务组 */
const trackGid = ref<number | undefined>()
const activeRouteGroups = computed(() => (selRouteId.value ? groupsOfRoute(selRouteId.value) : []))
watch(
  [selRouteId, activeRouteGroups],
  () => {
    if (!activeRouteGroups.value.some((g) => g.id === trackGid.value)) {
      trackGid.value = activeRouteGroups.value[0]?.id
    }
  },
  { immediate: true },
)

const activeGroupId = computed(() => (sub.value === 'pub' ? selPubGroupId.value : trackGid.value))

async function loadGroupDetail(id?: number) {
  if (!id) {
    groupDetail.value = null
    return
  }
  loadingGroup.value = true
  try {
    groupDetail.value = await bizApi.getTaskGroup(id)
  } catch (e: any) {
    message.error(e?.message || '加载任务组详情失败')
  } finally {
    loadingGroup.value = false
  }
}

watch(activeGroupId, (id) => loadGroupDetail(id), { immediate: true })

/* 地图模式与点位映射 */
const mode = ref<'grid' | 'cloud'>('grid')
const routePtsFrame = computed(() => (sub.value === 'route' ? worldPathToFrame(routeDetail.value?.path) : null))
const selPtIdx = ref(-1)
watch(activeGroupId, () => {
  selPtIdx.value = -1
})
const groupPoints = computed<BizPointOut[]>(() => groupDetail.value?.points ?? [])
const mapPts = computed(() =>
  groupPoints.value.map((p) => {
    const pos = pointToFrame(p.pose, p.gps)
    return { mx: pos.mx, my: pos.my, name: p.name, st: 'todo' as const }
  }),
)

/* 路线录制 */
const recOpen = ref(false)
const rec = reactive({ mapId: undefined as number | undefined, name: '' })
const openRec = () => {
  if (currentRun.value) return message.error('当前正在执行任务，无法录制路线')
  if (!hasNav.value) {
    return Modal.confirm({
      title: '未开启定位',
      content: '录制路线前需先开启导航定位，是否前往开启？',
      okText: '前往',
      onOk: () => emit('go', 'nav', 'loc'),
    })
  }
  rec.mapId = navMapObj.value?.id ?? maps.value[0]?.id
  rec.name = ''
  recOpen.value = true
}
async function okRec() {
  const name = rec.name.trim()
  if (!name) return message.error('请输入路线名称')
  const params: Record<string, unknown> = { name }
  if (!isGpsMap.value && rec.mapId) params.map_id = rec.mapId
  const ok = await runBizOp('route.record.start', params, '开始录制路线，请遥控机器人沿巡检路径行走')
  if (ok) {
    const mp = maps.value.find((m) => m.id === rec.mapId)
    uiState.trackRec = { name, mapId: rec.mapId, mapName: mp?.name ?? '', t0: Date.now() }
    recOpen.value = false
  }
}
function stopTrackRec() {
  Modal.confirm({
    title: '完成录制',
    content: '确定要完成路线录制并保存入库吗？',
    onOk: async () => {
      const ok = await runBizOp('route.record.stop', {}, '路线录制完成，正在同步列表')
      if (ok) {
        uiState.trackRec = null
        window.setTimeout(() => refreshAssets(curNumId.value), 800)
      }
    },
  })
}

/* 路线改名 / 平滑 / 删除 */
const routeEditOpen = ref(false)
const routeEditForm = reactive({ name: '', smooth: false })
const openRouteEdit = () => {
  const r = selRoute.value
  if (!r) return
  routeEditForm.name = r.name
  routeEditForm.smooth = !!r.smooth
  routeEditOpen.value = true
}
async function saveRouteEdit() {
  const r = selRoute.value
  if (!r) return
  if (!routeEditForm.name.trim()) return message.error('请输入路线名称')
  try {
    await bizApi.updateRoute(r.id, { name: routeEditForm.name.trim(), smooth: routeEditForm.smooth })
    message.success('路线已更新')
    routeEditOpen.value = false
    await refreshAssets(curNumId.value)
    routeDetail.value = await bizApi.getRoute(r.id)
  } catch (e: any) {
    message.error(e?.message || '更新路线失败')
  }
}
const toggleSmooth = async () => {
  const r = selRoute.value
  if (!r) return
  Modal.confirm({
    title: '轨迹平滑',
    content: `确定将「${r.name}」的平滑标记切换为 ${!r.smooth ? '开启' : '关闭'} 吗？`,
    onOk: async () => {
      try {
        await bizApi.updateRoute(r.id, { smooth: !r.smooth })
        message.success('轨迹平滑设置已更新')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '更新失败')
      }
    },
  })
}
const delRoute = () => {
  const r = selRoute.value
  if (!r) return
  let remote = false
  Modal.confirm({
    title: `删除路线「${r.name}」`,
    okButtonProps: { danger: true },
    content: () =>
      h('div', { style: 'display:flex;flex-direction:column;gap:10px;margin-top:8px' }, [
        h('div', '若路线下仍有任务组请先删除任务组。'),
        h(
          Checkbox,
          {
            onChange: (e: any) => {
              remote = !!e.target.checked
            },
          },
          () => '同时删除机器人上的路线（remote=true）',
        ),
      ]),
    onOk: async () => {
      try {
        await bizApi.deleteRoute(r.id, remote)
        message.success('路线已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除路线失败')
      }
    },
  })
}

/* 新建 / 编辑 / 删除任务组 */
const gOpen = ref(false)
const gEditId = ref<number | null>(null)
const gf = reactive({ name: '', type: 'track' as 'track' | 'point', mapId: undefined as number | undefined, remark: '' })

const openCreateGroup = (type: 'track' | 'point') => {
  gEditId.value = null
  gf.name = ''
  gf.type = type
  gf.mapId = type === 'point' ? (navMapObj.value?.id ?? maps.value[0]?.id) : (selRoute.value?.map_id ?? undefined)
  gf.remark = ''
  gOpen.value = true
}
const openEditGroup = () => {
  const g = groupDetail.value
  if (!g) return
  gEditId.value = g.id
  gf.name = g.name
  gf.type = g.type === 'point' ? 'point' : 'track'
  gf.mapId = g.map_id ?? undefined
  gf.remark = g.remark ?? ''
  gOpen.value = true
}
async function okGroup() {
  if (!gf.name.trim()) return message.error('请输入任务组名称')
  try {
    if (gEditId.value) {
      await bizApi.updateTaskGroup(gEditId.value, {
        name: gf.name.trim(),
        map_id: gf.type === 'point' ? (gf.mapId ?? null) : undefined,
        remark: gf.remark.trim() || null,
        version: groupDetail.value?.version,
      })
      message.success('任务组已更新')
      await refreshAssets(curNumId.value)
      await loadGroupDetail(gEditId.value)
    } else {
      const created = await bizApi.createTaskGroup({
        device_id: curNumId.value,
        name: gf.name.trim(),
        type: gf.type,
        route_id: gf.type === 'track' ? selRouteId.value : null,
        map_id: gf.type === 'point' ? (gf.mapId ?? null) : (selRoute.value?.map_id ?? null),
        remark: gf.remark.trim() || null,
      })
      message.success('任务组已创建，请添加任务点')
      await refreshAssets(curNumId.value)
      if (gf.type === 'point') selPubGroupId.value = created.id
      else trackGid.value = created.id
    }
    gOpen.value = false
  } catch (e: any) {
    message.error(e?.message || '保存任务组失败')
  }
}
const delGroup = () => {
  const g = groupDetail.value
  if (!g) return
  Modal.confirm({
    title: '删除任务组',
    content: `确定删除任务组「${g.name}」及其 ${groupPoints.value.length} 个任务点吗？`,
    okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await bizApi.deleteTaskGroup(g.id)
        message.success('任务组已删除')
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除失败')
      }
    },
  })
}

/* 任务启停 */
const runningThis = computed(() => Boolean(currentRun.value && activeGroupId.value && currentRun.value.target_type === 'group' && currentRun.value.target_id === activeGroupId.value))
const toggleRun = () => {
  if (!groupDetail.value) return
  if (runningThis.value) return controlCurrentRun('stop')
  if (currentRun.value) return message.error('机器人正在执行其他任务')
  if (!groupPoints.value.length) return message.error('任务组暂无任务点')
  openLaunch(sub.value === 'pub' ? 'point' : 'track', {
    routeId: sub.value === 'route' ? selRouteId.value : undefined,
    groupId: groupDetail.value.id,
  })
}

/* ---------- 任务点 CRUD + 排序保存 + 到点 ---------- */
const pOpen = ref(false)
const editPointId = ref<number | null>(null)
const pickingOnMap = ref(false)
const pf = reactive({
  name: '',
  actions: [] as string[],
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  lng: 0,
  lat: 0,
  alt: 0,
  preset: '',
  prompt: '',
  params: {} as Record<string, any>,
})

function defaultParams(): Record<string, any> {
  const obj: Record<string, any> = {}
  for (const p of pointParams.value) {
    if (p.default !== undefined) obj[p.key] = p.default
  }
  return obj
}

const openPoint = (pt?: BizPointOut) => {
  if (!groupDetail.value) return message.error('请先选择或创建任务组')
  editPointId.value = pt?.id ?? null
  const wp = worldPose.value
  const gp = navState.value?.gps
  pf.name = pt?.name ?? `点${groupPoints.value.length + 1}`
  pf.actions = pt?.actions?.length ? [...pt.actions] : pointActions.value.length ? [pointActions.value[0]] : []
  pf.x = pt?.pose?.x ?? wp?.x ?? 0
  pf.y = pt?.pose?.y ?? wp?.y ?? 0
  pf.z = pt?.pose?.z ?? 0
  pf.yaw = pt?.pose?.yaw ?? wp?.yaw ?? 0
  pf.lng = pt?.gps?.lng ?? gp?.lng ?? 0
  pf.lat = pt?.gps?.lat ?? gp?.lat ?? 0
  pf.alt = pt?.gps?.alt ?? gp?.alt ?? 0
  pf.preset = pt?.preset ?? ''
  pf.prompt = pt?.prompt ?? ''
  pf.params = { ...defaultParams(), ...(pt?.params ?? {}) }
  pOpen.value = true
}

const useCurrentPose = () => {
  if (isGpsMap.value && navState.value?.gps) {
    pf.lng = navState.value.gps.lng
    pf.lat = navState.value.gps.lat
    pf.alt = navState.value.gps.alt ?? 0
    return message.success('已读取当前 GPS 坐标')
  }
  if (!worldPose.value) return message.warning('暂未上报当前位姿，请手动填写或点选地图')
  pf.x = +worldPose.value.x.toFixed(3)
  pf.y = +worldPose.value.y.toFixed(3)
  pf.yaw = +worldPose.value.yaw.toFixed(1)
  message.success('已读取当前位姿')
}

const onMapPickPoint = (fx: number, fy: number) => {
  if (!pickingOnMap.value) return
  const r = toReal(fx, fy)
  pf.x = r.x
  pf.y = r.y
  pickingOnMap.value = false
  pOpen.value = true
  message.success(`已选点 (${r.x}, ${r.y})`)
}

function buildPointPayload(): BizPointIn {
  const payload: BizPointIn = {
    name: pf.name.trim(),
    actions: pf.actions.length ? pf.actions : [],
    preset: pf.preset.trim() || null,
    prompt: pf.prompt.trim() || null,
    params: Object.keys(pf.params).length ? { ...pf.params } : null,
  }
  if (isGpsMap.value) {
    payload.gps = { lng: Number(pf.lng), lat: Number(pf.lat), alt: Number(pf.alt || 0) }
  } else {
    payload.pose = { x: Number(pf.x), y: Number(pf.y), z: Number(pf.z || 0), yaw: Number(pf.yaw || 0) }
  }
  return payload
}

async function okPoint() {
  if (!groupDetail.value) return
  if (!pf.name.trim()) return message.error('请输入点位名称')
  if (pf.actions.some(a => !pointActions.value.includes(a))) return message.error('请移除当前任务不支持的动作')
  if (!pf.actions.length) return message.error('请至少选择一个动作')
  try {
    const body = buildPointPayload()
    if (editPointId.value) {
      await bizApi.updateTaskPoint(editPointId.value, body)
      message.success('任务点已更新')
    } else {
      await bizApi.addTaskPoint(groupDetail.value.id, body)
      message.success('任务点已添加')
    }
    pOpen.value = false
    await loadGroupDetail(groupDetail.value.id)
    await refreshAssets(curNumId.value)
  } catch (e: any) {
    message.error(e?.message || '保存任务点失败')
  }
}

const delPoint = (pt: BizPointOut) => {
  Modal.confirm({
    title: '删除任务点',
    content: `确定删除「${pt.name}」吗？`,
    okButtonProps: { danger: true },
    onOk: async () => {
      try {
        await bizApi.deleteTaskPoint(pt.id)
        message.success('已删除')
        await loadGroupDetail(groupDetail.value?.id)
        await refreshAssets(curNumId.value)
      } catch (e: any) {
        message.error(e?.message || '删除失败')
      }
    },
  })
}

async function movePoint(idx: number, delta: number) {
  const g = groupDetail.value
  if (!g) return
  const list = [...groupPoints.value]
  const target = idx + delta
  if (target < 0 || target >= list.length) return
  const [item] = list.splice(idx, 1)
  list.splice(target, 0, item)
  const payload: BizPointIn[] = list.map((p, i) => ({
    name: p.name,
    pose: p.pose ?? null,
    gps: p.gps ?? null,
    route_pos: p.route_pos ?? p.routePos ?? null,
    actions: p.actions,
    preset: p.preset ?? null,
    prompt: p.prompt ?? null,
    params: p.params ?? null,
    seq: i + 1,
  }))
  try {
    groupDetail.value = await bizApi.replaceTaskPoints(g.id, { points: payload, version: g.version })
    message.success('点位顺序已保存')
  } catch (e: any) {
    message.error(e?.message || '调整顺序失败')
  }
}

async function gotoPoint(pt: BizPointOut) {
  if (!canNavSupport('point')) return message.warning('当前设备不支持单点导航')
  if (!hasNav.value) return message.error('请先开启导航定位')
  if (currentRun.value) return message.error('当前有任务正在运行')
  if (!pt.pose) return message.warning('该点位缺少地图坐标')
  await runBizOp('nav.goto', { pose: pt.pose }, `已发送导航至「${pt.name}」指令`)
}

const actionLabel = (k: string) => actionNames.value[k] || k
</script>

<template>
  <div class="bz-3 bz-fit rt-wrap">
    <!-- 左：循迹路线 / 发布点任务组 列表 -->
    <div class="pp-panel rt-col">
      <template v-if="sub === 'route'">
        <div class="pp-panel-h">
          <h3>循迹路线</h3>
          <span class="muted" style="font-size:12px;margin-left:6px">{{ routes.length }} 条</span>
          <span class="bz-panel-tools">
            <a-tooltip :title="canNavSupport('record') ? '' : '当前设备不支持路线录制'">
              <a-button v-if="!uiState.trackRec" size="small" type="primary" :disabled="!canTask || !canNavSupport('record')" @click="openRec">录制路线</a-button>
              <a-button v-else size="small" danger @click="stopTrackRec">完成录制</a-button>
            </a-tooltip>
          </span>
        </div>
        <div v-if="uiState.trackRec" style="padding:10px 10px 0">
          <div class="bz-status on" style="margin:0"><i class="dot" /><span>录制中 · <b>{{ uiState.trackRec.name }}</b></span><span class="mono">{{ mmss(uiState.trackRec.t0) }}</span></div>
        </div>
        <div class="bz-items rt-scroll">
          <template v-for="g in byMap" :key="g.map">
            <div class="bz-grp">{{ g.map }}</div>
            <button v-for="r in g.list" :key="r.id" type="button" class="bz-item" :class="{ on: r.id === selRouteId }" @click="selRouteId = r.id">
              <span class="b">
                <b>{{ shortRouteName(r) }}</b>
                <small>{{ (r.length ?? r.length_m ?? 0).toFixed(1) }} m · {{ r.group_count ?? groupsOfRoute(r.id).length }} 组{{ r.smooth ? ' · 已平滑' : '' }}</small>
              </span>
            </button>
          </template>
          <div v-if="!routes.length && !uiState.trackRec" class="bz-empty">暂无路线<br /><span style="font-size:12px">{{ hasNav ? '点击「录制路线」或到导航管理同步' : '请先开启定位' }}</span></div>
        </div>
      </template>

      <template v-else>
        <div class="pp-panel-h">
          <h3>发布点任务组</h3>
          <span class="bz-panel-tools"><a-button size="small" type="primary" :disabled="!canOperate" @click="openCreateGroup('point')">新增任务组</a-button></span>
        </div>
        <div class="bz-items rt-scroll">
          <button v-for="g in pointGroups" :key="g.id" type="button" class="bz-item" :class="{ on: g.id === selPubGroupId }" @click="selPubGroupId = g.id">
            <span class="b"><b>{{ g.name }}</b><small>{{ g.map_name || '未指定地图' }} · {{ g.point_count ?? g.points?.length ?? 0 }} 个点</small></span>
            <a-tag v-if="currentRun?.target_type === 'group' && currentRun?.target_id === g.id" color="cyan" class="tg">执行中</a-tag>
          </button>
          <div v-if="!pointGroups.length" class="bz-empty">暂无发布点任务组<br /><span style="font-size:12px">点击「新增任务组」创建</span></div>
        </div>
      </template>
    </div>

    <!-- 中：地图 -->
    <div class="pp-panel bz-fill">
      <div class="pp-panel-h">
        <h3>{{ sub === 'pub' ? (groupDetail?.name || '发布点地图') : (selRoute ? shortRouteName(selRoute) : '地图') }}</h3>
        <span class="bz-panel-tools">
          <template v-if="canOperate && selRoute && sub === 'route'">
            <a-button size="small" @click="openRouteEdit"><EditOutlined /> 重命名</a-button>
            <a-button size="small" :type="selRoute.smooth ? 'primary' : 'default'" @click="toggleSmooth">{{ selRoute.smooth ? '已平滑' : '轨迹平滑' }}</a-button>
            <a-tooltip title="后端暂未开放路线轨迹段重绘接口"><a-button size="small" disabled>路线编辑</a-button></a-tooltip>
            <a-tooltip title="删除路线"><a-button size="small" danger @click="delRoute"><DeleteOutlined /></a-button></a-tooltip>
          </template>
        </span>
      </div>
      <div v-if="pickingOnMap" class="bz-bar">
        <span>请在地图上点击目标位置以拾取坐标</span>
        <span class="sp" />
        <a-button size="small" @click="pickingOnMap = false; pOpen = true">取消拾取</a-button>
      </div>
      <div class="bz-canvas">
        <MapSlot
          :map-data="maps.find(m => m.id === (sub === 'route' ? selRoute?.map_id : groupDetail?.map_id))"
          :mode="mode"
          :zones="mode === 'grid' && !isGpsMap"
          :route-pts="routePtsFrame"
          :pts="mapPts"
          :sel="selPtIdx"
          :robot="framePose"
          :pick="pickingOnMap"
          :light="mode === 'grid'"
          :cloud-bar="false"
          @pick="onMapPickPoint"
        />
        <a-radio-group v-model:value="mode" size="small" class="rt-mode">
          <a-radio-button value="cloud">点云</a-radio-button>
          <a-radio-button value="grid">栅格</a-radio-button>
        </a-radio-group>
      </div>
    </div>

    <!-- 右：任务组 + 任务点列表 -->
    <div class="pp-panel rt-col">
      <div class="pp-panel-h">
        <h3>任务组</h3>
        <a-select
          v-if="sub === 'route'"
          v-model:value="trackGid"
          size="small"
          class="rt-gsel"
          :disabled="!selRoute"
          :placeholder="selRoute ? '暂无任务组' : '请选择路线'"
          :options="activeRouteGroups.map((g) => ({ value: g.id, label: `${g.name}（${g.point_count ?? g.points?.length ?? 0}）` }))"
        />
        <span v-else class="muted" style="margin-left:10px;font-size:12.5px;flex:1;overflow:hidden;text-overflow:ellipsis">{{ groupDetail?.name || '未选择' }}</span>
        <span class="bz-panel-tools">
          <a-tooltip v-if="sub === 'route'" title="新增任务组"><a-button size="small" :disabled="!canOperate || !selRoute" @click="openCreateGroup('track')"><PlusOutlined /></a-button></a-tooltip>
          <a-tooltip title="编辑任务组"><a-button size="small" :disabled="!canOperate || !groupDetail" @click="openEditGroup"><EditOutlined /></a-button></a-tooltip>
          <a-tooltip title="删除任务组"><a-button size="small" danger :disabled="!canOperate || !groupDetail || runningThis" @click="delGroup"><DeleteOutlined /></a-button></a-tooltip>
        </span>
      </div>

      <div class="rt-acts">
        <a-button size="small" :disabled="!canOperate || !groupDetail" @click="openPoint()">新增任务点</a-button>
        <a-button size="small" type="primary" :danger="runningThis" :disabled="!groupDetail || (!runningThis && !canTask)" @click="toggleRun">
          {{ runningThis ? '停止任务' : '启动任务' }}
        </a-button>
      </div>

      <a-spin :spinning="loadingGroup" style="flex:1;min-height:0">
        <ul class="rt-pts rt-scroll">
          <li v-for="(p, i) in groupPoints" :key="p.id" :class="{ on: i === selPtIdx }" @click="selPtIdx = i">
            <i class="mono">{{ i + 1 }}</i>
            <div>
              <b :title="p.name">{{ p.name }}</b>
              <small>
                {{ p.actions.map(actionLabel).join(' / ') }} ·
                <span class="mono">
                  {{ p.pose ? `${p.pose.x.toFixed(2)}, ${p.pose.y.toFixed(2)}` : p.gps ? `${p.gps.lng.toFixed(5)}, ${p.gps.lat.toFixed(5)}` : '—' }}
                </span>
              </small>
            </div>
            <span class="bz-ops" @click.stop>
              <a v-if="canOperate && i > 0" title="上移" @click="movePoint(i, -1)"><ArrowUpOutlined /></a>
              <a v-if="canOperate && i < groupPoints.length - 1" title="下移" @click="movePoint(i, 1)"><ArrowDownOutlined /></a>
              <a v-if="canOperate" @click="openPoint(p)">编辑</a>
              <a v-if="canTask && canNavSupport('point')" @click="gotoPoint(p)">到点</a>
              <a v-if="canOperate" class="d" @click="delPoint(p)">删除</a>
            </span>
          </li>
          <li v-if="!groupPoints.length" class="empty">
            {{ groupDetail ? '暂无任务点，点击「新增任务点」' : sub === 'pub' ? '请先新增发布点任务组' : '请先选择路线并新增任务组' }}
          </li>
        </ul>
      </a-spin>

      <div class="rt-pose">
        <a-badge :status="hasNav ? (navState?.localized ? 'success' : 'processing') : 'default'" />
        实时位姿
        <b class="mono">{{ worldPose ? `${worldPose.x.toFixed(2)}, ${worldPose.y.toFixed(2)}, ${Math.round(worldPose.yaw)}°` : '未上报' }}</b>
      </div>
    </div>
  </div>

  <!-- 弹窗：录制路线 -->
  <a-modal v-model:open="recOpen" title="录制路线" :width="440" ok-text="开始录制" @ok="okRec">
    <a-form layout="vertical" class="bz-form" style="margin-top:12px">
      <a-form-item v-if="!isGpsMap" label="所属地图">
        <a-select v-model:value="rec.mapId" :options="maps.map((m) => ({ value: m.id, label: m.name }))" :disabled="hasNav && !!navMapObj" />
      </a-form-item>
      <a-form-item label="路线名称"><a-input v-model:value="rec.name" placeholder="请输入路线名称" :maxlength="64" /></a-form-item>
    </a-form>
    <div class="bz-hint"><InfoCircleOutlined /><span>开始录制后遥控机器人沿巡检路径行走，录制的起点即为循迹任务的起点。</span></div>
  </a-modal>

  <!-- 弹窗：编辑路线 -->
  <a-modal v-model:open="routeEditOpen" title="编辑路线" :width="420" @ok="saveRouteEdit">
    <a-form layout="vertical" class="bz-form" style="margin-top:12px">
      <a-form-item label="路线名称"><a-input v-model:value="routeEditForm.name" :maxlength="128" /></a-form-item>
      <a-form-item label="轨迹平滑"><a-switch v-model:checked="routeEditForm.smooth" /></a-form-item>
    </a-form>
  </a-modal>

  <!-- 弹窗：新建 / 编辑任务组 -->
  <a-modal v-model:open="gOpen" :title="gEditId ? '编辑任务组' : '新建任务组'" :width="420" @ok="okGroup">
    <a-form layout="vertical" class="bz-form" style="margin-top:12px">
      <a-form-item v-if="gf.type === 'track'" label="所属路线"><a-input :value="selRoute?.name" disabled /></a-form-item>
      <a-form-item v-else-if="!isGpsMap" label="所属地图">
        <a-select v-model:value="gf.mapId" allow-clear placeholder="请选择地图" :options="maps.map((m) => ({ value: m.id, label: m.name }))" />
      </a-form-item>
      <a-form-item label="任务组名称"><a-input v-model:value="gf.name" placeholder="如：日常巡检" :maxlength="64" /></a-form-item>
      <a-form-item label="备注"><a-input v-model:value="gf.remark" placeholder="选填" :maxlength="255" /></a-form-item>
    </a-form>
  </a-modal>

  <!-- 弹窗：任务点（动作与扩展参数全部按 capabilities.point_actions / point_params 动态渲染） -->
  <a-modal v-model:open="pOpen" :title="editPointId ? '编辑任务点' : '添加任务点'" :width="660" @ok="okPoint">
    <a-form layout="vertical" class="bz-form" style="margin-top:12px">
      <a-row :gutter="12">
        <a-col :span="10"><a-form-item label="点位名称"><a-input v-model:value="pf.name" placeholder="如：配电柜 1# 柜门" :maxlength="64" /></a-form-item></a-col>
        <a-col :span="14">
          <a-form-item label="执行动作（可多选）">
            <a-select
              v-model:value="pf.actions"
              mode="multiple"
              placeholder="选择动作"
              :options="pointActions.map((k) => ({ value: k, label: actionLabel(k) }))"
            />
          </a-form-item>
        </a-col>
      </a-row>

      <a-row v-if="!isGpsMap" :gutter="10">
        <a-col :span="5"><a-form-item label="X (m)"><a-input-number v-model:value="pf.x" :step="0.1" style="width:100%" /></a-form-item></a-col>
        <a-col :span="5"><a-form-item label="Y (m)"><a-input-number v-model:value="pf.y" :step="0.1" style="width:100%" /></a-form-item></a-col>
        <a-col :span="4"><a-form-item label="Z (m)"><a-input-number v-model:value="pf.z" :step="0.1" style="width:100%" /></a-form-item></a-col>
        <a-col :span="4"><a-form-item label="航向 °"><a-input-number v-model:value="pf.yaw" :min="-180" :max="180" style="width:100%" /></a-form-item></a-col>
        <a-col :span="6">
          <a-form-item label="快捷拾取">
            <a-space :size="4">
              <a-button size="small" @click="useCurrentPose">当前位姿</a-button>
              <a-button size="small" @click="pOpen = false; pickingOnMap = true">地图选点</a-button>
            </a-space>
          </a-form-item>
        </a-col>
      </a-row>
      <a-row v-else :gutter="10">
        <a-col :span="6"><a-form-item label="经度 lng"><a-input-number v-model:value="pf.lng" :step="0.0001" style="width:100%" /></a-form-item></a-col>
        <a-col :span="6"><a-form-item label="纬度 lat"><a-input-number v-model:value="pf.lat" :step="0.0001" style="width:100%" /></a-form-item></a-col>
        <a-col :span="6"><a-form-item label="海拔 alt"><a-input-number v-model:value="pf.alt" :step="0.5" style="width:100%" /></a-form-item></a-col>
        <a-col :span="6"><a-form-item label=" "><a-button block @click="useCurrentPose">当前 GPS</a-button></a-form-item></a-col>
      </a-row>

      <a-row :gutter="12">
        <a-col :span="10"><a-form-item label="云台预置点"><a-input v-model:value="pf.preset" placeholder="选填，如：预置点1" :maxlength="32" /></a-form-item></a-col>
        <a-col :span="14"><a-form-item label="大模型识别提示词"><a-input v-model:value="pf.prompt" placeholder="选填，如：检查柜门是否关闭" :maxlength="1000" /></a-form-item></a-col>
      </a-row>

      <!-- 按型号 capabilities.point_params 动态渲染扩展参数 -->
      <a-row v-if="pointParams.length" :gutter="12">
        <a-col v-for="param in pointParams" :key="param.key" :span="8">
          <a-form-item :label="param.label">
            <a-select v-if="param.type === 'enum'" v-model:value="pf.params[param.key]" :options="paramOptionsList(param)" />
            <a-switch v-else-if="param.type === 'boolean'" v-model:checked="pf.params[param.key]" />
            <a-input-number
              v-else-if="param.type === 'number'"
              v-model:value="pf.params[param.key]"
              :min="param.min"
              :max="param.max"
              :step="param.step ?? 1"
              style="width:100%"
            />
            <a-input v-else v-model:value="pf.params[param.key]" />
          </a-form-item>
        </a-col>
      </a-row>
    </a-form>
  </a-modal>
</template>

<style scoped>
.rt-wrap { grid-template-columns: 260px minmax(0, 1fr) 370px; }
.rt-col { display: flex; flex-direction: column; min-height: 0; }
.rt-scroll { flex: 1; min-height: 0; overflow: auto; }
.rt-mode { position: absolute; z-index: 2; right: 10px; top: 10px; }
.bz-fill > .pp-panel-h h3 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rt-gsel { flex: 1; min-width: 0; margin-left: 10px; }
.rt-acts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--line); }
.rt-pts { list-style: none; margin: 0; padding: 4px 8px; max-height: calc(var(--workspace-h) - 172px); }
.rt-pts li { display: flex; align-items: center; gap: 10px; padding: 8px 6px; border-bottom: 1px dashed var(--line); cursor: pointer; border-radius: 7px; }
.rt-pts li:hover { background: rgba(46,211,230,.05); } .rt-pts li.on { background: var(--accent-soft); }
.rt-pts li > i { width: 22px; height: 22px; flex: none; display: grid; place-items: center; font-size: 11px; font-style: normal; color: #FFD08A; border: 1.5px solid #FFC15C; border-radius: 50%; }
.rt-pts li > div { flex: 1; min-width: 0; } .rt-pts b { display: block; font-size: 13px; font-weight: 500; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } .rt-pts small { display: block; font-size: 11.5px; color: var(--muted); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.rt-pts li.empty { justify-content: center; padding: 40px 0; color: var(--faint); font-size: 12.5px; border: 0; cursor: default; }
.rt-pose { padding: 8px 14px; font-size: 12px; color: var(--muted); border-top: 1px solid var(--line); } .rt-pose b { margin-left: 6px; font-weight: 500; color: var(--text); }
</style>
