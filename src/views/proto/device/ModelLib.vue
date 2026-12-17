<script setup lang="ts">
import { useSession } from '@/stores/session'
/** 型号管理：对接 /device-models，支持编码、规格参数、标签及平台覆盖配置 (override) */
import { computed, reactive, ref } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { PlusOutlined, AppstoreOutlined, SearchOutlined, MoreOutlined } from '@ant-design/icons-vue'
import TypeManager from './TypeManager.vue'
import ImagePick from '@/components/proto/ImagePick.vue'
import ModelDetail from './ModelDetail.vue'
import { useFitRows } from '@/components/proto/fitRows'
import { deviceModelsApi, type ModelOverride } from '@/api/devices'
import { TYPES, TYPE_META, type DeviceModel, type DeviceType } from '@/models/device'
import { modelDescriptorOf } from '@/plugins/runtime'
import { countOf, createModelItem, fleet, handleErr, removeModel, updateModelItem } from './store'

const session = useSession()
const TYPE_OPTS = computed(() => TYPES.map((t) => ({ value: t, label: TYPE_META[t].label })))
const typesOpen = ref(false)
const type = ref<DeviceType>()
const host = ref<HTMLElement>()
const { size: pageSize } = useFitRows(host, 64)
const kw = ref('')
const rows = computed(() => {
  const k = kw.value.trim().toLowerCase()
  return fleet.models.filter(
    (m) =>
      (!type.value || m.type === type.value) &&
      (!k || [m.name, m.vendor, m.code ?? ''].some((x) => x.toLowerCase().includes(k))),
  )
})
const onlineOf = (id: string) => fleet.devices.filter((d) => d.modelId === id && d.status === 'online').length

/* 详情 */
const view = ref<DeviceModel | null>(null)
const viewOpen = ref(false)
const show = (m: DeviceModel) => { view.value = m; viewOpen.value = true }
const editFromView = (m: DeviceModel) => { viewOpen.value = false; edit(m) }
const columns = [
  { title: '型号 / 编码', key: 'name', width: '24%' },
  { title: '类型', key: 'type', width: '16%' },
  { title: '摄像头 / 来源', key: 'cams', width: '26%' },
  { title: '设备数量', key: 'n', width: '16%' },
  { title: '操作', key: 'op', align: 'right' as const },
]

/* 编辑 */
const open = ref(false)
const submitting = ref(false)
const editNumId = ref<number | null>(null)
const editVersion = ref<number | undefined>(undefined)
const rawControls = ref<{ value: string; label: string }[]>([])
const rawTelemetry = ref<{ value: string; label: string }[]>([])

const blank = () => ({
  id: '',
  code: '',
  type: TYPES[0] || 'quadruped',
  name: '',
  vendor: '',
  cameras: ['前视'] as string[],
  tags: [] as string[],
  spec: { speed: '', endurance: '', payload: '', weight: '' },
  voltMin: undefined as number | undefined,
  voltMax: undefined as number | undefined,
  size: undefined as string | undefined,
  image: undefined as string | undefined,
  hiddenControls: [] as string[],
  hiddenTelemetry: [] as string[],
})
const f = reactive(blank())
const formRef = ref()

