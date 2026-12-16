<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { PlusOutlined, SearchOutlined, MoreOutlined } from '@ant-design/icons-vue'
import { useFitRows } from '@/components/proto/fitRows'
import { rolesApi, type RoleListItem } from '@/api/roles'
import { ApiError } from '@/api/client'

const emit = defineEmits<{ perm: [number] }>()
const host = ref<HTMLElement>()
const { size: pageSize } = useFitRows(host, 56)

const loading = ref(false)
const submitting = ref(false)
const roles = ref<RoleListItem[]>([])
const kw = ref('')

const rows = computed(() => {
  const k = kw.value.trim().toLowerCase()
  if (!k) return roles.value
  return roles.value.filter((r) => r.role_name.toLowerCase().includes(k) || r.role_code.toLowerCase().includes(k))
})

const columns = [
  { title: '角色', key: 'name', width: '28%' },
  { title: '角色编码', dataIndex: 'role_code', width: '16%' },
  { title: '权限统计', key: 'n', width: '24%' },
  { title: '用户数', dataIndex: 'member_count', width: '12%' },
  { title: '操作', key: 'op', align: 'right' as const },
]

function errMsg(e: unknown, fallback = '操作失败') {
  return e instanceof ApiError ? e.message : (e as Error)?.message || fallback
}

async function loadRoles() {
  loading.value = true
  try {
    roles.value = await rolesApi.list()
  } catch (e) {
    message.error(errMsg(e, '加载角色列表失败'))
  } finally {
    loading.value = false
  }
}

onMounted(loadRoles)

const open = ref(false)
const editing = ref<RoleListItem | null>(null)
const f = reactive({ role_code: '', role_name: '', description: '' })
const formRef = ref()

function openModal(r?: RoleListItem) {
  editing.value = r ?? null
  Object.assign(f, {
    role_code: r?.role_code ?? '',
    role_name: r?.role_name ?? '',
    description: r?.description ?? '',
  })
  open.value = true
  formRef.value?.clearValidate()
}

async function submit() {
  await formRef.value.validate()
  submitting.value = true
  try {
    if (editing.value) {
      await rolesApi.update(editing.value.id, {
        role_name: f.role_name.trim(),
        description: f.description.trim() || null,
        version: editing.value.version,
      })
      message.success('已保存')
      open.value = false
      await loadRoles()
    } else {
      const created = await rolesApi.create({
        role_code: f.role_code.trim(),
        role_name: f.role_name.trim(),
        description: f.description.trim() || null,
        permission_codes: [],
      })
      message.success('角色已添加，请配置权限')
      open.value = false
      await loadRoles()
      emit('perm', created.id)
    }
  } catch (e) {
    message.error(errMsg(e, '保存失败'))
  } finally {
    submitting.value = false
  }
}

function del(r: RoleListItem) {
  Modal.confirm({
    title: `删除角色「${r.role_name}」？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      try {
        await rolesApi.delete(r.id)
        message.success('已删除')
        await loadRoles()
      } catch (e) {
        message.error(errMsg(e, '删除失败'))
      }
    },
  })
}
</script>
<template>
  <div class="pp-head">
    <div><h2>角色管理</h2><p>按岗位定义角色，角色决定可访问的模块、页面与操作按钮</p></div>
    <div class="r" style="margin-left:auto"><a-button type="primary" @click="openModal()"><PlusOutlined />新增角色</a-button></div>
  </div>
  <section ref="host" class="pp-panel">
    <div class="pp-filter">
      <a-input v-model:value="kw" allow-clear placeholder="角色名称 / 编码" style="width: 220px"><template #prefix><SearchOutlined /></template></a-input>
      <span class="sum">共<b>{{ rows.length }}</b>个角色</span>
    </div>
    <a-table :data-source="rows" :columns="columns" :loading="loading" row-key="id" size="middle" class="pp-table" :pagination="{ pageSize, showSizeChanger: false, size: 'small' }">
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'name'">
          <div class="pp-cell">
            <b>{{ record.role_name }}<a-tag v-if="record.is_builtin" style="margin-left:8px">内置</a-tag></b>
            <small>{{ record.description || '-' }}</small>
          </div>
        </template>
        <template v-else-if="column.key === 'n'">
          <a-tag v-if="record.is_all" color="cyan">全部权限</a-tag>
          <span v-else>{{ record.page_count }} 页面 · {{ record.action_count }} 操作</span>
        </template>
        <template v-else-if="column.key === 'op'">
          <div class="pp-op">
            <a-button type="link" size="small" @click="emit('perm', record.id)">配置权限</a-button>
            <a-button type="link" size="small" @click="openModal(record as RoleListItem)">编辑</a-button>
            <a-dropdown :trigger="['click']"><a-button type="text" size="small"><MoreOutlined /></a-button>
              <template #overlay><a-menu>
                <a-menu-item key="del" danger :disabled="record.is_builtin || record.member_count > 0" @click="del(record as RoleListItem)">
                  {{ record.member_count > 0 ? '删除（仍有用户使用）' : '删除' }}
                </a-menu-item>
              </a-menu></template>
            </a-dropdown>
          </div>
        </template>
      </template>
    </a-table>
  </section>
  <a-modal v-model:open="open" :title="editing ? '编辑角色' : '新增角色'" :width="480" :ok-text="editing ? '保存' : '添加'" :confirm-loading="submitting" @ok="submit">
    <a-form ref="formRef" :model="f" layout="vertical" style="margin-top:16px">
      <a-form-item
        label="角色编码"
        name="role_code"
        :rules="[
          { required: true, message: '请输入角色编码' },
          { pattern: /^r_[a-z0-9_]+$/, message: '需以 r_ 开头，仅允许小写字母、数字和下划线' },
        ]"
      >
        <a-input v-model:value="f.role_code" :disabled="!!editing" placeholder="如：r_inspector（以 r_ 开头，小写字母/数字/下划线）" />
      </a-form-item>
      <a-form-item label="角色名称" name="role_name" :rules="[{ required: true, message: '请输入角色名称' }]">
        <a-input v-model:value="f.role_name" placeholder="如：巡检操作员" />
      </a-form-item>
      <a-form-item label="描述" style="margin-bottom:0">
        <a-textarea v-model:value="f.description" :rows="3" placeholder="角色职责说明" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>
