<script setup lang="ts">
/** 新增 / 编辑设备 */
import { computed, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import type { Device } from '@/models/device'
import { devicesApi } from '@/api/devices'
import { modelDescriptorOf, runtimePluginOf } from '@/plugins/runtime'
import {
  createDeviceItem, fleet, handleErr, loadModelDescriptor,
  sceneAreaOptions, updateDeviceItem,
} from './store'

const props = defineProps<{ open: boolean; device?: Device | null }>()
const emit = defineEmits<{ 'update:open': [boolean]; saved: [Device] }>()

const blank = () => ({
  modelId: undefined as string | undefined,
  name: '',
  sn: '',
  ip: '',
  publicIp: '',
  cams: '',
  sceneId: undefined as number | undefined,
  area: '',
  firmware: '',
  entryDate: '',
  remark: '',
})
const f = reactive(blank())
const formRef = ref()
const submitting = ref(false)
const editing = computed(() => !!props.device)
const editVersion = ref<number | undefined>(undefined)
const loadingDetail = ref(false)
const loadingModel = ref(false)
const detailError = ref('')
const modelError = ref('')
const existingConn = ref<Record<string, any>>({})

const desc = computed(() => modelDescriptorOf(f.modelId))
const plugin = computed(() => runtimePluginOf(desc.value.pluginId))
const connFields = computed(() => (f.modelId ? desc.value.connection : []))
const conn = reactive<Record<string, string | number | undefined>>({})

function applyConnDefaults() {
  Object.keys(conn).forEach((k) => delete conn[k])
  connFields.value.forEach((c) => {
    const prev = props.device?.modelId === f.modelId ? existingConn.value[c.key] ?? props.device?.conn?.[c.key] : undefined
    conn[c.key] = prev !== undefined ? prev : c.default
  })
}

watch(
  () => props.open,
  async (v, _, cleanup) => {
    let active = true
    cleanup(() => { active = false })
    if (!v) return
    detailError.value = ''
    loadingDetail.value = true
    const d = props.device
    existingConn.value = {}
    editVersion.value = d?.version
    Object.assign(
      f,
      d
        ? {
            modelId: d.modelId,
            name: d.name,
            sn: d.sn,
            ip: d.ip === '—' ? '' : d.ip,
            publicIp: d.publicIp ?? '',
            cams: (d.cameraIps ?? []).join('; '),
            sceneId: d.sceneId ?? undefined,
            area: d.area === '未分配' ? '' : d.area,
            firmware: d.firmware === '—' ? '' : d.firmware,
            entryDate: d.commissioned === '—' ? '' : d.commissioned,
            remark: d.remark ?? '',
          }
        : blank(),
    )
    formRef.value?.clearValidate()

    if (d?.numId) {
      try {
        const detail = await devicesApi.get(d.numId)
        if (!active) return
        editVersion.value = detail.version
        existingConn.value = detail.connection ?? {}
        f.sceneId = detail.scene_id ?? undefined
        f.area = detail.area ?? ''
      } catch (e) {
        if (active) detailError.value = (e as Error).message
      }
    }
    if (active) loadingDetail.value = false
  },
)

watch(
  [() => props.open, () => f.modelId, loadingDetail],
  async ([open, id, busy], _, cleanup) => {
    let active = true
    cleanup(() => { active = false })
    loadingModel.value = false
    modelError.value = ''
    if (!open || !id || busy) return
    loadingModel.value = true
    try {
      await loadModelDescriptor(Number(id))
      if (active) applyConnDefaults()
    } catch (e) {
      if (active) modelError.value = (e as Error).message
    } finally {
      if (active) loadingModel.value = false
    }
  },
)

const modelOptions = computed(() =>
  fleet.models.map((m) => ({ value: m.id, label: `${m.name}${m.code ? ` (${m.code})` : ''} · ${m.vendor}` })),
)

const IP_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/
const rules = {
  modelId: [{ required: true, message: '请选择型号' }],
  name: [{ required: true, message: '请输入设备名称' }],
  sn: [{ required: true, message: '请输入序列号' }],
  ip: [{ validator: async (_: unknown, v: string) => { if (v && !IP_RE.test(v)) throw new Error('IP 格式不正确') } }],
  publicIp: [{ validator: async (_: unknown, v: string) => { if (v && !IP_RE.test(v)) throw new Error('IP 格式不正确') } }],
}

async function submit() {
  if (loadingDetail.value || loadingModel.value || detailError.value || modelError.value) return
  await formRef.value.validate()
  const miss = connFields.value.find(
    (c) => c.required && (conn[c.key] == null || conn[c.key] === ''),
  )
  if (miss) {
    message.warning(`请填写接入参数「${miss.label}」`)
    return
  }

  const connPayload: Record<string, unknown> = {}
  for (const c of connFields.value) {
    const val = conn[c.key]
    if (c.type === 'password' && editing.value && (val === '' || val == null)) {
      continue
    }
    if (val != null && val !== '') connPayload[c.key] = val
  }

  const sceneObj = fleet.scenes.find((s) => s.id === f.sceneId)
  const areaVal = f.area.trim() || sceneObj?.name || null

  submitting.value = true
  try {
    let saved: Device
    if (props.device?.numId) {
      saved = await updateDeviceItem(props.device.numId, {
        model_id: Number(f.modelId),
        name: f.name.trim(),
        sn: f.sn.trim(),
        ip: f.ip.trim() || null,
        ext_ip: f.publicIp.trim() || null,
        camera_url: f.cams.trim() || null,
        scene_id: f.sceneId ?? null,
        area: areaVal,
        firmware: f.firmware.trim() || null,
        entry_date: f.entryDate || null,
        remark: f.remark.trim() || null,
        connection: Object.keys(connPayload).length ? connPayload : undefined,
        version: editVersion.value,
      })
      message.success('设备信息已保存')
    } else {
      saved = await createDeviceItem({
        model_id: Number(f.modelId),
        name: f.name.trim(),
        sn: f.sn.trim(),
        ip: f.ip.trim() || null,
        ext_ip: f.publicIp.trim() || null,
        camera_url: f.cams.trim() || null,
        scene_id: f.sceneId ?? null,
        area: areaVal,
        firmware: f.firmware.trim() || null,
        entry_date: f.entryDate || null,
        remark: f.remark.trim() || null,
        connection: connPayload,
      })
      message.success('设备已添加')
    }
    emit('saved', saved)
    emit('update:open', false)
  } catch (e) {
    handleErr(e, '保存设备失败')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <a-modal
    :open="open"
    :title="editing ? '编辑设备' : '新增设备'"
    :width="580"
    :ok-text="editing ? '保存' : '添加'"
    :confirm-loading="submitting"
    @ok="submit"
    @cancel="emit('update:open', false)"
  >
    <a-form ref="formRef" :model="f" :rules="rules" layout="vertical" style="margin-top: 12px">
      <a-form-item label="型号" name="modelId">
        <a-select v-model:value="f.modelId" placeholder="选择设备型号" :options="modelOptions" show-search option-filter-prop="label" />
      </a-form-item>
      <a-row :gutter="16">
        <a-col :span="12"><a-form-item label="设备名称" name="name"><a-input v-model:value="f.name" placeholder="如：巡检机器狗-01" /></a-form-item></a-col>
        <a-col :span="12"><a-form-item label="序列号" name="sn"><a-input v-model:value="f.sn" placeholder="设备铭牌序列号" /></a-form-item></a-col>
        <a-col :span="12"><a-form-item label="内网 IP" name="ip"><a-input v-model:value="f.ip" placeholder="如：10.20.1.15" /></a-form-item></a-col>
        <a-col :span="12"><a-form-item label="外网 IP" name="publicIp"><a-input v-model:value="f.publicIp" placeholder="选填" /></a-form-item></a-col>
      </a-row>

      <div v-if="f.modelId" class="df-conn">
        <div class="df-conn-h">
          <b>接入参数</b>
          <span class="muted">{{ plugin ? `${plugin.name} · ${plugin.transport}` : '该型号无接入插件，仅登记档案' }}</span>
          <a-tag v-if="plugin && plugin.status !== 'running'" color="warning" :bordered="false">插件离线</a-tag>
        </div>
        <a-alert v-if="detailError || modelError" type="error" :message="detailError || modelError" />
        <a-spin v-else-if="loadingDetail || loadingModel" />
        <a-row v-else-if="connFields.length"  :gutter="12">
          <a-col v-for="c in connFields" :key="c.key" :span="12">
            <a-form-item :label="c.label" :required="c.required">
              <a-select v-if="c.type === 'enum'" v-model:value="conn[c.key]" :options="Object.entries(c.options ?? {}).map(([value, label]) => ({ value, label }))" />
              <a-input-number v-else-if="c.type === 'number'" v-model:value="conn[c.key] as number" style="width: 100%" :placeholder="c.placeholder" />
              <a-input-password v-else-if="c.type === 'password'" v-model:value="conn[c.key] as string" :placeholder="editing ? '保持原密码请勿改动' : (c.placeholder ?? '请输入')" />
              <a-input v-else v-model:value="conn[c.key] as string" :placeholder="c.placeholder ?? '请输入'" />
            </a-form-item>
          </a-col>
        </a-row>
        <p v-else class="muted df-none">该插件无需额外接入参数</p>
      </div>

      <a-form-item label="相机地址" name="cams" extra="填写 IP 或 rtsp 流地址，多个用分号 ; 分隔">
        <a-input v-model:value="f.cams" placeholder="如：10.20.1.101; rtsp://10.20.1.102/live" />
      </a-form-item>
      <a-row :gutter="16">
        <a-col :span="12">
          <a-form-item label="所属场景">
            <a-select v-model:value="f.sceneId" allow-clear placeholder="选择关联场景" :options="sceneAreaOptions" />
          </a-form-item>
        </a-col>
        <a-col :span="12">
          <a-form-item label="所在区域说明">
            <a-input v-model:value="f.area" placeholder="如：A区走廊（不填默认使用场景名）" />
          </a-form-item>
        </a-col>
        <a-col :span="12"><a-form-item label="固件版本"><a-input v-model:value="f.firmware" placeholder="如：v1.2.0" /></a-form-item></a-col>
        <a-col :span="12"><a-form-item label="入场日期"><a-date-picker v-model:value="f.entryDate" value-format="YYYY-MM-DD" style="width: 100%" /></a-form-item></a-col>
      </a-row>
      <a-form-item label="备注" style="margin-bottom: 0"><a-textarea v-model:value="f.remark" :rows="2" placeholder="选填" /></a-form-item>
    </a-form>
  </a-modal>
</template>

<style scoped>
.df-conn { margin: -4px 0 18px; padding: 12px 14px 0; border: 1px dashed var(--line); border-radius: 6px; background: rgba(46,211,230,.03); }
.df-conn-h { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; font-size: 12.5px; } .df-conn-h b { color: var(--title); font-weight: 600; }
.df-conn :deep(.ant-form-item) { margin-bottom: 12px; } .df-none { margin: 0 0 12px; font-size: 12px; }
</style>
