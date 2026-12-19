<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Modal, message } from 'ant-design-vue'
import {
  DashboardOutlined, AppstoreOutlined, FundProjectionScreenOutlined,
  ToolOutlined, CalendarOutlined, PlusOutlined, SearchOutlined,
  EditOutlined, ExpandOutlined,
  CheckCircleOutlined, ExclamationCircleOutlined,
  VideoCameraOutlined, SettingOutlined, DownOutlined,
  LeftOutlined, RightOutlined,
} from '@ant-design/icons-vue'
import ModuleShell from '@/components/proto/ModuleShell.vue'
import ScenePlan from '@/components/proto/ScenePlan.vue'
import {
  SCENE_STATUS, SCENE_TYPES, TYPE_COLOR, PLAN_LEGEND, LC_FLOW,
  FACILITY_CATEGORIES, FACILITY_STATUS,
  type SceneStatus, type PlanItem,
} from '@/mock/scenes'
import {
  scenesApi,
  type SceneOut, type SceneDetailOut, type SceneDeviceOut, type FacilityOut, type FacilityStatusKey,
  type BookingOut, type BookingStatusKey,
} from '@/api/scenes'
import { ApiError } from '@/api'
import { devicesApi } from '@/api/devices'
import { wsClient } from '@/api/ws'
import { syncSceneAreaName } from './device/store'

document.title = '场景管理 · 具身智能训练场'
const router = useRouter()

const MENU = [
  { key: 'overview', label: '场景总览', icon: DashboardOutlined,            group: '概览' },
  { key: 'lib',      label: '场景列表', icon: AppstoreOutlined,             group: '场景' },
  { key: 'facility', label: '设施管理', icon: ToolOutlined,                 group: '场景' },
  { key: 'booking',  label: '预约排程', icon: CalendarOutlined,             group: '场景' },
  { key: 'screen',   label: '大屏展示', icon: FundProjectionScreenOutlined,  group: '展示' },
]
const tab = ref('overview')
const openScreen = () => window.open(router.resolve('/m/scene/screen').href, '_blank')
const onTab = (k: string) => { if (k === 'screen') { openScreen(); return } tab.value = k }

// ── 通用辅助 ──────────────────────────────────────────────
const BOOK_STATUS: Record<string, { t: string; c: string }> = {
  confirmed: { t: '已确认', c: '#45E3A8' },
  pending:   { t: '待审核', c: '#FFC15C' },
  cancelled: { t: '已取消', c: '#8EA6BE' },
}
const STATUS_KEY_BY_LABEL: Record<string, SceneStatus> = {
  正式启用: 'active', 试运行: 'trial', 建设中: 'building', 规划中: 'planning', 维护中: 'maint', 已停用: 'retired',
}
const FAC_STATUS_KEY_BY_LABEL: Record<string, FacilityStatusKey> = {
  正常: 'normal', 损坏: 'damaged', 维修中: 'repairing', 已报废: 'scrapped',
}
const BOOK_STATUS_KEY_BY_LABEL: Record<string, BookingStatusKey> = {
  已确认: 'confirmed', 待审核: 'pending', 已取消: 'cancelled',
}

const typeColor = (t?: string | null) => (t && TYPE_COLOR[t]) || '#2ED3E6'
const statusMeta = (s?: string | null) =>
  (s && SCENE_STATUS[s as SceneStatus]) || { t: s || '-', c: '#8EA6BE', b: 'default' as const }
const facStatusMeta = (s?: string | null) =>
  (s && FACILITY_STATUS[s]) || { t: s || '-', c: '#8EA6BE' }
const bookStatusMeta = (s?: string | null) =>
  (s && BOOK_STATUS[s]) || { t: s || '-', c: '#8EA6BE' }

function errMsg(e: unknown, fallback = '操作失败') {
  return e instanceof ApiError ? e.message : (e as Error)?.message || fallback
}
function fmtDate(v?: string | null) {
  return v ? v.slice(0, 10) : '-'
}
function fmtTime(v?: string | null) {
  return v ? v.slice(0, 5) : '-'
}
function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function defaultPlan(name: string): PlanItem[] {
  return [{ k: 'zone', x: 8, y: 8, w: 144, h: 84, t: name }]
}

// ── 全局场景数据 ──────────────────────────────────────────
const scenesLoading = ref(false)
const allScenes = ref<SceneOut[]>([])
const sceneTypes = ref<string[]>([...SCENE_TYPES])
const facilityCats = ref<string[]>([...FACILITY_CATEGORIES])
const planCache = reactive<Record<number, PlanItem[]>>({})

const sceneById = computed(() => {
  const m = new Map<number, SceneOut>()
  for (const s of allScenes.value) m.set(s.id, s)
  return m
})

function planOf(s: SceneOut): PlanItem[] {
  return planCache[s.id]?.length ? planCache[s.id] : defaultPlan(s.name)
}

async function loadOptions() {
  try {
    const opt = await scenesApi.options()
    if (Array.isArray(opt.types) && opt.types.length) {
      sceneTypes.value = opt.types.map((x: unknown) => (typeof x === 'string' ? x : String((x as { value?: string; label?: string }).value ?? (x as { label?: string }).label ?? '')))
        .filter(Boolean)
    }
    if (Array.isArray(opt.facility_categories) && opt.facility_categories.length) {
      facilityCats.value = opt.facility_categories.map((x: unknown) => (typeof x === 'string' ? x : String((x as { value?: string; label?: string }).value ?? (x as { label?: string }).label ?? '')))
        .filter(Boolean)
    }
  } catch { /* fallback to defaults */ }
}

async function loadScenes(keepId?: number) {
  scenesLoading.value = true
  try {
    const res = await scenesApi.list({ size: 100 })
    allScenes.value = res.items ?? []
    const targetId = keepId ?? cur.value?.id
    if (targetId && allScenes.value.some((s) => s.id === targetId)) {
      cur.value = allScenes.value.find((s) => s.id === targetId) ?? null
    } else {
      cur.value = allScenes.value[0] ?? null
    }
    if (!fSceneId.value && allScenes.value.length) {
      fSceneId.value = allScenes.value[0].id
    }
  } catch (e) {
    message.error(errMsg(e, '加载场景列表失败'))
  } finally {
    scenesLoading.value = false
  }
}

// ── 总览 ─────────────────────────────────────────────────
interface SceneOverviewPayload {
  total?: number
  bookable?: number
  total_area?: number
  total_capacity?: number
  by_type?: { type: string; count: number }[]
  by_status?: { status: string; label?: string; count: number }[]
  facilities?: Record<string, number>
  abnormal_facilities?: FacilityOut[]
  bookings?: { today?: number; pending?: number }
  upcoming_bookings?: BookingOut[]
}

const overviewData = ref<SceneOverviewPayload | null>(null)
const damagedFacilities = ref<FacilityOut[]>([])
const overviewBookings = ref<BookingOut[]>([])

async function loadOverview() {
  try {
    const ov = (await scenesApi.overview()) as SceneOverviewPayload
    overviewData.value = ov
    damagedFacilities.value = ov.abnormal_facilities ?? []
    overviewBookings.value = ov.upcoming_bookings ?? []
  } catch (e) {
    message.error(errMsg(e, '加载总览数据失败'))
  }
}

const statusCount = (s: SceneStatus) => allScenes.value.filter((x) => x.status === s).length
const overviewStatusCount = (s: SceneStatus) => {
  const row = overviewData.value?.by_status?.find((x) => x.status === s)
  return row ? row.count : statusCount(s)
}
const overviewTotalCount = computed(() => overviewData.value?.total ?? allScenes.value.length)
const overviewKpis = computed(() => {
  const ov = overviewData.value
  const totalArea = ov?.total_area ?? allScenes.value.filter((s) => s.status !== 'retired').reduce((a, s) => a + Number(s.area || 0), 0)
  return [
    { l: '场景总数',   v: ov?.total ?? allScenes.value.length, u: '个', k: '#2ED3E6' },
    { l: '正式启用',   v: overviewStatusCount('active'),       u: '个', k: '#45E3A8' },
    { l: '试运行',     v: overviewStatusCount('trial'),        u: '个', k: '#FFC15C' },
    { l: '建设中',     v: overviewStatusCount('building'),     u: '个', k: '#5B9BFF' },
    { l: '维护中',     v: overviewStatusCount('maint'),        u: '个', k: '#FFA940' },
    { l: '场地总面积', v: Number(totalArea || 0).toLocaleString('en-US'), u: 'm²', k: '#B48CFF' },
  ]
})
const overviewTypeStats = computed(() => {
  const ovTypes = overviewData.value?.by_type
  if (ovTypes?.length) {
    return ovTypes.map((x) => ({
      t: x.type,
      c: typeColor(x.type),
      n: x.count,
      area: allScenes.value.filter((s) => s.type === x.type).reduce((a, s) => a + Number(s.area || 0), 0),
    })).filter((x) => x.n > 0)
  }
  const types = Array.from(new Set([...sceneTypes.value, ...allScenes.value.map((s) => s.type)]))
  return types
    .map((t) => ({
      t,
      c: typeColor(t),
      n: allScenes.value.filter((s) => s.type === t).length,
      area: allScenes.value.filter((s) => s.type === t).reduce((a, s) => a + Number(s.area || 0), 0),
    }))
    .filter((x) => x.n > 0)
})

// ── 场景列表与详情 ────────────────────────────────────────
const f = reactive({ type: '全部', status: '全部', kw: '' })
const list = computed(() =>
  allScenes.value.filter((s) => {
    const kw = f.kw.trim().toLowerCase()
    const stMatch = f.status === '全部' || statusMeta(s.status).t === f.status || s.status === f.status
    return (
      (f.type === '全部' || s.type === f.type) &&
      stMatch &&
      (!kw || s.name.toLowerCase().includes(kw) || s.code.toLowerCase().includes(kw))
    )
  })
)

const cur = ref<SceneOut | null>(null)
const curDetail = ref<SceneDetailOut | null>(null)
const curFacilities = ref<FacilityOut[]>([])
const curBookings = ref<BookingOut[]>([])
const curDevices = ref<SceneDeviceOut[]>([])
const detailLoading = ref(false)
const detailTab = ref<'base' | 'lc' | 'facility' | 'devices'>('base')
const planOpen = ref(false)
const planEditing = ref(false)
const planSaving = ref(false)
const planJsonText = ref('')
const planJsonErr = ref('')

const assignOpen = ref(false)
const unassignedLoading = ref(false)
const assignSubmitting = ref(false)
const unassignedDevices = ref<SceneDeviceOut[]>([])
const assignSelectedIds = ref<number[]>([])

async function loadSceneDetail(sceneId: number) {
  detailLoading.value = true
  try {
    const [detail, facRes, bkRes, devRes] = await Promise.all([
      scenesApi.get(sceneId),
      scenesApi.listFacilities({ scene_id: sceneId, size: 100 }),
      scenesApi.listBookings({ scene_id: sceneId, date_from: todayStr(), size: 10 }),
      scenesApi.listDevices(sceneId),
    ])
    curDetail.value = detail
    if (detail.plan?.length) planCache[sceneId] = detail.plan
    curFacilities.value = facRes.items ?? []
    curBookings.value = bkRes.items ?? []
    curDevices.value = devRes ?? []
  } catch (e) {
    message.error(errMsg(e, '加载场景详情失败'))
  } finally {
    detailLoading.value = false
  }
}

watch(() => cur.value?.id, (id) => {
  if (id) loadSceneDetail(id)
  else {
    curDetail.value = null
    curFacilities.value = []
    curBookings.value = []
    curDevices.value = []
  }
})

