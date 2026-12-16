<script setup lang="ts">
/** 设备类型管理：对接 /device-categories，内置类型不可删，有型号引用时禁止删除 */
import { computed, reactive, ref, watch } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { PlusOutlined, LeftOutlined } from '@ant-design/icons-vue'
import DeviceGlyph from '@/components/proto/DeviceGlyph.vue'
import type { CategoryOut } from '@/api/devices'
import { TYPE_META, type GlyphKey } from '@/models/device'
import { createCategoryItem, fleet, handleErr, removeCategoryItem, updateCategoryItem } from './store'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [boolean] }>()

const ICONS: { k: GlyphKey; l: string }[] = [
  { k: 'quadruped', l: '四足' },
  { k: 'ugv', l: '轮式' },
  { k: 'uav', l: '飞行' },
  { k: 'humanoid', l: '人形' },
  { k: 'service', l: '服务' },
  { k: 'generic', l: '通用' },
]

const list = computed(() => [...fleet.categories].sort((a, b) => a.sort_order - b.sort_order))
const mode = ref<'list' | 'edit'>('list')
const editTarget = ref<CategoryOut | null>(null)
const submitting = ref(false)
const f = reactive({ code: '', name: '', icon: 'generic' as GlyphKey, sort_order: 0 })
const formRef = ref()

watch(() => props.open, (v) => { if (v) mode.value = 'list' })

const edit = (c?: CategoryOut) => {
  editTarget.value = c ?? null
  const iconVal = ICONS.some((i) => i.k === c?.icon) ? (c!.icon as GlyphKey) : (TYPE_META[c?.code ?? '']?.icon ?? 'generic')
  Object.assign(
    f,
    c
      ? { code: c.code, name: c.name, icon: iconVal, sort_order: c.sort_order }
      : { code: '', name: '', icon: 'generic', sort_order: list.value.length + 1 },
  )
  mode.value = 'edit'
  formRef.value?.clearValidate()
}

const rules = {
  code: [
    { required: true, message: '请输入类型编码' },
    { pattern: /^[a-z][a-z0-9_]{1,31}$/, message: '小写字母开头，2~32 位小写字母/数字/下划线' },
  ],
  name: [{ required: true, message: '请输入类型名称' }],
}

async function submit() {
  await formRef.value.validate()
  submitting.value = true
  try {
    if (editTarget.value) {
      await updateCategoryItem(editTarget.value.id, {
        name: f.name.trim(),
        icon: f.icon,
        sort_order: f.sort_order,
      })
      message.success('类型已更新')
    } else {
      await createCategoryItem({
        code: f.code.trim(),
        name: f.name.trim(),
        icon: f.icon,
        sort_order: f.sort_order,
      })
      message.success('类型已添加')
    }
    mode.value = 'list'
  } catch (e) {
    handleErr(e, '保存设备类型失败')
  } finally {
    submitting.value = false
  }
}

