<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { AimOutlined, ArrowUpOutlined, ControlOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons-vue'
import type { ControlDef } from '@/plugins/types'
import { ctrlState, execute } from '@/plugins/runtime'
import { controlFields, isPtz } from './controlFields'

const props = defineProps<{ deviceId: string; control: ControlDef }>()
const emit = defineEmits<{ close: []; done: [key: string] }>()
const c = props.control
const ptz = isPtz(c)
const fields = controlFields(c)
const rotation = [0, -45, 0, 45, -90, 0, 90, -135, 180, 135]
const values = reactive<Record<string, any>>(Object.fromEntries(fields.map(f => {
  const value = f.default ?? (f.type === 'boolean' ? false : undefined)
  return [f.key, f.choices.length && value != null ? String(value) : value]
})))
const pending = ref(false)
const error = ref('')
watch(values, () => { error.value = '' })
const available = computed(() => ctrlState(props.deviceId, c))
const action = fields.find(f => f.pad.length) ?? fields.find(f => f.choices.length)
const selected = computed(() => action?.choices.find(o => o.value === values[action.key]))
const instruction = computed(() => {
  for (const f of fields) {
    const value = values[f.key]
    if (f.type === 'enum' && !f.choices.length && f.required) return f.label + '暂无可用选项'
    if (value == null || String(value).trim() === '') {
      if (f.required || f.pad.length || (ptz && f === action)) return '请' + (f.choices.length ? '选择' : '填写') + f.label
    } else if (f.choices.length && !f.choices.some(o => o.value === value)) {
      return '请重新选择' + f.label
    } else if (f.type === 'number' && !f.choices.length) {
      if (!Number.isFinite(value)) return '请填写' + f.label
      if (f.min != null && value < f.min) return f.label + '不能小于 ' + f.min
      if (f.max != null && value > f.max) return f.label + '不能大于 ' + f.max
    }
  }
  return ''
})
async function submit() {
  if (pending.value || !available.value.enabled || instruction.value) return
  const params: Record<string, unknown> = Object.create(null)
  for (const f of fields) {
    const v = values[f.key]
    if (v != null && v !== '') params[f.key] = f.optionValues?.[v] ?? v
  }
  pending.value = true
  error.value = ''
  try {
    const result = await execute(props.deviceId, c, params)
    if (result.status === 'succeeded') {
      emit('done', c.key)
      if (!ptz) emit('close')
    } else error.value = result.message || '操作未成功'
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <a-modal open :width="460" centered :wrap-class-name="ptz ? 'ptz-wrap' : ''"
    :mask-style="ptz ? { background: 'rgba(3,12,24,.32)' } : undefined"
    :ok-button-props="{ danger: c.danger, disabled: !available.enabled || !!instruction }"
    :confirm-loading="pending" :cancel-text="ptz || pending ? '关闭' : '取消'"
    :ok-text="pending ? '等待回执' : (ptz && selected && selected.label.length <= 10 ? '执行 · ' + selected.label : '确认执行')"
    @cancel="emit('close')" @ok="submit">
    <template #title><span class="heading"><AimOutlined v-if="ptz" /><ControlOutlined v-else />{{ c.label }}</span></template>
    <div class="control-body">
      <p v-if="c.desc">{{ c.desc }}</p>
      <p v-else-if="!fields.length && !c.confirm && !c.danger">确认执行「{{ c.label }}」？</p>
      <a-alert v-if="c.confirm || c.danger" type="warning" show-icon :message="c.confirm || '请确认现场安全后再执行'" />
      <a-form layout="vertical" :disabled="pending">
        <a-form-item v-for="f in fields" :key="f.key" :label="f.label" :required="f.required || !!f.pad.length || (ptz && f === action)">
          <div v-if="f.choices.length" class="choices" :class="{ directional: f.pad.length && f.other.length }">
            <div v-if="f.pad.length" class="pad">
              <button v-for="o in f.pad" :key="o.value" type="button" :disabled="pending"
                :aria-pressed="values[f.key] === o.value" :title="o.label"
                :style="{ gridArea: Math.ceil(o.pos! / 3) + ' / ' + ((o.pos! - 1) % 3 + 1) }"
                @click="values[f.key] = o.value">
                <ArrowUpOutlined v-if="o.pos !== 5" :style="{ transform: 'rotate(' + rotation[o.pos!] + 'deg)' }" />
                {{ o.label }}
              </button>
            </div>
            <div v-if="f.other.length && f.other.length <= (ptz ? 8 : 4)" class="options">
              <button v-for="o in f.other" :key="o.value" type="button" :disabled="pending"
                :aria-pressed="values[f.key] === o.value" @click="values[f.key] = o.value">
                <ZoomInOutlined v-if="/放大|拉近|zoom.in/i.test(o.label)" />
                <ZoomOutOutlined v-else-if="/缩小|拉远|zoom.out/i.test(o.label)" />
                {{ o.label }}
              </button>
            </div>
            <a-select v-else-if="f.other.length" :value="f.other.find(o => o.value === values[f.key])?.value"
              :options="f.other" :placeholder="f.pad.length ? '其他操作' : '请选择' + f.label"
              @change="(v: string) => values[f.key] = v" />
          </div>
          <a-select v-else-if="f.type === 'enum'" disabled placeholder="暂无可用选项" />
          <div v-else-if="f.type === 'number'" class="number">
            <a-slider v-if="f.min != null && f.max != null && f.max > f.min" v-model:value="values[f.key]"
              :min="f.min" :max="f.max" :step="f.step" :tooltip-open="false" />
            <a-input-number v-model:value="values[f.key]" :min="f.min" :max="f.max" :step="f.step" :placeholder="f.placeholder" />
            <span v-if="f.unit || (f.min != null && f.max != null)" class="unit">{{ f.unit }}</span>
          </div>
          <a-switch v-else-if="f.type === 'boolean'" v-model:checked="values[f.key]" />
          <a-textarea v-else v-model:value="values[f.key]" :maxlength="f.maxLength" :show-count="!!f.maxLength"
            :placeholder="f.placeholder || '请输入' + f.label" :auto-size="{ minRows: 1, maxRows: 4 }" />
        </a-form-item>
      </a-form>
      <div v-if="!pending && (!available.enabled || error)" role="alert" class="error">{{ available.reason || error }}</div>
      <div v-else-if="!pending && instruction" class="hint">{{ instruction }}</div>
    </div>
  </a-modal>
</template>

<style scoped>
/* 宽屏时让出左侧视频区域。 */
@media (min-width: 1200px) {
  :global(.ptz-wrap.ant-modal-centered) { text-align: right; }
  :global(.ptz-wrap .ant-modal) { margin-inline-end: max(24px, calc(24vw - 290px)); text-align: left; }
}
.heading { display: flex; gap: 9px; align-items: center; overflow-wrap: anywhere; padding-right: 28px; }
.heading :deep(.anticon) { color: var(--accent); font-size: 18px; }
.control-body { max-height: 65vh; overflow: auto; padding: 2px; font-size: 13px; color: var(--muted); }
.control-body p { margin: 0 0 14px; }
.control-body :deep(.ant-alert) { margin-bottom: 12px; }
.control-body :deep(.ant-form-item) { margin-bottom: 16px; }
.control-body :deep(.ant-form-item:last-child) { margin-bottom: 0; }
.choices { display: grid; gap: 14px; align-items: center; }
.directional { grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: 20px; }
.pad { width: min(100%, 236px); margin: auto; display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 6px; }
.choices button { display: flex; align-items: center; justify-content: center; gap: 5px; background: var(--surface-2); color: var(--text); border: 1px solid var(--line-strong); border-radius: 7px; min-height: 36px; padding: 6px; font: inherit; font-size: 13px; line-height: 1.35; cursor: pointer; overflow-wrap: anywhere; }
.choices button:hover:enabled { border-color: var(--accent); }
.choices button[aria-pressed="true"] { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-text); }
.choices button:disabled { opacity: .6; cursor: wait; }
.pad button { min-height: 56px; flex-direction: column; }
.pad button :deep(.anticon) { font-size: 16px; }
.options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(88px, 100%), 1fr)); gap: 8px; }
.number { display: flex; align-items: center; gap: 12px; }
.unit { min-width: 26px; font-size: 12px; color: var(--muted); }
.number :deep(.ant-slider) { flex: 1; margin-inline: 8px; }
.number :deep(.ant-input-number:only-child) { width: 100%; }
.error, .hint { margin-top: 12px; font-size: 12px; }
.error { color: var(--crit); }
@media (max-width: 480px) { .directional { grid-template-columns: minmax(0, 1fr); } }
</style>