watch(planOpen, (v) => {
  if (!v) {
    planEditing.value = false
    planJsonErr.value = ''
  }
})

const curPlan = computed(() => {
  if (curDetail.value?.plan?.length) return curDetail.value.plan
  return cur.value ? defaultPlan(cur.value.name) : []
})

const planPreviewItems = computed<PlanItem[]>(() => {
  try {
    const parsed = JSON.parse(planJsonText.value)
    return Array.isArray(parsed) ? (parsed as PlanItem[]) : curPlan.value
  } catch {
    return curPlan.value
  }
})

function startPlanEdit() {
  planJsonText.value = JSON.stringify(curPlan.value, null, 2)
  planJsonErr.value = ''
  planEditing.value = true
}

async function savePlanEdit() {
  if (!cur.value) return
  let parsed: unknown
  try {
    parsed = JSON.parse(planJsonText.value)
  } catch (e) {
    planJsonErr.value = `JSON 格式错误：${(e as Error).message}`
    return
  }
  if (!Array.isArray(parsed)) {
    planJsonErr.value = '平面图布局必须为元素数组（JSON Array）'
    return
  }
  planJsonErr.value = ''
  planSaving.value = true
  try {
    const updated = await scenesApi.savePlan(cur.value.id, {
      plan: parsed as PlanItem[],
      version: curDetail.value?.version,
    })
    curDetail.value = updated
    if (updated.plan) planCache[cur.value.id] = updated.plan
    planEditing.value = false
    message.success('场景平面图已保存')
  } catch (e) {
    message.error(errMsg(e, '保存平面图失败'))
    if (e instanceof ApiError && e.code === 40905 && cur.value) {
      loadSceneDetail(cur.value.id)
    }
  } finally {
    planSaving.value = false
  }
}

async function loadUnassignedDevices() {
  unassignedLoading.value = true
  try {
    const res = await devicesApi.list({ unassigned: true, size: 100 })
    unassignedDevices.value = (res.items ?? []) as unknown as SceneDeviceOut[]
  } catch (e) {
    message.error(errMsg(e, '加载未分配设备失败'))
  } finally {
    unassignedLoading.value = false
  }
}

function openAssignModal() {
  assignSelectedIds.value = []
  assignOpen.value = true
  loadUnassignedDevices()
}

async function submitAssignDevices() {
  if (!cur.value) return
  if (!assignSelectedIds.value.length) {
    message.warning('请至少选择一台设备')
    return
  }
  assignSubmitting.value = true
  try {
    await scenesApi.assignDevices(cur.value.id, assignSelectedIds.value)
    message.success(`已关联 ${assignSelectedIds.value.length} 台设备`)
    assignOpen.value = false
    await Promise.all([loadSceneDetail(cur.value.id), loadScenes(cur.value.id)])
  } catch (e) {
    message.error(errMsg(e, '关联设备失败'))
  } finally {
    assignSubmitting.value = false
  }
}

function removeSceneDevice(d: SceneDeviceOut) {
  if (!cur.value) return
  const sceneId = cur.value.id
  Modal.confirm({
    title: `将「${d.name}」移出场景？`,
    content: '移出后该设备将变为未分配场景状态，可重新关联到其他场景。',
    okText: '确认移出',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      try {
        await scenesApi.removeDevices(sceneId, [d.id])
        message.success('已移出场景')
        await Promise.all([loadSceneDetail(sceneId), loadScenes(sceneId)])
      } catch (e) {
        message.error(errMsg(e, '移出设备失败'))
      }
    },
  })
}

// 新建 / 编辑场景
const sceneFormOpen = ref(false)
const sceneSubmitting = ref(false)
const editingScene = ref<SceneOut | null>(null)
const sceneForm = reactive({
  name: '', type: '综合', area: 500, capacity: 6,
  open_hours: '08:00–20:00', owner: '', location: '', difficulty: 3, description: '',
})
const openAddScene = () => {
  editingScene.value = null
  Object.assign(sceneForm, {
    name: '', type: sceneTypes.value[0] || '综合', area: 500, capacity: 6,
    open_hours: '08:00–20:00', owner: '', location: '', difficulty: 3, description: '',
  })
  sceneFormOpen.value = true
}
const openEditScene = (s: SceneOut) => {
  editingScene.value = s
  Object.assign(sceneForm, {
    name: s.name,
    type: s.type,
    area: s.area ?? 500,
    capacity: s.capacity ?? 6,
    open_hours: s.open_hours ?? '',
    owner: s.owner ?? '',
    location: s.location ?? '',
    difficulty: s.difficulty ?? 3,
    description: s.description ?? '',
  })
  sceneFormOpen.value = true
}
async function submitScene() {
  const name = sceneForm.name.trim()
  if (!name) { message.warning('请输入场景名称'); return }
  sceneSubmitting.value = true
  try {
    if (editingScene.value) {
      const oldName = editingScene.value.name
      const updated = await scenesApi.update(editingScene.value.id, {
        name,
        type: sceneForm.type,
        area: sceneForm.area,
        capacity: sceneForm.capacity,
        open_hours: sceneForm.open_hours || null,
        owner: sceneForm.owner || null,
        location: sceneForm.location || null,
        difficulty: sceneForm.difficulty,
        description: sceneForm.description || null,
        version: editingScene.value.version,
      })
      syncSceneAreaName(oldName, name)
      message.success('场景信息已更新')
      sceneFormOpen.value = false
      await loadScenes(updated.id)
      await loadSceneDetail(updated.id)
    } else {
      const created = await scenesApi.create({
        name,
        type: sceneForm.type,
        area: sceneForm.area,
        capacity: sceneForm.capacity,
        open_hours: sceneForm.open_hours || null,
        owner: sceneForm.owner || null,
        location: sceneForm.location || null,
        difficulty: sceneForm.difficulty,
        description: sceneForm.description || null,
        tags: [],
      })
      message.success('场景已创建')
      sceneFormOpen.value = false
      await loadScenes(created.id)
      await loadOverview()
    }
  } catch (e) {
    message.error(errMsg(e, '保存场景失败'))
  } finally {
    sceneSubmitting.value = false
  }
}

function deleteScene(s: SceneOut) {
  Modal.confirm({
    title: `删除场景「${s.name}」？`,
    content: '删除后该场景的档案将不可恢复。',
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      try {
        await scenesApi.delete(s.id)
        message.success('场景已删除')
        await loadScenes()
        await loadOverview()
      } catch (e) {
        message.error(errMsg(e, '删除场景失败'))
      }
    },
  })
}

// 变更状态
const lcConfirmOpen = ref(false)
const lcSubmitting = ref(false)
const lcRemark = ref('')
const lcTargetStatus = ref<SceneStatus | null>(null)
const cameraOpen = ref(false)
const openChangeStatus = (s: SceneStatus) => { lcTargetStatus.value = s; lcRemark.value = ''; lcConfirmOpen.value = true }
async function pushStatus() {
  if (!cur.value || !lcTargetStatus.value) return
  lcSubmitting.value = true
  try {
    const res = await scenesApi.changeStatus(cur.value.id, {
      status: lcTargetStatus.value,
      remark: lcRemark.value.trim() || null,
    })
    lcConfirmOpen.value = false
    const extra = res.affected_bookings ? `（影响 ${res.affected_bookings} 条预约）` : ''
    message.success(`状态已更新为「${statusMeta(res.status).t}」${extra}`)
    await loadScenes(res.id)
    await loadSceneDetail(res.id)
    await loadOverview()
  } catch (e) {
    message.error(errMsg(e, '变更状态失败'))
  } finally {
    lcSubmitting.value = false
  }
}

// ── 设施管理 ─────────────────────────────────────────────
const fSceneId = ref<number | undefined>()
const fScene = computed(() => (fSceneId.value ? sceneById.value.get(fSceneId.value) ?? null : null))
const fFilter = reactive({ category: '全部', status: '全部', kw: '' })
const facLoading = ref(false)
const facilityList = ref<FacilityOut[]>([])
const facTotal = ref(0)
const facPage = ref(1)
const facPageSize = 10
const facStats = ref<Record<string, number>>({})

async function loadFacilities() {
  facLoading.value = true
  try {
    const res = await scenesApi.listFacilities({
      scene_id: fSceneId.value,
      category: fFilter.category !== '全部' ? fFilter.category : undefined,
      status: fFilter.status !== '全部' ? FAC_STATUS_KEY_BY_LABEL[fFilter.status] : undefined,
      keyword: fFilter.kw.trim() || undefined,
      page: facPage.value,
      size: facPageSize,
    })
    facilityList.value = res.items ?? []
    facTotal.value = res.total ?? 0
    facStats.value = res.stats ?? {}
  } catch (e) {
    message.error(errMsg(e, '加载设施列表失败'))
  } finally {
    facLoading.value = false
  }
}

let facKwTimer = 0
watch(() => fFilter.kw, () => {
  clearTimeout(facKwTimer)
  facKwTimer = window.setTimeout(() => { facPage.value = 1; loadFacilities() }, 260)
})
watch([() => fFilter.category, () => fFilter.status, fSceneId], () => { facPage.value = 1; loadFacilities() })
watch(facPage, () => { loadFacilities() })

const setFScene = (id: unknown) => { fSceneId.value = typeof id === 'number' ? id : undefined }