const del = (c: CategoryOut) =>
  Modal.confirm({
    title: `删除类型「${c.name}」？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    onOk: async () => {
      try {
        await removeCategoryItem(c.id)
        message.success('已删除')
      } catch (e) {
        handleErr(e, '删除失败')
      }
    },
  })
</script>

<template>
  <a-modal :open="open" :width="600" :footer="null" @cancel="emit('update:open', false)">
    <template #title>
      <span v-if="mode === 'list'">设备类型</span>
      <span v-else class="tm-back" @click="mode = 'list'"><LeftOutlined />{{ editTarget ? '编辑类型' : '新增类型' }}</span>
    </template>

    <template v-if="mode === 'list'">
      <ul class="tm-list">
        <li v-for="c in list" :key="c.id">
          <span class="ic" :style="{ background: (TYPE_META[c.code]?.color ?? '#2ED3E6') + '1f' }">
            <DeviceGlyph :type="c.code" :size="24" :color="TYPE_META[c.code]?.color ?? '#2ED3E6'" />
          </span>
          <div class="n">
            <b>{{ c.name }} <span class="mono muted" style="font-size:11.5px">{{ c.code }}</span><a-tag v-if="c.is_builtin" style="margin-left:6px">内置</a-tag></b>
            <small class="muted">{{ c.model_count }} 个型号 · {{ c.device_count }} 台设备 · 排序 {{ c.sort_order }}</small>
          </div>
          <div class="op">
            <a-button type="link" size="small" @click="edit(c)">编辑</a-button>
            <a-tooltip :title="c.is_builtin ? '内置类型不可删除' : c.model_count ? '该类型下还有型号，不能删除' : ''">
              <a-button type="link" size="small" danger :disabled="c.is_builtin || !!c.model_count" @click="del(c)">删除</a-button>
            </a-tooltip>
          </div>
        </li>
      </ul>
      <a-button block class="tm-add" @click="edit()"><PlusOutlined />新增类型</a-button>
    </template>

    <a-form v-else ref="formRef" :model="f" :rules="rules" layout="vertical" style="margin-top: 12px">
      <a-row :gutter="12">
        <a-col :span="12">
          <a-form-item label="类型编码" name="code"><a-input v-model:value="f.code" :disabled="!!editTarget" placeholder="如：arm（小写字母开头）" :maxlength="32" /></a-form-item>
        </a-col>
        <a-col :span="12">
          <a-form-item label="类型名称" name="name"><a-input v-model:value="f.name" placeholder="如：机械臂" :maxlength="32" /></a-form-item>
        </a-col>
      </a-row>
      <a-form-item label="图标">
        <div class="tm-icons">
          <button v-for="x in ICONS" :key="x.k" type="button" :class="{ on: f.icon === x.k }" @click="f.icon = x.k">
            <DeviceGlyph :type="x.k" :size="28" :color="TYPE_META[editTarget?.code ?? x.k]?.color ?? '#2ED3E6'" /><span>{{ x.l }}</span>
          </button>
        </div>
      </a-form-item>
      <a-form-item label="排序值" style="margin-bottom: 0">
        <a-input-number v-model:value="f.sort_order" :min="0" style="width: 140px" />
      </a-form-item>
      <div class="tm-foot"><a-button @click="mode = 'list'">取消</a-button><a-button type="primary" :loading="submitting" @click="submit">{{ editTarget ? '保存' : '添加' }}</a-button></div>
    </a-form>
  </a-modal>
</template>

<style scoped>
.tm-back { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; } .tm-back:hover { color: #2ED3E6; }
.tm-list { list-style: none; margin: 12px 0 0; padding: 0; max-height: 420px; overflow-y: auto; }
.tm-list li { display: flex; align-items: center; gap: 12px; padding: 10px 4px; }
.tm-list li + li { border-top: 1px dashed var(--line); }
.tm-list .ic { width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; flex: none; }
.tm-list .n { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; } .tm-list .n b { font-weight: 500; } .tm-list .n small { font-size: 12px; }
.tm-list .op { display: flex; }
.tm-add { margin-top: 12px; border-style: dashed; }
.tm-icons { display: flex; gap: 10px; margin-bottom: 6px; }
.tm-icons button { position: relative; flex: 1; min-width: 0; height: 64px; justify-content: center; padding: 8px 0 6px; display: flex; flex-direction: column; align-items: center; gap: 4px; border: 1px solid var(--line); border-radius: 8px; background: rgba(10,24,42,.35); font: inherit; font-size: 12px; color: var(--muted); cursor: pointer; }
.tm-icons button.on { border-color: #2ED3E6; color: #2ED3E6; background: rgba(46,211,230,.08); }
.tm-icons button:not(.on):hover { border-color: rgba(46,211,230,.45); color: var(--text); }
.tm-icons .up { border-style: dashed; border-color: rgba(46,211,230,.35); }
.tm-icons .up .plus { font-size: 18px; line-height: 28px; }
.tm-icons .up img { width: 28px; height: 28px; object-fit: contain; }
.tm-icons .rm { position: absolute; top: -7px; right: -7px; width: 18px; height: 18px; display: grid; place-items: center; border-radius: 50%; background: #3a4c66; color: #fff; font-size: 9px; font-style: normal; }
.tm-icons .rm:hover { background: var(--bad); }
.tm-switch { display: flex; align-items: center; gap: 16px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 8px; background: rgba(10,24,42,.3); }
.tm-switch > div { flex: 1; display: flex; flex-direction: column; gap: 2px; } .tm-switch b { font-weight: 500; } .tm-switch small { font-size: 12px; }
.tm-colors { display: flex; gap: 10px; }
.tm-colors button { width: 26px; height: 26px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; box-shadow: inset 0 0 0 2px rgba(10,24,42,.6); }
.tm-colors button.on { border-color: #fff; }
.tm-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 24px; }
</style>
