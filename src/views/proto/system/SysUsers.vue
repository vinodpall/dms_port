<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { PlusOutlined, SearchOutlined, MoreOutlined } from '@ant-design/icons-vue'
import { useFitRows } from '@/components/proto/fitRows'
import { usersApi, type UserOut } from '@/api/users'
import { rolesApi, type RoleListItem } from '@/api/roles'
import { ApiError } from '@/api/client'

const host = ref<HTMLElement>()
const { size: pageSize } = useFitRows(host, 56)

const loading = ref(false)
const submitting = ref(false)
const users = ref<UserOut[]>([])
const total = ref(0)
const page = ref(1)
const roles = ref<RoleListItem[]>([])

const kw = ref('')
const roleFilter = ref<number | undefined>()
const activeFilter = ref<boolean | undefined>()

const ROLE_OPTS = computed(() => roles.value.map((r) => ({ value: r.id, label: r.role_name })))

const columns = [
  { title: '用户', key: 'name', width: '20%' },
  { title: '部门 / 手机号', key: 'contact', width: '18%' },
  { title: '角色', key: 'roles', width: '24%' },
  { title: '状态', key: 'enabled', width: '12%' },
  { title: '最近登录', key: 'last', width: '14%' },
  { title: '操作', key: 'op', align: 'right' as const },
]

function errMsg(e: unknown, fallback = '操作失败') {
  return e instanceof ApiError ? e.message : (e as Error)?.message || fallback
}

function fmtTime(v?: string | null) {
  if (!v) return '-'
  return v.replace('T', ' ').slice(0, 16)
}

async function loadRoles() {
  try {
    roles.value = await rolesApi.list()
  } catch (e) {
    message.error(errMsg(e, '加载角色列表失败'))
  }
}

async function loadUsers() {
  loading.value = true
  try {
    const res = await usersApi.list({
      keyword: kw.value.trim() || undefined,
      role_id: roleFilter.value,
      is_active: activeFilter.value,
      page: page.value,
      size: Math.max(pageSize.value || 10, 1),
    })
    users.value = res.items ?? []
    total.value = res.total ?? 0
  } catch (e) {
    message.error(errMsg(e, '加载用户列表失败'))
  } finally {
    loading.value = false
  }
}

let kwTimer = 0
watch(kw, () => {
  clearTimeout(kwTimer)
  kwTimer = window.setTimeout(() => { page.value = 1; loadUsers() }, 260)
})
watch([roleFilter, activeFilter], () => { page.value = 1; loadUsers() })
watch(pageSize, () => { if (roles.value.length || users.value.length) loadUsers() })

onMounted(async () => {
  await Promise.all([loadRoles(), loadUsers()])
})

const open = ref(false)
const editId = ref<number | null>(null)
const formRef = ref()
const f = reactive({
  username: '',
  full_name: '',
  dept: '',
  phone: '',
  email: '',
  role_ids: [] as number[],
  password: '',
})

const rules = computed(() => ({
  username: [{ required: true, message: '请输入账号' }],
  full_name: [{ required: true, message: '请输入姓名' }],
  role_ids: [{ required: true, type: 'array', min: 1, message: '至少选择一个角色' }],
}))

function openModal(u?: UserOut) {
  editId.value = u?.id ?? null
  Object.assign(f, {
    username: u?.username ?? '',
    full_name: u?.full_name ?? '',
    dept: u?.dept ?? '',
    phone: u?.phone ?? '',
    email: u?.email ?? '',
    role_ids: u ? u.roles.map((r) => r.id) : [],
    password: '',
  })
  open.value = true
  formRef.value?.clearValidate()
}

async function submit() {
  await formRef.value.validate()
  submitting.value = true
  try {
    if (editId.value) {
      await usersApi.update(editId.value, {
        full_name: f.full_name.trim(),
        dept: f.dept.trim() || null,
        phone: f.phone.trim() || null,
        email: f.email.trim() || null,
        role_ids: [...f.role_ids],
        primary_role_id: f.role_ids[0] ?? null,
      })
      message.success('已保存')
    } else {
      const res = await usersApi.create({
        username: f.username.trim(),
        full_name: f.full_name.trim(),
        dept: f.dept.trim() || null,
        phone: f.phone.trim() || null,
        email: f.email.trim() || null,
        role_ids: [...f.role_ids],
        primary_role_id: f.role_ids[0] ?? null,
        password: f.password.trim() || null,
      })
      if (res.initial_password) {
        Modal.info({
          title: `用户「${res.user.full_name}」已创建`,
          content: `初始密码：${res.initial_password}（请妥善保存并告知用户）`,
          okText: '知道了',
        })
      } else {
        message.success('用户已添加')
      }
    }
    open.value = false
    await loadUsers()
  } catch (e) {
    message.error(errMsg(e, '保存失败'))
  } finally {
    submitting.value = false
  }
}

async function toggleActive(u: UserOut, next: boolean) {
  const prev = u.is_active
  u.is_active = next
  try {
    const updated = next ? await usersApi.enable(u.id) : await usersApi.disable(u.id)
    Object.assign(u, updated)
    message.success(next ? '用户已启用' : '用户已停用')
  } catch (e) {
    u.is_active = prev
    message.error(errMsg(e, '状态变更失败'))
  }
}

function resetPwd(u: UserOut) {
  Modal.confirm({
    title: `重置「${u.full_name}」的密码？`,
    content: '重置后将生成新的临时密码，用户下次登录需修改密码。',
    okText: '重置',
    cancelText: '取消',
    async onOk() {
      try {
        const res = await usersApi.resetPassword(u.id)
        Modal.info({
          title: `「${u.full_name}」密码已重置`,
          content: `临时密码：${res.temp_password}`,
          okText: '知道了',
        })
      } catch (e) {
        message.error(errMsg(e, '重置密码失败'))
      }
    },
  })
}