const facilityFormOpen = ref(false)
const facSubmitting = ref(false)
const editingFacility = ref<FacilityOut | null>(null)
const facilityForm = reactive({
  name: '', category: '障碍设施', qty: 1, spec: '', installed_at: '', remark: '',
})
const openAddFacility = () => {
  editingFacility.value = null
  Object.assign(facilityForm, { name: '', category: facilityCats.value[0] || '障碍设施', qty: 1, spec: '', installed_at: '', remark: '' })
  facilityFormOpen.value = true
}
const openEditFacility = (item: FacilityOut) => {
  editingFacility.value = item
  Object.assign(facilityForm, {
    name: item.name,
    category: item.category,
    qty: item.qty,
    spec: item.spec ?? '',
    installed_at: item.installed_at ? item.installed_at.slice(0, 10) : '',
    remark: item.remark ?? '',
  })
  facilityFormOpen.value = true
}
async function submitFacility() {
  if (!facilityForm.name.trim()) { message.warning('请输入设施名称'); return }
  const sceneId = editingFacility.value?.scene_id ?? fSceneId.value
  if (!sceneId) { message.warning('请先选择所属场景'); return }
  facSubmitting.value = true
  try {
    if (editingFacility.value) {
      await scenesApi.updateFacility(editingFacility.value.id, {
        name: facilityForm.name.trim(),
        category: facilityForm.category,
        qty: facilityForm.qty,
        spec: facilityForm.spec.trim() || null,
        installed_at: facilityForm.installed_at || null,
        remark: facilityForm.remark.trim() || null,
      })
      message.success('设施已更新')
    } else {
      await scenesApi.createFacility({
        scene_id: sceneId,
        name: facilityForm.name.trim(),
        category: facilityForm.category,
        qty: facilityForm.qty,
        spec: facilityForm.spec.trim() || null,
        installed_at: facilityForm.installed_at || null,
        status: 'normal',
        remark: facilityForm.remark.trim() || null,
      })
      message.success('设施已添加')
    }
    facilityFormOpen.value = false
    await loadFacilities()
    await loadOverview()
    if (cur.value?.id === sceneId) await loadSceneDetail(sceneId)
  } catch (e) {
    message.error(errMsg(e, '保存设施失败'))
  } finally {
    facSubmitting.value = false
  }
}
async function changeFacilityStatus(item: FacilityOut, s: FacilityStatusKey) {
  try {
    await scenesApi.updateFacility(item.id, { status: s })
    message.success(`${item.name} 状态已更新为「${facStatusMeta(s).t}」`)
    await loadFacilities()
    await loadOverview()
    if (cur.value?.id === item.scene_id) await loadSceneDetail(item.scene_id)
  } catch (e) {
    message.error(errMsg(e, '更新设施状态失败'))
  }
}
function deleteFacility(item: FacilityOut) {
  Modal.confirm({
    title: `删除设施「${item.name}」？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      try {
        await scenesApi.deleteFacility(item.id)
        message.success('设施已删除')
        await loadFacilities()
        await loadOverview()
        if (cur.value?.id === item.scene_id) await loadSceneDetail(item.scene_id)
      } catch (e) {
        message.error(errMsg(e, '删除设施失败'))
      }
    },
  })
}

// ── 预约排程 ─────────────────────────────────────────────
const today = new Date()
const calYear = ref(today.getFullYear())
const calMonth = ref(today.getMonth()) // 0-indexed
const calSceneId = ref<number | undefined>()

const calTitle = computed(() => `${calYear.value} 年 ${calMonth.value + 1} 月`)
const prevMonth = () => { if (calMonth.value === 0) { calYear.value--; calMonth.value = 11 } else calMonth.value-- }
const nextMonth = () => { if (calMonth.value === 11) { calYear.value++; calMonth.value = 0 } else calMonth.value++ }

const calRange = computed(() => {
  const y = calYear.value, m = calMonth.value
  const lastDay = new Date(y, m + 1, 0).getDate()
  const ym = `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${ym}-01`, to: `${ym}-${String(lastDay).padStart(2, '0')}` }
})

const calDays = computed(() => {
  const y = calYear.value, m = calMonth.value
  const first = new Date(y, m, 1).getDay()
  const days = new Date(y, m + 1, 0).getDate()
  const cells: { date: string | null; day: number }[] = []
  const pad = (first + 6) % 7
  for (let i = 0; i < pad; i++) cells.push({ date: null, day: 0 })
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    cells.push({ date: ds, day: d })
  }
  return cells
})

const calBookings = ref<BookingOut[]>([])
const calLoading = ref(false)

async function loadCalendarBookings() {
  calLoading.value = true
  try {
    calBookings.value = await scenesApi.calendarBookings({
      date_from: calRange.value.from,
      date_to: calRange.value.to,
      scene_id: calSceneId.value,
    })
  } catch (e) {
    message.error(errMsg(e, '加载日历预约失败'))
  } finally {
    calLoading.value = false
  }
}

watch([calYear, calMonth, calSceneId], () => {
  if (tab.value === 'booking') loadCalendarBookings()
})

const bookingSceneColor = (b: BookingOut) => typeColor(sceneById.value.get(b.scene_id)?.type)
const bookingSceneName = (b: BookingOut) => b.scene_name || sceneById.value.get(b.scene_id)?.name || `#${b.scene_id}`

const bookingsOnDay = (date: string) =>
  calBookings.value.filter((b) => b.booking_date === date && b.status !== 'cancelled')

const selectedDate = ref<string | null>(null)
const selectedDayBookings = computed(() => (selectedDate.value ? bookingsOnDay(selectedDate.value) : []))
const isToday = (date: string) => date === todayStr()

// 列表视图 & 统计
const bkView = ref<'cal' | 'list'>('cal')
const bkFilter = reactive({ sceneId: undefined as number | undefined, status: '全部', date: '' })
const bkLoading = ref(false)
const bkList = ref<BookingOut[]>([])
const bkTotal = ref(0)
const bkPage = ref(1)
const bkPageSize = 12
const bkSummary = reactive({ total: 0, confirmed: 0, pending: 0, cancelled: 0 })

async function loadBookingSummary() {
  try {
    const res = await scenesApi.listBookings({ size: 100 })
    const items = res.items ?? []
    bkSummary.total = res.total ?? items.length
    bkSummary.confirmed = items.filter((b) => b.status === 'confirmed').length
    bkSummary.pending = items.filter((b) => b.status === 'pending').length
    bkSummary.cancelled = items.filter((b) => b.status === 'cancelled').length
  } catch { /* ignore */ }
}

async function loadBookingList() {
  bkLoading.value = true
  try {
    const res = await scenesApi.listBookings({
      scene_id: bkFilter.sceneId,
      status: bkFilter.status !== '全部' ? BOOK_STATUS_KEY_BY_LABEL[bkFilter.status] : undefined,
      date_from: bkFilter.date || undefined,
      date_to: bkFilter.date || undefined,
      page: bkPage.value,
      size: bkPageSize,
    })
    bkList.value = res.items ?? []
    bkTotal.value = res.total ?? 0
  } catch (e) {
    message.error(errMsg(e, '加载预约列表失败'))
  } finally {
    bkLoading.value = false
  }
}

watch([() => bkFilter.sceneId, () => bkFilter.status, () => bkFilter.date], () => {
  bkPage.value = 1
  if (tab.value === 'booking') loadBookingList()
})

// 新建预约 & 服务端冲突检测
const bookingFormOpen = ref(false)
const bookingSubmitting = ref(false)
const bookingConflict = ref(false)
const bookingConflictMsg = ref('')
const bookingForm = reactive({
  sceneId: undefined as number | undefined,
  date: '',
  timeStart: '',
  timeEnd: '',
  team: '',
  purpose: '',
})

let checkTimer = 0
watch(
  () => [bookingForm.sceneId, bookingForm.date, bookingForm.timeStart, bookingForm.timeEnd] as const,
  ([sid, date, start, end]) => {
    clearTimeout(checkTimer)
    bookingConflict.value = false
    bookingConflictMsg.value = ''
    if (!sid || !date || !start || !end || end <= start) return
    checkTimer = window.setTimeout(async () => {
      try {
        const res = await scenesApi.checkBooking({
          scene_id: sid,
          booking_date: date,
          time_start: start,
          time_end: end,
          team: bookingForm.team || '检查',
          purpose: bookingForm.purpose || null,
        })
        const has = Boolean(res.conflict ?? res.has_conflict ?? (Array.isArray(res.conflicts) && res.conflicts.length > 0))
        bookingConflict.value = has
        bookingConflictMsg.value = res.message || '所选场景在该时段已有预约，请调整时间或更换场景。'
      } catch { /* ignore check error */ }
    }, 250)
  }
)

const openNewBooking = (date?: string) => {
  bookingConflict.value = false
  Object.assign(bookingForm, {
    sceneId: calSceneId.value,
    date: date ?? '',
    timeStart: '',
    timeEnd: '',
    team: '',
    purpose: '',
  })
  bookingFormOpen.value = true
}

async function submitBooking() {
  if (!bookingForm.sceneId || !bookingForm.date || !bookingForm.timeStart || !bookingForm.timeEnd) {
    message.warning('请完整选择场景、日期和时间段'); return
  }
  if (!bookingForm.team.trim()) { message.warning('请输入使用单位'); return }
  if (bookingForm.timeEnd <= bookingForm.timeStart) { message.warning('结束时间需晚于开始时间'); return }
  if (bookingConflict.value) { message.error('该时段已有预约，存在冲突，请调整时间'); return }
  bookingSubmitting.value = true
  try {
    await scenesApi.createBooking({
      scene_id: bookingForm.sceneId,
      booking_date: bookingForm.date,
      time_start: bookingForm.timeStart,
      time_end: bookingForm.timeEnd,
      team: bookingForm.team.trim(),
      purpose: bookingForm.purpose.trim() || null,
    })
    bookingFormOpen.value = false
    message.success('预约已提交，等待确认')
    await Promise.all([loadCalendarBookings(), loadBookingList(), loadBookingSummary(), loadOverview()])
    if (cur.value?.id === bookingForm.sceneId) await loadSceneDetail(bookingForm.sceneId)
  } catch (e) {
    message.error(errMsg(e, '提交预约失败'))
  } finally {
    bookingSubmitting.value = false
  }
}

async function approveBooking(b: BookingOut) {
  try {
    await scenesApi.confirmBooking(b.id)
    message.success(`已确认「${bookingSceneName(b)}」${b.booking_date} 的预约`)
    await Promise.all([loadCalendarBookings(), loadBookingList(), loadBookingSummary(), loadOverview()])
  } catch (e) {
    message.error(errMsg(e, '确认预约失败'))
  }
}

function cancelBooking(b: BookingOut) {
  Modal.confirm({
    title: `取消「${bookingSceneName(b)}」${b.booking_date} 的预约？`,
    okText: '确认取消',
    okType: 'danger',
    cancelText: '返回',
    async onOk() {
      try {
        await scenesApi.cancelBooking(b.id)
        message.success('已取消预约')
        await Promise.all([loadCalendarBookings(), loadBookingList(), loadBookingSummary(), loadOverview()])
      } catch (e) {
        message.error(errMsg(e, '取消预约失败'))
      }
    },
  })
}

watch(tab, (t) => {
  if (t === 'overview') loadOverview()
  else if (t === 'facility') loadFacilities()
  else if (t === 'booking') {
    loadCalendarBookings()
    loadBookingList()
    loadBookingSummary()
  }
})

let unsubSceneEvents: (() => void) | null = null

onMounted(async () => {
  await loadOptions()
  await loadScenes()
  await loadOverview()
  unsubSceneEvents = wsClient.subscribe('scene.events', () => {
    loadOverview()
    loadScenes(cur.value?.id)
    if (cur.value?.id) loadSceneDetail(cur.value.id)
  })
})

onBeforeUnmount(() => {
  unsubSceneEvents?.()
  unsubSceneEvents = null
})
</script>

<template>
  <ModuleShell :active="tab" title="场景管理" en="Scene Management" :menu="MENU" @update:active="onTab">

    <!-- ═══════════════ 场景总览 ═══════════════ -->
    <template v-if="tab === 'overview'">
      <div class="ov-page">

        <!-- 顶部标题 + KPI 行 -->
        <div class="ov-top">
          <div class="ov-title-row">
            <h2 class="ov-title">场景总览</h2>
            <a-button type="primary" size="small" @click="tab = 'lib'; openAddScene()"><PlusOutlined />新建场景</a-button>
          </div>
          <div class="ov-kpis">
            <div v-for="k in overviewKpis" :key="k.l" class="ov-kpi" :style="{ '--k': k.k }">
              <small>{{ k.l }}</small><b>{{ k.v }}<em>{{ k.u }}</em></b><span class="kpi-line" />
            </div>
          </div>
        </div>

        <!-- 主体三列网格 -->
        <div class="ov-grid">

          <!-- 左列：场景类型分布 -->
          <div class="pp-panel ov-col">
            <div class="pp-panel-h"><h3>场景类型分布</h3></div>
            <div class="ov-typelist">
              <div v-for="x in overviewTypeStats" :key="x.t" class="ov-typerow" :style="{ '--c': x.c }">
                <div class="ov-typerow-label"><i :style="{ background: x.c }" />{{ x.t }}</div>
                <div class="ov-typerow-bar"><div class="fill" :style="{ width: (overviewTotalCount ? (x.n / overviewTotalCount * 100) : 0) + '%' }" /></div>
                <div class="ov-typerow-val">{{ x.n }}个<template v-if="x.area > 0"> · {{ x.area.toLocaleString() }}m²</template></div>
              </div>
              <div v-if="!overviewTypeStats.length" class="bz-empty">暂无场景数据</div>
            </div>
            <div class="pp-panel-h" style="margin-top:auto;padding-top:10px;border-top:1px solid var(--line)"><h3>生命周期分布</h3><a class="r" style="font-size:12px;cursor:pointer" @click="tab='lib'">查看全部 →</a></div>
            <div class="ov-stages">
              <button v-for="st in LC_FLOW" :key="st" type="button" class="ov-stage" :style="{ '--c': statusMeta(st).c }" @click="tab='lib'; f.status = statusMeta(st).t">
                <small>{{ statusMeta(st).t }}</small>
                <b>{{ overviewStatusCount(st) }}<em>个</em></b>
              </button>
            </div>
          </div>

          <!-- 中列：设施异常 -->
          <div class="pp-panel ov-col">
            <div class="pp-panel-h">
              <h3>设施异常</h3>
              <a-badge v-if="damagedFacilities.length" :count="damagedFacilities.length" color="#FFA940" style="margin-left:6px" />
              <a class="r" style="font-size:12px;cursor:pointer" @click="tab='facility'">进入管理 →</a>
            </div>
            <div v-if="damagedFacilities.length" class="ov-alerts">
              <div v-for="item in damagedFacilities" :key="item.id" class="ov-alert" :class="item.status==='damaged'?'bad':'warn'">
                <ExclamationCircleOutlined style="flex:none;margin-top:2px" />
                <div><b>{{ item.scene_name || sceneById.get(item.scene_id)?.name || `#${item.scene_id}` }} · {{ item.name }}</b><span>{{ facStatusMeta(item.status).t }}{{ item.remark ? ' — '+item.remark : '' }}</span></div>
              </div>
            </div>
            <div v-else class="ov-empty"><CheckCircleOutlined style="color: var(--ok);font-size:20px" /><span>所有设施状态正常</span></div>
          </div>

          <!-- 右列：近期预约 -->
          <div class="pp-panel ov-col">
            <div class="pp-panel-h"><h3>近期预约</h3><a class="r" style="font-size:12px;cursor:pointer" @click="tab='booking'">查看全部 →</a></div>
            <div class="ov-bks">
              <div v-for="b in overviewBookings.slice(0,6)" :key="b.id" class="ov-bk" :style="{ '--c': bookStatusMeta(b.status).c }">
                <div class="ov-bk-date"><b>{{ b.booking_date.slice(8) }}</b><small>{{ +b.booking_date.slice(5,7) }}月</small></div>
                <div class="ov-bk-main">
                  <div class="ov-bk-t"><b>{{ b.purpose || b.team }}</b><em>{{ bookStatusMeta(b.status).t }}</em></div>
                  <small class="muted"><span class="mono">{{ fmtTime(b.time_start) }}–{{ fmtTime(b.time_end) }}</span> · {{ bookingSceneName(b) }}</small>
                </div>
              </div>
              <div v-if="!overviewBookings.length" class="bz-empty">暂无预约记录</div>
            </div>
          </div>

        </div>
      </div>
    </template>

    <!-- ═══════════════ 场景列表 ═══════════════ -->
    <template v-else-if="tab === 'lib'">
      <div class="sc-page">
        <div class="pp-panel sc-list">
          <!-- 标题行 -->
          <div class="sc-list-hd">
            <span class="sc-list-title">场景<em>{{ list.length }}/{{ allScenes.length }}</em></span>
            <a-button type="primary" size="small" @click="openAddScene"><PlusOutlined />新建</a-button>
          </div>
          <!-- 搜索 -->
          <div class="sc-search">
            <a-input v-model:value="f.kw" allow-clear placeholder="搜索名称 / 编号" size="small">
              <template #prefix><SearchOutlined class="muted" /></template>
            </a-input>
          </div>
          <!-- 类型筛选 -->
          <div class="sc-filter-group">
            <span class="sc-filter-label">类型</span>
            <div class="sc-tags">
              <button v-for="t in ['全部',...sceneTypes]" :key="t" type="button" :class="{ on: f.type===t }" @click="f.type=t">{{ t }}</button>
            </div>
          </div>
          <!-- 状态筛选 -->
          <div class="sc-filter-group">
            <span class="sc-filter-label">状态</span>
            <div class="sc-tags">
              <button v-for="s in ['全部','正式启用','试运行','建设中','规划中','维护中','已停用']" :key="s" type="button" :class="{ on: f.status===s }" @click="f.status=s">{{ s }}</button>
            </div>
          </div>
          <!-- 场景列表 -->
          <div class="sc-items">
            <a-spin :spinning="scenesLoading">
              <button v-for="s in list" :key="s.id" type="button" class="sc-item" :class="{ on: cur?.id===s.id }" :style="{ '--c': typeColor(s.type) }" @click="cur=s; detailTab='base'">
                <span class="sc-mini"><ScenePlan :items="planOf(s)" :labels="false" :anim="false" :dim="['planning','building'].includes(s.status)" /></span>
                <span class="sc-item-b">
                  <span class="sc-item-t"><b>{{ s.name }}</b><a-badge :status="statusMeta(s.status).b" :text="statusMeta(s.status).t" /></span>
                  <small><i :style="{ background: typeColor(s.type) }" />{{ s.type }} · {{ s.area ?? 0 }} m² · {{ s.location || '—' }}</small>
                </span>
              </button>
              <div v-if="!list.length && !scenesLoading" class="sc-empty">暂无匹配场景</div>
            </a-spin>
          </div>
        </div>

        <div v-if="cur" class="sc-detail">
          <div class="pp-panel sc-hd" :style="{ '--c': typeColor(cur.type) }">
            <div class="sc-hd-top">
              <div class="sc-hd-info">
                <div class="mono muted" style="font-size:12px">{{ cur.code }} · {{ cur.location || '未填写位置' }}</div>
                <h3>{{ cur.name }}</h3>
                <div class="sc-hd-tags">
                  <a-tag :style="{ color: typeColor(cur.type), borderColor: typeColor(cur.type)+'55', background: typeColor(cur.type)+'15' }">{{ cur.type }}</a-tag>
                  <a-badge :status="statusMeta(cur.status).b" :text="statusMeta(cur.status).t" />
                  <a-tag v-for="t in (cur.tags ?? [])" :key="t" style="font-size:11px">{{ t }}</a-tag>
                </div>
                <p class="muted" style="margin:8px 0 0;font-size:13px">{{ cur.description || '暂无场景描述' }}</p>
              </div>
              <div class="sc-hd-meta">
                <div><small>面积</small><b>{{ cur.area ?? 0 }} m²</b></div>
                <div><small>同时容纳</small><b>{{ cur.capacity ?? 0 }} 台</b></div>
                <div><small>开放时间</small><b>{{ cur.open_hours || '—' }}</b></div>
                <div><small>负责人</small><b>{{ cur.owner || '—' }}</b></div>
                <div><small>难度等级</small><b><a-rate :value="cur.difficulty ?? 0" disabled style="font-size:11px;color: var(--warn)" /></b></div>
                <div><small>创建日期</small><b class="mono">{{ fmtDate(cur.created_at) }}</b></div>
              </div>
            </div>
            <div class="sc-hd-actions">
              <a-button size="small" @click="planOpen=true"><ExpandOutlined />查看布局</a-button>
              <a-button size="small" @click="cameraOpen=true"><VideoCameraOutlined />监控视频</a-button>
              <a-button size="small" @click="openEditScene(cur)"><EditOutlined />编辑</a-button>
              <a-dropdown>
                <template #overlay>
                  <a-menu>
                    <a-menu-item-group title="切换状态">
                      <a-menu-item v-for="st in LC_FLOW" :key="st" :disabled="st===cur.status" @click="openChangeStatus(st)">
                        <a-badge :color="statusMeta(st).c" :text="statusMeta(st).t" />
                        <CheckCircleOutlined v-if="st===cur.status" style="margin-left:6px;color:#52c41a" />
                      </a-menu-item>
                    </a-menu-item-group>
                    <a-menu-divider />
                    <a-menu-item @click="tab='facility'; fSceneId=cur.id">管理设施</a-menu-item>
                    <a-menu-item @click="tab='booking'; calSceneId=cur.id">查看预约</a-menu-item>
                    <a-menu-divider />
                    <a-menu-item danger @click="deleteScene(cur)">删除场景</a-menu-item>
                  </a-menu>
                </template>
                <a-button size="small"><SettingOutlined />状态管理<DownOutlined /></a-button>
              </a-dropdown>
            </div>
          </div>

          <div class="pp-panel sc-body">
            <div class="sc-tabs">
              <button v-for="t in [{ k:'base',l:'基本档案' },{ k:'lc',l:'生命周期' },{ k:'facility',l:'设施清单' },{ k:'devices',l:'场景设备' }]"
                :key="t.k" type="button" :class="{ on: detailTab===t.k }" @click="detailTab=t.k as any">{{ t.l }}</button>
            </div>

            <!-- 基本档案 -->
            <div v-if="detailTab==='base'" class="sc-base-pane">
              <div class="sc-base-left">
                <div class="sc-sub-h">
                  场景平面图
                  <div class="sc-legend">
                    <span v-for="l in PLAN_LEGEND" :key="l.k"><i :style="{ background: l.c }" />{{ l.t }}</span>
                  </div>
                </div>
                <div class="sc-plan-b"><ScenePlan :key="cur.id + '-' + curPlan.length" :items="curPlan" :dim="['planning','building'].includes(cur.status)" /></div>
              </div>
              <div class="sc-base-right">
                <div class="sc-sub-h">设施概况<a style="margin-left:auto;font-size:12px;font-weight:400;cursor:pointer" @click="tab='facility'; fSceneId=cur.id">进入设施管理 →</a></div>
                <a-spin :spinning="detailLoading">
                  <div class="lg-rows">
                    <div v-for="item in curFacilities.slice(0,6)" :key="item.id" class="lg-row">
                      <b class="lg-col-name">{{ item.name }}</b>
                      <span class="muted" style="font-size:12px;flex:none">{{ item.category }}</span>
                      <span class="mono muted" style="font-size:12px;flex:none">×{{ item.qty }}</span>
                      <span :style="{ color: facStatusMeta(item.status).c, fontSize:'12px', flex:'none' }">{{ facStatusMeta(item.status).t }}</span>
                    </div>
                    <div v-if="!curFacilities.length" class="bz-empty" style="padding:12px">暂无设施记录</div>
                  </div>
                </a-spin>

                <div class="sc-sub-h" style="margin-top:16px">近期预约<a style="margin-left:auto;font-size:12px;font-weight:400;cursor:pointer" @click="tab='booking'; calSceneId=cur.id">进入排程 →</a></div>
                <div class="lg-rows">
                  <div v-for="b in curBookings.slice(0,4)" :key="b.id" class="lg-row">
                    <span class="mono muted lg-col-date">{{ b.booking_date.slice(5) }}</span>
                    <span class="mono lg-col-time">{{ fmtTime(b.time_start) }}–{{ fmtTime(b.time_end) }}</span>
                    <b class="lg-col-purpose">{{ b.purpose || b.team }}</b>
                    <em :style="{ color: bookStatusMeta(b.status).c, fontSize:'12px', fontStyle:'normal', flex:'none' }">{{ bookStatusMeta(b.status).t }}</em>
                  </div>
                  <div v-if="!curBookings.length" class="bz-empty" style="padding:12px">暂无预约记录</div>
                </div>
              </div>
            </div>

            <!-- 生命周期 -->
            <div v-else-if="detailTab==='lc'" class="sc-lc-pane">
              <div class="lc-track">
                <div v-for="(s,i) in LC_FLOW" :key="s" class="lc-node"
                  :class="{ done: LC_FLOW.indexOf(cur.status)>i, active: cur.status===s }">
                  <div class="lc-dot"><span>{{ i+1 }}</span></div>
                  <div v-if="i<LC_FLOW.length-1" class="lc-conn" />
                  <div class="lc-label">{{ statusMeta(s).t }}</div>
                </div>
              </div>
              <div class="sc-sub-h" style="margin-top:20px">状态变更记录</div>
              <a-timeline style="margin-top:14px;padding:0 4px">
                <a-timeline-item v-for="r in [...(curDetail?.lifecycle ?? [])].reverse()" :key="r.id" :color="statusMeta(r.status).c">
                  <div class="lc-rec">
                    <div class="lc-rec-head">
                      <span class="lc-rec-status" :style="{ color: statusMeta(r.status).c }">{{ statusMeta(r.status).t }}</span>
                      <span class="mono muted" style="font-size:12px">{{ fmtDate(r.created_at) }}</span>
                      <span class="muted" style="font-size:12px">{{ r.operator_name || '-' }}</span>
                    </div>
                    <p v-if="r.remark" class="lc-rec-remark">{{ r.remark }}</p>
                  </div>
                </a-timeline-item>
              </a-timeline>
              <div v-if="!(curDetail?.lifecycle?.length)" class="bz-empty">暂无状态变更记录</div>
            </div>

            <!-- 设施清单 -->
            <div v-else-if="detailTab==='facility'" class="sc-tab-pane">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
                <span class="muted" style="font-size:13px">共 {{ curFacilities.length }} 项设施</span>
                <a-button size="small" @click="tab='facility'; fSceneId=cur.id">进入设施管理</a-button>
              </div>
              <a-table :data-source="curFacilities" :loading="detailLoading" row-key="id" size="small" :pagination="false"
                :columns="[{title:'名称',dataIndex:'name',ellipsis:true},{title:'分类',dataIndex:'category',width:90},{title:'数量',dataIndex:'qty',width:60,align:'right'},{title:'规格',dataIndex:'spec',ellipsis:true},{title:'安装日期',key:'installed_at',width:100},{title:'状态',key:'status',width:80}]">
                <template #bodyCell="{ column, record }">
                  <template v-if="column.key==='installed_at'"><span class="mono">{{ fmtDate(record.installed_at) }}</span></template>
                  <template v-else-if="column.key==='status'"><span :style="{ color: facStatusMeta(record.status).c }">{{ facStatusMeta(record.status).t }}</span></template>
                </template>
              </a-table>
            </div>

            <!-- 场景设备 -->
            <div v-else-if="detailTab==='devices'" class="sc-tab-pane">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
                <span class="muted" style="font-size:13px">当前关联 {{ curDevices.length }} 台设备</span>
                <a-button type="primary" size="small" @click="openAssignModal"><PlusOutlined />关联设备</a-button>
              </div>
              <a-table :data-source="curDevices" :loading="detailLoading" row-key="id" size="small" :pagination="false"
                :locale="{ emptyText: '该场景暂未关联设备' }"
                :columns="[
                  { title: '编号', dataIndex: 'code', width: 90 },
                  { title: '设备名称', dataIndex: 'name', ellipsis: true },
                  { title: '型号/类型', key: 'model', width: 150, ellipsis: true },
                  { title: '状态', key: 'status', width: 85 },
                  { title: '电量', key: 'battery', width: 75 },
                  { title: '操作', key: 'action', width: 95 },
                ]">
                <template #bodyCell="{ column, record }">
                  <template v-if="column.key==='model'">{{ record.model_name || record.category_name || '-' }}</template>
                  <template v-else-if="column.key==='status'">
                    <a-tag :color="record.status==='online'?'green':record.status==='fault'?'red':record.status==='maintenance'?'orange':'default'" style="margin:0">{{ record.status }}</a-tag>
                  </template>
                  <template v-else-if="column.key==='battery'"><span class="mono">{{ record.battery != null ? record.battery + '%' : '-' }}</span></template>
                  <template v-else-if="column.key==='action'">
                    <a style="color: var(--crit);font-size:12px;cursor:pointer" @click="removeSceneDevice(record as SceneDeviceOut)">移出场景</a>
                  </template>
                </template>
              </a-table>
            </div>
          </div>
        </div>
        <div v-else class="pp-panel bz-empty" style="display:flex;align-items:center;justify-content:center">
          暂无场景，请点击左上角「新建」创建训练场景
        </div>
      </div>
    </template>

    <!-- ═══════════════ 设施管理 ═══════════════ -->
    <template v-else-if="tab === 'facility'">
      <!-- 页头 -->
      <div class="pp-head">
        <div>
          <h2>设施管理</h2>
          <p>共 {{ facTotal }} 项设施</p>
        </div>
        <div class="r" style="display:flex;align-items:center;gap:10px">
          <a-select :value="fSceneId" allow-clear placeholder="全部场景" style="width:180px"
            :options="allScenes.map(s=>({value:s.id,label:s.name}))"
            @change="setFScene">
            <template #option="{ label, value: sid }">
              <div style="display:flex;align-items:center;gap:8px">
                <i :style="{ width:'7px',height:'7px',borderRadius:'1px',background:typeColor(sceneById.get(sid)?.type),display:'inline-block' }" />{{ label }}
              </div>
            </template>
          </a-select>
          <a-button type="primary" @click="openAddFacility"><PlusOutlined />添加设施</a-button>
        </div>
      </div>

      <div class="pp-panel fac-page">
        <!-- 场景信息条 -->
        <div v-if="fScene" class="fac-scene-bar">
          <div class="fac-scene-info">
            <span class="mono muted" style="font-size:12px">{{ fScene.code }}</span>
            <b style="font-size:15px;margin-left:10px;color:var(--title)">{{ fScene.name }}</b>
            <a-tag :style="{ marginLeft:'10px', color:typeColor(fScene.type), borderColor:typeColor(fScene.type)+'55', background:typeColor(fScene.type)+'15', fontSize:'12px' }">{{ fScene.type }}</a-tag>
            <a-badge :status="statusMeta(fScene.status).b" :text="statusMeta(fScene.status).t" style="margin-left:10px" />
          </div>
        </div>

        <!-- 筛选栏 -->
        <div class="fac-filter">
          <a-input v-model:value="fFilter.kw" allow-clear placeholder="名称 / 编号" style="width:200px" size="small">
            <template #prefix><SearchOutlined class="muted" /></template>
          </a-input>
          <a-select v-model:value="fFilter.category" size="small" style="width:130px"
            :options="['全部',...facilityCats].map(v=>({value:v,label:v}))" placeholder="设施分类" />
          <a-select v-model:value="fFilter.status" size="small" style="width:110px"
            :options="['全部','正常','损坏','维修中','已报废'].map(v=>({value:v,label:v}))" placeholder="状态" />
          <a-button size="small" @click="Object.assign(fFilter,{category:'全部',status:'全部',kw:''})">重置</a-button>
          <span class="fac-total">共 {{ facTotal }} 项</span>
        </div>

        <!-- 表头 -->
        <div class="fac-thead">
          <span class="fac-col-id">编号</span>
          <span class="fac-col-name">设施名称</span>
          <span class="fac-col-cat">分类</span>
          <span class="fac-col-qty">数量</span>
          <span class="fac-col-spec">规格说明</span>
          <span class="fac-col-date">安装日期</span>
          <span class="fac-col-status">状态</span>
          <span class="fac-col-remark">备注</span>
          <span class="fac-col-ops">操作</span>
        </div>

        <!-- 数据行 -->
        <div class="fac-rows">
          <a-spin :spinning="facLoading">
            <div v-for="record in facilityList" :key="record.id" class="fac-row">
              <span class="fac-col-id mono muted" style="font-size:12px">{{ record.code }}</span>
              <span class="fac-col-name"><b>{{ record.name }}</b></span>
              <span class="fac-col-cat">{{ record.category }}</span>
              <span class="fac-col-qty muted">{{ record.qty }}</span>
              <span class="fac-col-spec muted" style="font-size:12.5px">{{ record.spec || '—' }}</span>
              <span class="fac-col-date mono muted" style="font-size:12px">{{ fmtDate(record.installed_at) }}</span>
              <span class="fac-col-status">
                <a-dropdown trigger="click">
                  <span :style="{ color:facStatusMeta(record.status).c, cursor:'pointer', fontSize:'13px' }">
                    {{ facStatusMeta(record.status).t }} <span style="font-size:10px;opacity:.7">▾</span>
                  </span>
                  <template #overlay>
                    <a-menu>
                      <a-menu-item v-for="(meta,key) in FACILITY_STATUS" :key="key" :disabled="key===record.status" @click="changeFacilityStatus(record, key as FacilityStatusKey)">
                        <span :style="{ color:meta.c }">{{ meta.t }}</span>
                      </a-menu-item>
                    </a-menu>
                  </template>
                </a-dropdown>
              </span>
              <span class="fac-col-remark muted" style="font-size:12.5px">{{ record.remark || '—' }}</span>
              <span class="fac-col-ops bz-ops">
                <a @click="openEditFacility(record)">编辑</a>
                <a class="d" @click="deleteFacility(record)">删除</a>
              </span>
            </div>
            <div v-if="!facilityList.length && !facLoading" class="fac-empty">暂无设施记录</div>
          </a-spin>
        </div>

        <!-- 分页 -->
        <div class="fac-footer">
          <span class="muted" style="font-size:12px">共 {{ facTotal }} 项</span>
          <a-pagination
            v-model:current="facPage"
            :total="facTotal"
            :page-size="facPageSize"
            :show-size-changer="false"
            size="small"
            :show-quick-jumper="facTotal > facPageSize * 3"
          />
        </div>
      </div>
    </template>

    <!-- ═══════════════ 预约排程 ═══════════════ -->
    <template v-else-if="tab === 'booking'">
      <div class="pp-head">
        <h2>预约排程</h2>
        <div class="r" style="gap:10px;display:flex;align-items:center">
          <!-- 视图切换 -->
          <div class="bk-view-switch">
            <button :class="{ on: bkView==='cal' }" @click="bkView='cal'"><CalendarOutlined />日历</button>
            <button :class="{ on: bkView==='list'}" @click="bkView='list'">列表</button>
          </div>
          <a-button type="primary" @click="openNewBooking()"><PlusOutlined />新建预约</a-button>
        </div>
      </div>

      <!-- 统计条 -->
      <div class="bk-kpis">
        <div v-for="item in [
          { l:'全部预约', v:bkSummary.total,     c:'#2ED3E6' },
          { l:'已确认',   v:bkSummary.confirmed, c:'#45E3A8' },
          { l:'待审核',   v:bkSummary.pending,   c:'#FFC15C' },
          { l:'已取消',   v:bkSummary.cancelled, c:'#8EA6BE' },
        ]" :key="item.l" class="bk-kpi" :style="{ '--c':item.c }">
          <small>{{ item.l }}</small><b :style="{ color:item.c }">{{ item.v }}</b>
        </div>
      </div>

      <!-- ── 日历视图 ── -->
      <template v-if="bkView==='cal'">
        <div class="bk-cal-wrap">
          <!-- 日历主体 -->
          <div class="pp-panel bk-cal-panel">
            <div class="bk-cal-head">
              <a-button type="text" size="small" @click="prevMonth"><LeftOutlined /></a-button>
              <span class="bk-cal-title">{{ calTitle }}</span>
              <a-button type="text" size="small" @click="nextMonth"><RightOutlined /></a-button>
              <div style="flex:1" />
              <a-select :value="calSceneId" allow-clear placeholder="全部场景" style="width:150px"
                :options="allScenes.map(s=>({value:s.id,label:s.name}))"
                @change="(v:any)=>calSceneId=v??undefined" />
            </div>
            <!-- 星期头 -->
            <div class="bk-cal-dow">
              <span v-for="d in ['一','二','三','四','五','六','日']" :key="d">{{ d }}</span>
            </div>
            <!-- 日期格 -->
            <a-spin :spinning="calLoading">
              <div class="bk-cal-grid">
                <div v-for="(cell,i) in calDays" :key="i"
                  class="bk-cell"
                  :class="{ empty: !cell.date, today: cell.date && isToday(cell.date), selected: !!cell.date && cell.date===selectedDate, weekend: (i%7)>=5 }"
                  @click="cell.date && (selectedDate = selectedDate===cell.date ? null : cell.date)">
                  <span class="bk-cell-day">{{ cell.day || '' }}</span>
                  <div class="bk-cell-events">
                    <div v-for="b in bookingsOnDay(cell.date??'').slice(0,3)" :key="b.id"
                      class="bk-event" :style="{ '--ec': bookingSceneColor(b) }"
                      :title="`${fmtTime(b.time_start)}–${fmtTime(b.time_end)} ${bookingSceneName(b)} · ${b.purpose || b.team}`">
                      <span class="bk-event-time">{{ fmtTime(b.time_start) }}</span>
                      <span class="bk-event-name">{{ b.purpose || b.team }}</span>
                    </div>
                    <div v-if="bookingsOnDay(cell.date??'').length>3" class="bk-event-more">
                      +{{ bookingsOnDay(cell.date??'').length-3 }} 条
                    </div>
                  </div>
                  <button v-if="cell.date" class="bk-cell-add" @click.stop="openNewBooking(cell.date)" title="新建预约">+</button>
                </div>
              </div>
            </a-spin>
          </div>

          <!-- 右侧：选中日期详情 -->
          <div class="pp-panel bk-day-panel">
            <div class="pp-panel-h">
              <h3>{{ selectedDate ? selectedDate + ' 预约详情' : '选择日期查看' }}</h3>
            </div>
            <template v-if="selectedDate && selectedDayBookings.length">
              <div class="bk-day-list">
                <div v-for="b in selectedDayBookings" :key="b.id" class="bk-day-item" :style="{ '--bc': bookingSceneColor(b) }">
                  <div class="bk-day-time mono">{{ fmtTime(b.time_start) }}–{{ fmtTime(b.time_end) }}</div>
                  <div class="bk-day-info">
                    <div class="bk-day-scene">{{ bookingSceneName(b) }}</div>
                    <div class="bk-day-purpose">{{ b.purpose || '-' }}</div>
                    <div class="bk-day-meta">
                      <span>{{ b.team }}</span>
                      <em :style="{ color:bookStatusMeta(b.status).c }">{{ bookStatusMeta(b.status).t }}</em>
                    </div>
                  </div>
                  <div class="bk-day-actions">
                    <a v-if="b.status==='pending'" @click="approveBooking(b)">确认</a>
                    <a v-if="b.status!=='cancelled'" class="d" @click="cancelBooking(b)">取消</a>
                  </div>
                </div>
              </div>
            </template>
            <template v-else-if="selectedDate">
              <div class="bz-empty">
                <div>当日暂无预约</div>
                <a-button size="small" style="margin-top:8px" @click="openNewBooking(selectedDate)"><PlusOutlined />新建预约</a-button>
              </div>
            </template>
            <template v-else>
              <div class="bz-empty">点击日历中的日期<br/>查看当天预约详情</div>
            </template>
          </div>
        </div>
      </template>

      <!-- ── 列表视图 ── -->
      <template v-else>
        <div class="pp-panel" style="padding:0;margin-bottom:0">
          <div class="rc-filter">
            <div class="rc-f"><span>场景</span>
              <a-select v-model:value="bkFilter.sceneId" allow-clear placeholder="全部场景"
                :options="allScenes.map(s=>({value:s.id,label:s.name}))" />
            </div>
            <div class="rc-f"><span>状态</span>
              <a-select v-model:value="bkFilter.status" :options="['全部','已确认','待审核','已取消'].map(v=>({value:v,label:v}))" />
            </div>
            <div class="rc-f"><span>日期</span>
              <a-date-picker v-model:value="bkFilter.date" value-format="YYYY-MM-DD" allow-clear style="width:100%" placeholder="选择日期" />
            </div>
            <div class="rc-btns" style="grid-column:span 3">
              <a-button @click="Object.assign(bkFilter,{sceneId:undefined,status:'全部',date:''})">重置</a-button>
            </div>
          </div>
        </div>
        <div class="pp-panel" style="padding:0;overflow:hidden">
          <a-table :data-source="bkList" :loading="bkLoading" row-key="id" size="middle"
            :pagination="{ current: bkPage, total: bkTotal, pageSize: bkPageSize, showSizeChanger: false, showTotal: (t:number)=>`共 ${t} 条` }"
            @change="(p: any) => { bkPage = p.current; loadBookingList() }"
            :locale="{ emptyText:'暂无预约记录' }"
            :columns="[{title:'场景',key:'scene',width:130,ellipsis:true},{title:'日期',dataIndex:'booking_date',width:105},{title:'时段',key:'time',width:130},{title:'使用单位',dataIndex:'team',width:110},{title:'用途',dataIndex:'purpose',ellipsis:true},{title:'状态',key:'status',width:90},{title:'创建人',dataIndex:'created_by_name',width:90},{title:'创建时间',key:'created_at',width:105},{title:'操作',key:'action',width:110,fixed:'right'}]">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key==='scene'">{{ bookingSceneName(record as BookingOut) }}</template>
              <template v-else-if="column.key==='time'"><span class="mono">{{ fmtTime(record.time_start) }} – {{ fmtTime(record.time_end) }}</span></template>
              <template v-else-if="column.key==='status'"><span :style="{ color:bookStatusMeta(record.status).c }">{{ bookStatusMeta(record.status).t }}</span></template>
              <template v-else-if="column.key==='created_at'"><span class="mono">{{ fmtDate(record.created_at) }}</span></template>
              <template v-else-if="column.key==='action'">
                <span class="bz-ops">
                  <a v-if="record.status==='pending'" @click="approveBooking(record as BookingOut)">确认</a>
                  <a v-if="record.status!=='cancelled'" class="d" @click="cancelBooking(record as BookingOut)">取消</a>
                </span>
              </template>
            </template>
          </a-table>
        </div>
      </template>
    </template>

    <!-- ══ 弹窗：场景编辑 ══ -->
    <a-modal v-model:open="sceneFormOpen" :title="editingScene?'编辑场景':'新建场景'" :width="700" ok-text="保存" :confirm-loading="sceneSubmitting" @ok="submitScene">
      <a-form layout="vertical" style="margin-top:12px">
        <a-row :gutter="16">
          <a-col :span="12"><a-form-item label="场景名称" required><a-input v-model:value="sceneForm.name" /></a-form-item></a-col>
          <a-col :span="12"><a-form-item label="场景类型" required><a-select v-model:value="sceneForm.type" :options="sceneTypes.map(v=>({value:v,label:v}))" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="面积（m²）"><a-input-number v-model:value="sceneForm.area" style="width:100%" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="同时容纳（台）"><a-input-number v-model:value="sceneForm.capacity" style="width:100%" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="难度"><a-rate v-model:value="sceneForm.difficulty" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="开放时间"><a-input v-model:value="sceneForm.open_hours" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="负责人"><a-input v-model:value="sceneForm.owner" placeholder="负责人姓名" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="场地位置"><a-input v-model:value="sceneForm.location" placeholder="如：A 栋 1 层" /></a-form-item></a-col>
        </a-row>
        <a-form-item label="场景描述"><a-textarea v-model:value="sceneForm.description" :rows="3" /></a-form-item>
      </a-form>
    </a-modal>

    <!-- 弹窗：变更状态 -->
    <a-modal v-model:open="lcConfirmOpen" title="变更场景状态" ok-text="确认变更" :confirm-loading="lcSubmitting" @ok="pushStatus">
      <div v-if="cur" style="margin:12px 0 8px">
        将「{{ cur.name }}」的状态从
        <span :style="{ color:statusMeta(cur.status).c }">{{ statusMeta(cur.status).t }}</span>
        变更为
        <span v-if="lcTargetStatus" :style="{ color:statusMeta(lcTargetStatus).c }">{{ statusMeta(lcTargetStatus).t }}</span>
      </div>
      <a-form-item label="备注说明" style="margin-top:12px">
        <a-textarea v-model:value="lcRemark" :rows="3" placeholder="说明变更原因（选填）" />
      </a-form-item>
    </a-modal>

    <!-- 弹窗：监控视频 -->
    <a-modal v-model:open="cameraOpen" :title="`${cur?.name ?? ''} — 监控视频`" width="760px" :footer="null">
      <div class="cam-wrap">
        <div class="cam-tip"><VideoCameraOutlined /> 当前场景暂未接入实时监控流，以下为监控通道示意</div>
        <div class="cam-grid">
          <div v-for="i in 4" :key="i" class="cam-cell">
            <div class="cam-placeholder">
              <VideoCameraOutlined style="font-size:28px;opacity:.35" />
              <span>通道 {{ i }} · {{ cur?.name }}</span>
              <small class="mono muted">无信号 / 未接入</small>
            </div>
            <div class="cam-label">CAM-{{ String(i).padStart(2,'0') }} &nbsp;·&nbsp; {{ ['正门入口','内部全景','充电区','出口通道'][i-1] }}</div>
          </div>
        </div>
        <div class="cam-footer">
          <a-tag color="orange">接入真实监控后此处将显示实时视频流</a-tag>
        </div>
      </div>
    </a-modal>

    <!-- 弹窗：设施编辑 -->
    <a-modal v-model:open="facilityFormOpen" :title="editingFacility?'编辑设施':'添加设施'" ok-text="保存" :confirm-loading="facSubmitting" @ok="submitFacility">
      <a-form layout="vertical" style="margin-top:12px">
        <a-row :gutter="16">
          <a-col :span="14"><a-form-item label="设施名称" required><a-input v-model:value="facilityForm.name" /></a-form-item></a-col>
          <a-col :span="10"><a-form-item label="分类"><a-select v-model:value="facilityForm.category" :options="facilityCats.map(v=>({value:v,label:v}))" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="数量"><a-input-number v-model:value="facilityForm.qty" :min="1" style="width:100%" /></a-form-item></a-col>
          <a-col :span="8"><a-form-item label="安装日期"><a-date-picker v-model:value="facilityForm.installed_at" value-format="YYYY-MM-DD" style="width:100%" /></a-form-item></a-col>
        </a-row>
        <a-form-item label="规格说明"><a-input v-model:value="facilityForm.spec" /></a-form-item>
        <a-form-item label="备注"><a-textarea v-model:value="facilityForm.remark" :rows="2" /></a-form-item>
      </a-form>
    </a-modal>

    <!-- 弹窗：新建预约（含服务端冲突检测） -->
    <a-modal v-model:open="bookingFormOpen" title="新建预约" ok-text="提交预约" :confirm-loading="bookingSubmitting" @ok="submitBooking">
      <a-alert v-if="bookingConflict" type="error" show-icon style="margin-bottom:12px"
        message="时段冲突" :description="bookingConflictMsg" />
      <a-form layout="vertical" style="margin-top:12px">
        <a-form-item label="选择场景" required>
          <a-select v-model:value="bookingForm.sceneId" placeholder="仅显示已启用/试运行场景"
            :options="allScenes.filter(s=>['active','trial'].includes(s.status)).map(s=>({value:s.id,label:s.name}))" />
        </a-form-item>
        <a-row :gutter="16">
          <a-col :span="12"><a-form-item label="日期" required><a-date-picker v-model:value="bookingForm.date" value-format="YYYY-MM-DD" style="width:100%" placeholder="选择日期" /></a-form-item></a-col>
          <a-col :span="6"><a-form-item label="开始时间"><a-time-picker v-model:value="bookingForm.timeStart" value-format="HH:mm" format="HH:mm" :minute-step="15" style="width:100%" placeholder="开始" /></a-form-item></a-col>
          <a-col :span="6"><a-form-item label="结束时间"><a-time-picker v-model:value="bookingForm.timeEnd" value-format="HH:mm" format="HH:mm" :minute-step="15" style="width:100%" placeholder="结束" /></a-form-item></a-col>
          <a-col :span="12"><a-form-item label="使用单位" required><a-input v-model:value="bookingForm.team" /></a-form-item></a-col>
          <a-col :span="12"><a-form-item label="用途"><a-input v-model:value="bookingForm.purpose" /></a-form-item></a-col>
        </a-row>
      </a-form>
    </a-modal>

    <!-- 弹窗：平面图查看与布局编辑 -->
    <a-modal v-model:open="planOpen" :title="`${cur?.name ?? ''} · 场景平面图`" :width="1100" :footer="null">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0 12px">
        <span class="muted" style="font-size:12px">坐标系 160 × 100（支持 SVG 区域、楼梯、斜坡、设备与点位）</span>
        <div style="display:flex;gap:8px">
          <a-button v-if="!planEditing" size="small" @click="startPlanEdit"><EditOutlined /> 编辑布局 (JSON)</a-button>
          <template v-else>
            <a-button size="small" @click="planEditing = false">取消编辑</a-button>
            <a-button type="primary" size="small" :loading="planSaving" @click="savePlanEdit">保存布局</a-button>
          </template>
        </div>
      </div>
      <div v-if="planEditing" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:stretch">
        <div>
          <a-textarea v-model:value="planJsonText" :rows="18" class="mono" style="font-size:12px" placeholder='[{"k":"zone","x":8,"y":8,"w":144,"h":84,"t":"主训练区"}]' />
          <div v-if="planJsonErr" style="color: var(--crit);font-size:12px;margin-top:6px">{{ planJsonErr }}</div>
        </div>
        <div style="aspect-ratio:16/10;align-self:center;width:100%"><ScenePlan :items="planPreviewItems" /></div>
      </div>
      <div v-else style="aspect-ratio:16/10"><ScenePlan :items="curPlan" /></div>
    </a-modal>

    <!-- 弹窗：关联设备到场景 -->
    <a-modal v-model:open="assignOpen" :title="`关联设备到「${cur?.name ?? ''}」`" :width="680" ok-text="确认关联" :confirm-loading="assignSubmitting" @ok="submitAssignDevices">
      <div style="margin:8px 0 12px;display:flex;justify-content:space-between;align-items:center">
        <span class="muted" style="font-size:12px">选择尚未分配场景的设备（共 {{ unassignedDevices.length }} 台可分配）</span>
        <a-button size="small" @click="loadUnassignedDevices">刷新</a-button>
      </div>
      <a-table
        :data-source="unassignedDevices"
        :loading="unassignedLoading"
        row-key="id"
        size="small"
        :pagination="{ pageSize: 8, size: 'small' }"
        :row-selection="{ selectedRowKeys: assignSelectedIds, onChange: (keys: any[]) => (assignSelectedIds = keys.map(Number)) }"
        :columns="[
          { title: '编号', dataIndex: 'code', width: 90 },
          { title: '设备名称', dataIndex: 'name', ellipsis: true },
          { title: 'SN', dataIndex: 'sn', width: 120 },
          { title: '类型', dataIndex: 'category_name', width: 90 },
          { title: '状态', dataIndex: 'status', width: 80 },
        ]"
      />
    </a-modal>
  </ModuleShell>