async function edit(m?: DeviceModel) {
  editNumId.value = m?.numId ?? null
  editVersion.value = m?.version
  rawControls.value = []
  rawTelemetry.value = []
  Object.assign(
    f,
    m
      ? {
          id: m.id,
          code: m.code ?? '',
          type: m.type,
          name: m.name,
          vendor: m.vendor === '—' ? '' : m.vendor,
          cameras: m.cameras.length ? [...m.cameras] : ['前视'],
          tags: [...(m.tags ?? [])],
          spec: {
            speed: m.spec.speed === '—' ? '' : m.spec.speed,
            endurance: m.spec.endurance === '—' ? '' : m.spec.endurance,
            payload: m.spec.payload === '—' ? '' : m.spec.payload,
            weight: m.spec.weight === '—' ? '' : m.spec.weight,
          },
          voltMin: m.voltMin,
          voltMax: m.voltMax,
          size: m.size,
          image: m.image,
          hiddenControls: [...(m.override?.hidden_controls ?? [])],
          hiddenTelemetry: [...(m.override?.hidden_telemetry ?? [])],
        }
      : blank(),
  )
  open.value = true
  formRef.value?.clearValidate()

  if (m?.numId) {
    try {
      const [fresh, rawDesc] = await Promise.all([
        deviceModelsApi.get(m.numId),
        deviceModelsApi.descriptor(m.numId, true).catch(() => null),
      ])
      editVersion.value = fresh.version
      f.hiddenControls = [...(fresh.override?.hidden_controls ?? [])]
      f.hiddenTelemetry = [...(fresh.override?.hidden_telemetry ?? [])]
      const d = rawDesc ?? modelDescriptorOf(m.id)
      const ctrls = Array.isArray((d as any).controls) ? (d as any).controls : []
      const tele = Array.isArray((d as any).telemetry) ? (d as any).telemetry : []
      rawControls.value = ctrls.map((c: any) => ({ value: String(c.key), label: `${c.label || c.key} (${c.key})` }))
      rawTelemetry.value = tele.map((t: any) => ({ value: String(t.key), label: `${t.label || t.key} (${t.key})` }))
    } catch { /* ignore */ }
  }
}

const rules = {
  code: [
    { required: true, message: '请输入型号编码' },
    { pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$/, message: '2-48 位字母/数字/._-，字母或数字开头' },
  ],
  name: [{ required: true, message: '请输入型号名称' }],
  vendor: [{ required: true, message: '请输入厂商' }],
  voltMax: [{ validator: async (_: unknown, v?: number) => { if (v != null && f.voltMin != null && v < f.voltMin) throw new Error('最大电压不能小于最小电压') } }],
}

async function submit() {
  await formRef.value.validate()
  const specsPayload: Record<string, unknown> = {
    speed: f.spec.speed || undefined,
    endurance: f.spec.endurance || undefined,
    payload: f.spec.payload || undefined,
    weight: f.spec.weight || undefined,
    voltMin: f.voltMin ?? undefined,
    voltMax: f.voltMax ?? undefined,
    size: f.size || undefined,
    cameras: f.cameras,
  }
  const imageVal = f.image && f.image.length <= 255 && !f.image.startsWith('data:') ? f.image : undefined

  submitting.value = true
  try {
    if (editNumId.value) {
      const prev = fleet.models.find((x) => x.numId === editNumId.value)?.override ?? {}
      const overridePayload: ModelOverride = {
        ...prev,
        hidden_controls: f.hiddenControls,
        hidden_telemetry: f.hiddenTelemetry,
      }
      await updateModelItem(editNumId.value, {
        name: f.name.trim(),
        category: f.type,
        vendor: f.vendor.trim() || null,
        tags: f.tags,
        specs: specsPayload,
        image_url: imageVal ?? null,
        override: overridePayload,
        version: editVersion.value,
      })
      message.success('型号已保存')
    } else {
      await createModelItem({
        code: f.code.trim(),
        name: f.name.trim(),
        category: f.type,
        vendor: f.vendor.trim() || null,
        tags: f.tags,
        specs: specsPayload,
        image_url: imageVal ?? null,
      })
      message.success('型号已添加')
    }
    open.value = false
  } catch (e) {
    handleErr(e, '保存型号失败')
  } finally {
    submitting.value = false
  }
}