function del(u: UserOut) {
  Modal.confirm({
    title: `删除用户「${u.full_name}」？`,
    okText: '删除',
    okType: 'danger',
    cancelText: '取消',
    async onOk() {
      try {
        await usersApi.delete(u.id)
        message.success('已删除')
        await loadUsers()
      } catch (e) {
        message.error(errMsg(e, '删除失败'))
      }
    },
  })
}

function onTableChange(pag: { current?: number }) {
  if (pag.current && pag.current !== page.value) {
    page.value = pag.current
    loadUsers()
  }
}

function resetFilters() {
  kw.value = ''
  roleFilter.value = undefined
  activeFilter.value = undefined
}
</script>
<template>
  <div class="pp-head">
    <div><h2>用户管理</h2><p>维护平台账号，为用户分配一个或多个角色</p></div>
    <div class="r" style="margin-left:auto"><a-button type="primary" @click="openModal()"><PlusOutlined />新增用户</a-button></div>
  </div>
  <section ref="host" class="pp-panel">
    <div class="pp-filter">
      <a-input v-model:value="kw" allow-clear placeholder="账号 / 姓名" style="width: 220px"><template #prefix><SearchOutlined /></template></a-input>
      <a-select v-model:value="roleFilter" allow-clear placeholder="角色" style="width: 150px" :options="ROLE_OPTS" />
      <a-select v-model:value="activeFilter" allow-clear placeholder="状态" style="width: 110px" :options="[{ value: true, label: '启用' }, { value: false, label: '停用' }]" />
      <a v-if="kw || roleFilter !== undefined || activeFilter !== undefined" class="reset" @click="resetFilters">重置</a>
      <span class="sum">共<b>{{ total }}</b>个用户</span>
    </div>
    <a-table
      :data-source="users"
      :columns="columns"
      :loading="loading"
      row-key="id"
      size="middle"
      class="pp-table"
      :pagination="{ current: page, total, pageSize, showSizeChanger: false, size: 'small' }"
      @change="onTableChange"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'name'">
          <div class="pp-cell"><b>{{ record.full_name }}</b><small>{{ record.username }}</small></div>
        </template>
        <template v-else-if="column.key === 'contact'">
          <div class="pp-cell"><span>{{ record.phone || '-' }}</span><small v-if="record.dept">{{ record.dept }}</small></div>
        </template>
        <template v-else-if="column.key === 'roles'">
          <a-tag v-for="r in record.roles" :key="r.id" color="cyan">{{ r.role_name }}</a-tag>
          <span v-if="!record.roles?.length" class="muted">-</span>
        </template>
        <template v-else-if="column.key === 'enabled'">
          <a-switch
            :checked="record.is_active"
            size="small"
            :disabled="record.username === 'admin'"
            @change="(v: any) => toggleActive(record as UserOut, Boolean(v))"
          />
          <span class="su-st">{{ record.is_active ? '启用' : '停用' }}</span>
        </template>
        <template v-else-if="column.key === 'last'">
          <span class="mono">{{ fmtTime(record.last_login_at) }}</span>
        </template>
        <template v-else-if="column.key === 'op'">
          <div class="pp-op">
            <a-button type="link" size="small" @click="openModal(record as UserOut)">编辑</a-button>
            <a-dropdown :trigger="['click']"><a-button type="text" size="small"><MoreOutlined /></a-button>
              <template #overlay><a-menu>
                <a-menu-item key="pwd" @click="resetPwd(record as UserOut)">重置密码</a-menu-item>
                <a-menu-item key="del" danger :disabled="record.username === 'admin'" @click="del(record as UserOut)">删除</a-menu-item>
              </a-menu></template>
            </a-dropdown>
          </div>
        </template>
      </template>
    </a-table>
  </section>
  <a-modal v-model:open="open" :title="editId ? '编辑用户' : '新增用户'" :width="520" :ok-text="editId ? '保存' : '添加'" :confirm-loading="submitting" @ok="submit">
    <a-form ref="formRef" :model="f" :rules="rules" layout="vertical" class="su-f">
      <div class="su-g">
        <a-form-item label="账号" name="username"><a-input v-model:value="f.username" :disabled="!!editId" placeholder="登录账号" /></a-form-item>
        <a-form-item label="姓名" name="full_name"><a-input v-model:value="f.full_name" placeholder="真实姓名" /></a-form-item>
      </div>
      <div class="su-g">
        <a-form-item label="部门"><a-input v-model:value="f.dept" placeholder="所属部门（选填）" /></a-form-item>
        <a-form-item label="手机号"><a-input v-model:value="f.phone" placeholder="手机号（选填）" /></a-form-item>
      </div>
      <a-form-item label="邮箱"><a-input v-model:value="f.email" placeholder="邮箱（选填）" /></a-form-item>
      <a-form-item label="角色" name="role_ids"><a-select v-model:value="f.role_ids" mode="multiple" placeholder="选择角色" :options="ROLE_OPTS" /></a-form-item>
      <a-form-item v-if="!editId" label="初始密码" style="margin-bottom:0"><a-input-password v-model:value="f.password" placeholder="留空则由系统自动生成临时密码" /></a-form-item>
    </a-form>
  </a-modal>
</template>
<style scoped>
.su-st { margin-left: 8px; color: var(--muted); }
.su-f { margin-top: 16px; }
.su-g { display: grid; grid-template-columns: 1fr 1fr; column-gap: 16px; }
</style>