</template>

<style scoped>
/* ── KPI ── */
/* ── 总览一屏布局 ── */
.ov-page { display: flex; flex-direction: column; gap: 12px; height: var(--workspace-h); }
.ov-top { flex: none; display: flex; flex-direction: column; gap: 10px; }
.ov-title-row { display: flex; align-items: flex-start; justify-content: space-between; }
.ov-kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; }
.ov-kpi { position: relative; padding: 10px 14px 8px; background: var(--surface); border: 1px solid var(--line);  border-radius: 4px; overflow: hidden; }
.ov-kpi small { display: block; font-size: 11px; color: var(--muted); margin-bottom: 4px; }
.ov-kpi b { font-size: 22px; font-weight: 600; color: var(--title); line-height: 1.2; }
.ov-kpi em { font-style: normal; font-size: 11px; color: var(--muted); margin-left: 3px; }
.kpi-line { position: absolute; bottom: 0; left: 0; right: 0; height: 2px; background: linear-gradient(90deg, var(--k), transparent); opacity: .35; }

.ov-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; }
.ov-col { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }

/* 类型分布 */
.ov-typelist { padding: 4px 16px 10px; display: flex; flex-direction: column; gap: 10px; }
.ov-typerow { display: grid; grid-template-columns: 90px 1fr 110px; align-items: center; gap: 10px; }
.ov-typerow-label { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text); }
.ov-typerow-label i { width: 6px; height: 6px; border-radius: 1px; flex: none; }
.ov-typerow-bar { height: 5px; background: rgba(46,211,230,.08); border-radius: 3px; overflow: hidden; }
.ov-typerow-bar .fill { height: 100%; background: var(--c); border-radius: 3px; transition: width .6s; }
.ov-typerow-val { font-size: 11.5px; color: var(--muted); text-align: right; }