const del = (m: DeviceModel) =>
  Modal.confirm({
    title: `删除型号「${m.name}」？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await removeModel(m.id)
        message.success('已删除')
      } catch (e) {
        handleErr(e, '删除失败')
      }
    },
  })
</script>

<template>
  <div class="pp-head">
    <div><h2>型号管理</h2><p>维护设备型号编码、规格参数与插件能力覆盖配置</p></div>
    <div v-if="session.can('robots:model')" class="r" style="margin-left:auto; display:flex; gap:8px"><a-button @click="typesOpen = true"><AppstoreOutlined />设备类型</a-button><a-button type="primary" @click="edit()"><PlusOutlined />新增型号</a-button></div>
  </div>

  <section ref="host" class="pp-panel">
    <div class="pp-filter">
      <a-input v-model:value="kw" allow-clear placeholder="型号名称 / 编码 / 厂商" style="width: 220px"><template #prefix><SearchOutlined /></template></a-input>
      <a-select v-model:value="type" allow-clear placeholder="设备类型" style="width: 130px" :options="TYPE_OPTS" />
      <a v-if="kw || type" class="reset" @click="kw = ''; type = undefined">重置</a>
      <span class="sum">共<b>{{ rows.length }}</b>个型号</span>
    </div>
    <a-table :data-source="rows" :columns="columns" row-key="id" size="middle" class="pp-table" :custom-row="(r: DeviceModel) => ({ onClick: () => show(r), style: 'cursor:pointer' })" :pagination="{ pageSize, showSizeChanger: false, size: 'small' }">
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'name'"><div class="pp-cell"><b class="ml-name" @click.stop="show(record as DeviceModel)">{{ record.name }}</b><small class="mono">{{ record.code || record.id }} · {{ record.vendor }}</small></div></template>
        <template v-else-if="column.key === 'type'"><span class="ml-t"><i :style="{ background: TYPE_META[record.type as DeviceType]?.color ?? '#2ED3E6' }" />{{ record.categoryName || TYPE_META[record.type as DeviceType]?.label || record.type }}</span></template>
        <template v-else-if="column.key === 'cams'"><div class="pp-cell"><span>{{ record.cameras.length }} 路 <a-tag v-if="record.pluginId" color="cyan" style="margin-left:4px">{{ record.pluginId }}</a-tag></span><small>{{ record.cameras.join(' / ') || record.source || '—' }}</small></div></template>
        <template v-else-if="column.key === 'n'"><div class="pp-cell"><span>{{ countOf(record.id) }} 台</span><small>在线 {{ onlineOf(record.id) }}</small></div></template>
        <template v-else-if="column.key === 'op'">
          <div v-if="session.can('robots:model')" class="pp-op" @click.stop>
            <a-button type="link" size="small" @click="edit(record as DeviceModel)">编辑</a-button>
            <a-dropdown :trigger="['click']"><a-button type="text" size="small"><MoreOutlined /></a-button>
              <template #overlay><a-menu><a-menu-item key="del" danger :disabled="!!countOf(record.id)" @click="del(record as DeviceModel)">{{ countOf(record.id) ? '删除（该型号下还有设备）' : '删除' }}</a-menu-item></a-menu></template>
            </a-dropdown>
          </div>
        </template>
      </template>
    </a-table>
  </section>

  <a-modal v-model:open="open" :title="editNumId ? '编辑型号' : '新增型号'" :width="700" :ok-text="editNumId ? '保存' : '添加'" :confirm-loading="submitting" @ok="submit">
    <a-form ref="formRef" :model="f" :rules="rules" layout="vertical" class="mf">
      <div class="mf-top">
        <a-form-item label="型号图片" class="mf-pic"><ImagePick v-model:value="f.image" :width="176" :height="194" hint="建议外链 URL" /></a-form-item>
        <div class="mf-base">
          <a-form-item label="型号编码" name="code"><a-input v-model:value="f.code" :disabled="!!editNumId" placeholder="如：DOG-INSPECT-1" /></a-form-item>
          <a-form-item label="型号名称" name="name"><a-input v-model:value="f.name" placeholder="如：B2" /></a-form-item>
          <a-form-item label="厂商" name="vendor"><a-input v-model:value="f.vendor" placeholder="如：宇树科技" /></a-form-item>
          <a-form-item label="设备类型"><a-select v-model:value="f.type" :disabled="!!editNumId && !!countOf(f.id)" :options="TYPE_OPTS" /></a-form-item>
          <a-form-item label="摄像头" class="mf-span"><a-select v-model:value="f.cameras" mode="tags" placeholder="输入摄像头名称后回车，如：前视" /></a-form-item>
          <a-form-item label="能力标签 (tags)" class="mf-span"><a-select v-model:value="f.tags" mode="tags" placeholder="如：inspection, legged" /></a-form-item>
        </div>
      </div>
      <div class="mf-sec"><span>规格参数</span><small class="muted">选填，用于型号详情展示</small></div>
      <div class="mf-spec">
        <a-form-item label="最高速度"><a-input v-model:value="f.spec.speed" placeholder="如：3.7 m/s" /></a-form-item>
        <a-form-item label="续航"><a-input v-model:value="f.spec.endurance" placeholder="如：2 h" /></a-form-item>
        <a-form-item label="负载"><a-input v-model:value="f.spec.payload" placeholder="如：8 kg" /></a-form-item>
        <a-form-item label="重量"><a-input v-model:value="f.spec.weight" placeholder="如：15 kg" /></a-form-item>
        <a-form-item label="工作电压" name="voltMax">
          <a-form-item-rest><div class="mf-volt"><a-input-number v-model:value="f.voltMin" :min="0" :step="0.1" placeholder="最小" :controls="false" /><span>~</span><a-input-number v-model:value="f.voltMax" :min="0" :step="0.1" placeholder="最大" :controls="false" /><em>V</em></div></a-form-item-rest>
        </a-form-item>
        <a-form-item label="尺寸（长×宽×高）"><a-input v-model:value="f.size" placeholder="如：1098×450×645" suffix="mm" /></a-form-item>
      </div>
      <template v-if="editNumId">
        <div class="mf-sec"><span>平台覆盖配置 (Override)</span><small class="muted">隐藏特定控件或遥测字段，不修改插件原始描述</small></div>
        <a-row :gutter="16">
          <a-col :span="12">
            <a-form-item label="隐藏控件 (hidden_controls)">
              <a-select v-model:value="f.hiddenControls" mode="tags" :options="rawControls" placeholder="选择或输入需隐藏的控件 key" />
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="隐藏遥测 (hidden_telemetry)">
              <a-select v-model:value="f.hiddenTelemetry" mode="tags" :options="rawTelemetry" placeholder="选择或输入需隐藏的字段 key" />
            </a-form-item>
          </a-col>
        </a-row>
      </template>
    </a-form>
  </a-modal>
  <ModelDetail v-model:open="viewOpen" :model="view" @edit="editFromView" />
  <TypeManager v-model:open="typesOpen" />
</template>

<style scoped>
.ml-name { cursor: pointer; }
.ml-t { display: inline-flex; align-items: center; gap: 8px; } .ml-t i { width: 6px; height: 6px; border-radius: 50%; }
.mf { margin-top: 16px; }
.mf-top { display: flex; gap: 20px; }
.mf-pic { flex: none; margin-bottom: 0; }
.mf-base { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 16px; }
.mf-span { grid-column: 1 / -1; }
.mf-sec { display: flex; align-items: baseline; gap: 10px; margin: 14px 0 14px; padding-top: 16px; border-top: 1px dashed var(--line); }
.mf-sec span { font-weight: 500; color: var(--title); } .mf-sec small { font-size: 12px; }
.mf-spec { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); column-gap: 16px; }
.mf-spec :deep(.ant-form-item) { margin-bottom: 16px; }
.mf-volt { display: flex; align-items: center; height: 32px; border: 1px solid var(--ant-color-border, rgba(120,150,190,.35)); border-radius: 6px; padding-right: 10px; }
.mf-volt :deep(.ant-input-number) { flex: 1; min-width: 0; border: 0; box-shadow: none; background: transparent; }
.mf-volt span, .mf-volt em { color: var(--muted); font-style: normal; }
</style>