/* 生命周期分布 */
.ov-stages { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 8px 16px 14px; }
.ov-stage { display: flex; flex-direction: column; gap: 3px; padding: 9px 12px; font: inherit; text-align: left; color: var(--text); cursor: pointer; background: rgba(46,211,230,.04); border: 1px solid rgba(46,211,230,.12);  border-radius: 4px; transition: all .2s; }
.ov-stage:hover { background: rgba(46,211,230,.08); }
.ov-stage small { font-size: 11px; color: var(--muted); }
.ov-stage b { font-size: 18px; color: var(--c); font-family: var(--mono, monospace); line-height: 1.2; }
.ov-stage b em { font-style: normal; font-size: 11px; color: var(--muted); margin-left: 2px; }

/* 设施异常 */
.ov-alerts { padding: 0 16px 12px; display: flex; flex-direction: column; gap: 8px; overflow-y: auto; flex: 1; }
.ov-alert { display: flex; align-items: flex-start; gap: 10px; padding: 9px 12px; border-radius: 4px; font-size: 13px; }
.ov-alert.bad  { background: rgba(255,122,122,.07); border: 1px solid rgba(255,122,122,.3); color: var(--crit); }
.ov-alert.warn { background: rgba(255,193,92,.07);  border: 1px solid rgba(255,193,92,.3);  color: #FFA940; }
.ov-alert > div { flex: 1; } .ov-alert b { display: block; margin-bottom: 2px; font-size: 13px; } .ov-alert span { font-size: 12px; opacity: .85; }
.ov-empty { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 20px; color: var(--muted); font-size: 13px; }

/* 近期预约 */
.ov-bks { padding: 0 14px 12px; display: flex; flex-direction: column; gap: 7px; overflow-y: auto; flex: 1; }
.ov-bk { display: flex; gap: 10px; align-items: center; padding: 8px 10px; background: rgba(46,211,230,.04); border: 1px solid rgba(46,211,230,.12); border-radius: 4px; }
.ov-bk-date { flex: none; width: 40px; display: flex; flex-direction: column; align-items: center; padding: 3px 0; background: rgba(46,211,230,.1); border-radius: 4px; }
.ov-bk-date b { font-size: 16px; line-height: 1.1; color: var(--title); }
.ov-bk-date small { font-size: 10px; color: var(--muted); }
.ov-bk-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ov-bk-main small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; }
.ov-bk-t { display: flex; align-items: center; gap: 8px; }
.ov-bk-t b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 500; }
.ov-bk-t em { flex: none; font-style: normal; font-size: 11px; color: var(--c); }

/* 已废弃旧布局（保留空规则防止引用报错） */
.ov-body {} .ov-left {} .ov-right {}
.ov-cards {} .ov-card {} .ov-card-plan {} .ov-card-body {} .ov-card-row {} .ov-stage-names {}

/* ── 通用列表行（对齐业务模块风格） ── */
.lg-rows { display: flex; flex-direction: column; }
.lg-row { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px dashed rgba(46,211,230,.1); font-size: 13px; }
.lg-row:last-child { border-bottom: none; }
.lg-col-date { flex: none; width: 44px; font-size: 12px; }
.lg-col-time { flex: none; width: 100px; }
.lg-col-scene { flex: none; width: 80px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lg-col-purpose { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lg-col-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ── 场景列表一屏布局 ── */
.sc-page { display: grid; grid-template-columns: 270px 1fr; gap: 14px; height: var(--workspace-h); }
.sc-list { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.sc-list-hd { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px 8px; flex: none; }
.sc-list-title { font-weight: 600; font-size: 14px; display: flex; align-items: center; gap: 6px; }
.sc-list-title em { font-style: normal; font-size: 12px; color: var(--muted); font-weight: 400; }
.sc-search { padding: 0 10px 6px; flex: none; }
.sc-filter-group { padding: 4px 10px 2px; flex: none; }
.sc-filter-label { font-size: 11px; color: var(--muted); margin-bottom: 4px; display: block; }
.sc-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 2px; }
.sc-tags button { padding: 2px 8px; font: inherit; font-size: 11.5px; color: var(--muted); cursor: pointer; background: rgba(46,211,230,.04); border: 1px solid var(--line); border-radius: 3px; transition: all .15s; }
.sc-tags button.on { color: var(--title); border-color: var(--accent); background: var(--accent-soft); }
.sc-items { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 8px 8px; }
.sc-item { width: 100%; display: flex; gap: 10px; align-items: center; padding: 8px 10px; margin-top: 4px; font: inherit; color: var(--text); text-align: left; cursor: pointer; background: transparent; border: 1px solid transparent; border-radius: 6px; transition: all .18s; }
.sc-item:hover { background: rgba(46,211,230,.05); }
.sc-item.on { background: linear-gradient(90deg, color-mix(in srgb, var(--c) 15%, transparent), rgba(27,51,82,.4)); border-color: color-mix(in srgb, var(--c) 50%, transparent); }
.sc-mini { width: 64px; height: 40px; flex: none; border: 1px solid rgba(46,211,230,.18); border-radius: 3px; overflow: hidden; }
.sc-item-b { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.sc-item-t { display: flex; align-items: center; gap: 6px; }
.sc-item-t b { font-size: 13px; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sc-item-t :deep(.ant-badge-status-text) { font-size: 11px; color: var(--muted); }
.sc-item small { font-size: 11px; color: var(--muted); display: flex; align-items: center; gap: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-item small i { width: 6px; height: 6px; border-radius: 1px; flex: none; }
.sc-empty { padding: 20px; text-align: center; color: var(--muted); font-size: 13px; }
.sc-detail { display: flex; flex-direction: column; gap: 10px; min-height: 0; overflow: hidden; }
/* 头部固定高度，不参与 flex 伸缩 */
.sc-hd { flex: none; padding: 14px 20px; background: linear-gradient(120deg, color-mix(in srgb, var(--c) 14%, rgba(22,42,69,.9)), rgba(19,38,63,.85) 55%) !important; }
.sc-hd-top { display: flex; gap: 16px; align-items: flex-start; }
.sc-hd-info { flex: 1; min-width: 0; }
.sc-hd-info h3 { margin: 2px 0 5px; font-size: 18px; color: var(--title); letter-spacing: .3px; }
.sc-hd-tags { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.sc-hd-meta { display: grid; grid-template-columns: repeat(3,1fr); gap: 6px; min-width: 260px; }
.sc-hd-meta > div { padding: 6px 10px; background: var(--surface-2); border-radius: 4px; }
.sc-hd-meta small { display: block; font-size: 11px; color: rgba(255,255,255,.5); margin-bottom: 2px; }
.sc-hd-meta b { font-size: 13px; color: var(--title); font-weight: 500; }
.sc-hd-actions { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
/* body 占满剩余空间 */
.sc-body { padding: 0; overflow: hidden; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sc-body > .sc-tabs { flex: none; }
.sc-body > * + *:not(.sc-tabs) { flex: 1; min-height: 0; overflow-y: auto; }
.sc-tabs { display: flex; border-bottom: 1px solid rgba(46,211,230,.15); padding: 0 16px; }
.sc-tabs button { padding: 11px 14px; font: inherit; font-size: 13px; color: var(--muted); background: none; border: none; border-bottom: 2px solid transparent; cursor: pointer; transition: all .18s; margin-bottom: -1px; }
.sc-tabs button.on { color: var(--accent); border-bottom-color: var(--accent); }
.sc-tabs button:hover:not(.on) { color: var(--title); }
.sc-tab-pane { padding: 16px; }
.sc-base-pane { display: grid; grid-template-columns: 1.2fr 1fr; gap: 16px; padding: 14px 16px; height: 100%; box-sizing: border-box; }
.sc-base-left, .sc-base-right { display: flex; flex-direction: column; gap: 12px; min-height: 0; overflow: hidden; }
.sc-sub-h { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--title); padding-bottom: 6px; border-bottom: 1px solid rgba(46,211,230,.12); }
.sc-plan-b { flex: 1; min-height: 0; border: 1px solid rgba(46,211,230,.18); border-radius: 4px; overflow: hidden; }
.sc-base-right { overflow-y: auto; }
.sc-legend { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.sc-legend span { display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--muted); font-weight: 400; }
.sc-legend i { display: inline-block; width: 7px; height: 7px; border-radius: 2px; }
.sc-lc-pane { padding: 16px 20px; flex: 1; min-height: 0; overflow-y: auto; }
.lc-track { display: flex; align-items: flex-start; }
.lc-node { display: flex; flex-direction: column; align-items: center; position: relative; flex: 1; }
.lc-dot { width: 28px; height: 28px; border-radius: 50%; background: rgba(46,211,230,.08); border: 2px solid rgba(46,211,230,.2); display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--muted); z-index: 1; transition: all .3s; }
.lc-node.done   .lc-dot { background: rgba(69,227,168,.15); border-color: #45E3A8; color: var(--ok); }
.lc-node.active .lc-dot { background: rgba(46,211,230,.2); border-color: var(--accent); color: var(--title); box-shadow: 0 0 12px rgba(46,211,230,.4); }
.lc-conn { position: absolute; top: 13px; left: 50%; right: -50%; height: 2px; background: rgba(46,211,230,.12); z-index: 0; }
.lc-node.done .lc-conn { background: rgba(69,227,168,.45); }
.lc-label { margin-top: 8px; font-size: 12px; color: var(--muted); text-align: center; white-space: nowrap; }
.lc-node.done .lc-label, .lc-node.active .lc-label { color: var(--title); }
.lc-rec { display: flex; flex-direction: column; gap: 4px; }
.lc-rec-head { display: flex; align-items: center; gap: 10px; }
.lc-rec-status { font-size: 13px; font-weight: 600; }
.lc-rec-remark { margin: 0; font-size: 13px; color: var(--muted); }

/* ── 设施管理 ── */
.fac-page { padding: 0; display: flex; flex-direction: column; overflow: hidden; }
.fac-scene-bar { display: flex; align-items: center; padding: 11px 20px 10px; border-bottom: 1px solid var(--line); flex: none; }
.fac-scene-info { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }

/* 筛选栏 */
.fac-filter { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--line); flex: none; flex-wrap: wrap; }
.fac-total { margin-left: auto; font-size: 12px; color: var(--muted); }

/* 表格 */
.fac-thead { display: grid; grid-template-columns: var(--fac-cols); padding: 0 20px; gap: 0; background: rgba(46,211,230,.04); border-bottom: 1px solid var(--line); flex: none; }
.fac-thead span { padding: 9px 8px; font-size: 12px; color: var(--muted); font-weight: 500; }
.fac-rows { flex: 1; min-height: 0; overflow-y: auto; }
.fac-footer { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 10px 20px; border-top: 1px solid var(--line); }
.fac-row { display: grid; grid-template-columns: var(--fac-cols); padding: 0 20px; gap: 0; border-bottom: 1px solid rgba(46,211,230,.07); transition: background .12s; align-items: center; }
.fac-row:hover { background: rgba(46,211,230,.04); }
.fac-row:last-child { border-bottom: none; }
.fac-row span { padding: 12px 8px; font-size: 13px; }
.fac-empty { padding: 40px; text-align: center; color: var(--muted); font-size: 13px; }

/* 列宽定义 */
.fac-page { --fac-cols: 100px 1fr 90px 55px 200px 100px 80px 1fr 100px; }
.fac-col-id    { grid-column: 1; }
.fac-col-name  { grid-column: 2; }
.fac-col-cat   { grid-column: 3; }
.fac-col-qty   { grid-column: 4; }
.fac-col-spec  { grid-column: 5; }
.fac-col-date  { grid-column: 6; }
.fac-col-status{ grid-column: 7; }
.fac-col-remark{ grid-column: 8; }
.fac-col-ops   { grid-column: 9; }

/* 对齐业务模块 rc-filter 样式 */
.rc-filter { display: grid; grid-template-columns: repeat(6, minmax(0,1fr)); gap: 10px 16px; padding: 14px 16px; border-bottom: 1px solid rgba(46,211,230,.1); font-size: 13px; color: var(--muted); }
.rc-f { display: flex; align-items: center; gap: 8px; min-width: 0; }
.rc-f > span { flex: none; }
.rc-f > :deep(.ant-select), .rc-f > :deep(.ant-input-affix-wrapper), .rc-f > :deep(.ant-input) { flex: 1; min-width: 0; }
.rc-btns { display: flex; justify-content: flex-end; gap: 8px; }
.bz-ops a { margin-right: 12px; font-size: 12.5px; cursor: pointer; color: var(--accent); }
.bz-ops a.d { color: var(--crit); }
.bz-empty { padding: 40px 16px; text-align: center; color: var(--muted); font-size: 13px; }

/* ── 预约排程 ── */
.bk-view-switch { display: flex; border: 1px solid rgba(46,211,230,.3); border-radius: 4px; overflow: hidden; }
.bk-view-switch button { padding: 4px 12px; font: inherit; font-size: 13px; color: var(--muted); background: none; border: none; cursor: pointer; display: flex; align-items: center; gap: 5px; transition: all .15s; }
.bk-view-switch button.on { background: rgba(46,211,230,.15); color: var(--accent); }
.bk-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 16px; }
.bk-kpi { padding: 14px 20px 12px; background: var(--surface); border: 1px solid var(--line);  border-radius: 4px; }
.bk-kpi small { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
.bk-kpi b { font-size: 26px; font-weight: 600; }

/* 日历 */
.bk-cal-wrap { display: grid; grid-template-columns: 1fr 280px; gap: 16px; align-items: start; }
.bk-cal-panel { padding: 0; overflow: hidden; }
.bk-cal-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid rgba(46,211,230,.1); }
.bk-cal-title { font-size: 15px; font-weight: 600; color: var(--title); min-width: 120px; text-align: center; }
.bk-cal-dow { display: grid; grid-template-columns: repeat(7, 1fr); padding: 8px 12px 4px; }
.bk-cal-dow span { text-align: center; font-size: 12px; color: var(--muted); padding: 4px 0; }
.bk-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 1px; padding: 0 12px 12px; }
.bk-cell { position: relative; min-height: 90px; padding: 6px; border: 1px solid rgba(46,211,230,.08); border-radius: 4px; cursor: pointer; transition: all .15s; display: flex; flex-direction: column; gap: 2px; }
.bk-cell:hover:not(.empty) { border-color: rgba(46,211,230,.3); background: rgba(46,211,230,.04); }
.bk-cell.empty { background: transparent; border-color: transparent; cursor: default; }
.bk-cell.today { border-color: var(--accent); background: rgba(46,211,230,.06); }
.bk-cell.selected { border-color: var(--accent); background: rgba(46,211,230,.1); }
.bk-cell.weekend .bk-cell-day { color: rgba(46,211,230,.6); }
.bk-cell-day { font-size: 12px; font-weight: 500; color: var(--title); line-height: 1; }
.bk-cell.today .bk-cell-day { color: var(--accent); font-weight: 700; }
.bk-cell-events { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.bk-event { display: flex; align-items: center; gap: 4px; padding: 2px 5px; background: color-mix(in srgb, var(--ec) 15%, rgba(22,40,64,.8)); border-left: 2px solid var(--ec); border-radius: 2px; font-size: 11px; overflow: hidden; cursor: pointer; }
.bk-event:hover { background: color-mix(in srgb, var(--ec) 25%, rgba(22,40,64,.8)); }
.bk-event-time { color: var(--ec); flex: none; font-family: var(--mono, monospace); }
.bk-event-name { color: var(--title); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
.bk-event-more { font-size: 11px; color: var(--muted); padding: 1px 4px; }
.bk-cell-add { position: absolute; right: 4px; top: 4px; width: 18px; height: 18px; border-radius: 3px; background: rgba(46,211,230,.15); border: none; color: var(--accent); font-size: 14px; line-height: 1; cursor: pointer; display: none; align-items: center; justify-content: center; }
.bk-cell:hover .bk-cell-add { display: flex; }

/* 日期详情侧栏 */
.bk-day-panel { display: flex; flex-direction: column; }
.bk-day-list { display: flex; flex-direction: column; gap: 10px; padding: 12px 16px; }
.bk-day-item { display: flex; gap: 12px; padding: 12px; background: rgba(46,211,230,.04); border: 1px solid rgba(46,211,230,.12); border-left: 3px solid var(--bc); border-radius: 4px; }
.bk-day-time { flex: none; font-size: 12px; color: var(--bc); width: 88px; }
.bk-day-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.bk-day-scene { font-size: 11px; color: var(--muted); }
.bk-day-purpose { font-size: 13px; color: var(--title); font-weight: 500; }
.bk-day-meta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
.bk-day-meta em { font-style: normal; }
.bk-day-actions { flex: none; display: flex; flex-direction: column; gap: 4px; align-items: flex-end; }
.bk-day-actions a { font-size: 12px; cursor: pointer; color: var(--accent); }
.bk-day-actions a.d { color: var(--crit); }

/* 监控视频弹窗 */
.cam-wrap { display: flex; flex-direction: column; gap: 12px; padding: 4px 0; }
.cam-tip { font-size: 12px; color: var(--muted, #8899aa); display: flex; align-items: center; gap: 6px; }
.cam-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.cam-cell { display: flex; flex-direction: column; gap: 4px; }
.cam-placeholder { height: 150px; background: rgba(0,0,0,.35); border: 1px solid rgba(46,211,230,.15); border-radius: 6px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--muted, #8899aa); font-size: 12px; }
.cam-label { font-size: 11px; color: var(--muted, #8899aa); padding: 0 2px; font-family: var(--mono, monospace); }
.cam-footer { display: flex; justify-content: center; padding-top: 4px; }
.ov-title { font-size: 22px; font-weight: 600; margin: 0; }
@media (max-width: 1160px) {
  .ov-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .ov-page { min-height: 740px; }
  .sc-page { grid-template-columns: 220px minmax(0, 1fr); }
}
</style>
