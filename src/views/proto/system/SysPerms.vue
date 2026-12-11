<script setup lang="ts">
/** 权限配置：左侧角色，右侧按模块分栏的页面/按钮权限（对接 /api/v1/roles/permissions） */
import { computed, onMounted, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { rolesApi, type PermissionGroup, type RoleDetail, type RoleListItem } from '@/api/roles'
import { ApiError } from '@/api/client'

const roleId = defineModel<number | null>('role', { required: true })

const loading = ref(false)
const saving = ref(false)
const roles = ref<RoleListItem[]>([])
const groups = ref<PermissionGroup[]>([])
const curDetail = ref<RoleDetail | null>(null)
const draft = ref<Set<string>>(new Set())

const MODULE_LABELS: Record<string, string> = {
  device: '机器人设备管理',
  devices: '机器人设备管理',
  biz: '机器人业务管理',
  scene: '场景管理',
  scenes: '场景管理',
  collect: '数据采集',
  sim: '机器人仿真',
  system: '系统管理',
  audit: '审计日志',
  users: '用户管理',
  roles: '角色管理',
}

function modTitle(m: string) {
  return MODULE_LABELS[m] ?? m
}

function errMsg(e: unknown, fallback = '操作失败') {
  return e instanceof ApiError ? e.message : (e as Error)?.message || fallback
}

// Group PermissionGroup[] by top-level module
const moduleKeys = computed(() => {
  const seen: string[] = []
  for (const g of groups.value) {
    if (!seen.includes(g.module)) seen.push(g.module)
  }
  return seen
})

const activeMod = ref('')
watch(moduleKeys, (keys) => {
  if (keys.length && !keys.includes(activeMod.value)) {
    activeMod.value = keys[0]
  }
}, { immediate: true })

const groupsByMod = computed(() => {
  const map: Record<string, PermissionGroup[]> = {}
  for (const g of groups.value) {
    ;(map[g.module] ??= []).push(g)
  }
  return map
})

const curGroups = computed(() => groupsByMod.value[activeMod.value] ?? [])

function codesOfGroup(g: PermissionGroup): string[] {
  const out: string[] = []
  if (g.page) out.push(g.page.perm_code)
  for (const a of g.actions) out.push(a.perm_code)
  return out
}

function codesOfMod(m: string): string[] {
  return (groupsByMod.value[m] ?? []).flatMap(codesOfGroup)
}

const allCodes = computed(() => groups.value.flatMap(codesOfGroup))

const curListItem = computed(() => roles.value.find((r) => r.id === roleId.value) ?? roles.value[0] ?? null)
const locked = computed(() => !!(curDetail.value?.is_all || curListItem.value?.is_all))

const dirty = computed(() => {
  if (!curDetail.value || locked.value) return false
  const orig = curDetail.value.permission_codes ?? []
  return draft.value.size !== orig.length || orig.some((p) => !draft.value.has(p))
})

function statCodes(codes: string[]) {
  if (locked.value) return { n: codes.length, all: codes.length, on: codes.length > 0, half: false }
  const n = codes.filter((c) => draft.value.has(c)).length
  return { n, all: codes.length, on: n === codes.length && n > 0, half: n > 0 && n < codes.length }
}

function toggleCodes(codes: string[], v: boolean) {
  const s = new Set(draft.value)
  codes.forEach((c) => (v ? s.add(c) : s.delete(c)))
  draft.value = s
}

function togglePage(g: PermissionGroup, v: boolean) {
  const s = new Set(draft.value)
  if (!v) {
    codesOfGroup(g).forEach((c) => s.delete(c))
  } else if (g.page) {
    s.add(g.page.perm_code)
  } else {
    codesOfGroup(g).forEach((c) => s.add(c))
  }
  draft.value = s
}

function toggleAction(g: PermissionGroup, code: string, v: boolean) {
  const s = new Set(draft.value)
  if (v) {
    s.add(code)
    if (g.page) s.add(g.page.perm_code)
  } else {
    s.delete(code)
  }
  draft.value = s
}

async function loadRoleDetail(id: number) {
  loading.value = true
  try {
    const detail = await rolesApi.get(id)
    curDetail.value = detail
    draft.value = new Set(detail.is_all ? allCodes.value : (detail.permission_codes ?? []))
  } catch (e) {
    message.error(errMsg(e, '加载角色权限失败'))
  } finally {
    loading.value = false
  }
}

async function init() {
  loading.value = true
  try {
    const [rList, pGroups] = await Promise.all([rolesApi.list(), rolesApi.getPermissions()])
    roles.value = rList
    groups.value = pGroups
    const targetId = roleId.value && rList.some((r) => r.id === roleId.value) ? roleId.value : rList[0]?.id ?? null
    roleId.value = targetId
    if (targetId !== null) {
      await loadRoleDetail(targetId)
    }
  } catch (e) {
    message.error(errMsg(e, '加载权限配置失败'))
  } finally {
    loading.value = false
  }
}

watch(roleId, (id) => {
  if (id !== null && roles.value.length && curDetail.value?.id !== id) {
    loadRoleDetail(id)
  }
})

onMounted(init)

function resetDraft() {
  if (!curDetail.value) return
  draft.value = new Set(curDetail.value.is_all ? allCodes.value : (curDetail.value.permission_codes ?? []))
}

async function save() {
  if (!curDetail.value || locked.value) return
  saving.value = true
  try {
    const updated = await rolesApi.update(curDetail.value.id, {
      permission_codes: [...draft.value],
      version: curDetail.value.version,
    })
    curDetail.value = updated
    draft.value = new Set(updated.permission_codes ?? [])
    const idx = roles.value.findIndex((r) => r.id === updated.id)
    if (idx >= 0) {
      roles.value[idx] = { ...roles.value[idx], page_count: updated.page_count, action_count: updated.action_count, version: updated.version }
    }
    message.success(`已保存「${updated.role_name}」的权限`)
  } catch (e) {
    message.error(errMsg(e, '保存权限失败'))
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <div class="pp-head">
    <div><h2>权限配置</h2><p>按模块、页面与操作按钮逐级勾选权限；勾选操作会自动勾选所在页面权限，取消页面权限即清空该页所有操作</p></div>
    <div class="r" style="margin-left:auto; display:flex; gap:8px">
      <a-button :disabled="!dirty" @click="resetDraft">还原</a-button>
      <a-button type="primary" :loading="saving" :disabled="!dirty || locked" @click="save">保存</a-button>
    </div>
  </div>
  <a-spin :spinning="loading">
    <div class="sp">
      <section class="pp-panel sp-roles">
        <div class="sp-t">角色</div>
        <div class="sp-list">
          <div v-for="r in roles" :key="r.id" class="sp-role" :class="{ on: r.id === roleId }" @click="roleId = r.id">
            <b>{{ r.role_name }}<a-tag v-if="r.is_builtin" style="margin-left:6px" size="small">内置</a-tag></b>
            <small>{{ r.member_count }} 人 · {{ r.is_all ? '全部权限' : `${r.page_count} 页 / ${r.action_count} 操作` }}</small>
          </div>
          <div v-if="!roles.length" class="muted" style="padding:12px">暂无角色</div>
        </div>
      </section>
      <section class="pp-panel sp-main">
        <div class="sp-mods">
          <div v-for="m in moduleKeys" :key="m" class="sp-mod" :class="{ on: m === activeMod }" @click="activeMod = m">
            <a-checkbox
              :checked="statCodes(codesOfMod(m)).on"
              :indeterminate="statCodes(codesOfMod(m)).half"
              :disabled="locked"
              @click.stop
              @change="(e: any) => toggleCodes(codesOfMod(m), e.target.checked)"
            />
            <span>{{ modTitle(m) }}</span>
            <em>{{ statCodes(codesOfMod(m)).n }}/{{ statCodes(codesOfMod(m)).all }}</em>
          </div>
        </div>
        <div v-if="locked" class="sp-tip">内置管理员角色默认拥有全部权限，不可修改</div>
        <div class="sp-body">
          <div v-for="(g, idx) in curGroups" :key="(g.page?.perm_code ?? g.module) + idx" class="sp-menu">
            <div class="sp-mh">
              <a-checkbox
                :checked="statCodes(codesOfGroup(g)).on"
                :indeterminate="statCodes(codesOfGroup(g)).half"
                :disabled="locked"
                @change="(e: any) => toggleCodes(codesOfGroup(g), e.target.checked)"
              >
                <b>{{ g.page?.perm_name ?? modTitle(g.module) }}</b>
              </a-checkbox>
              <em class="mono">{{ statCodes(codesOfGroup(g)).n }}/{{ statCodes(codesOfGroup(g)).all }}</em>
            </div>
            <div class="sp-row">
              <a-checkbox
                v-if="g.page"
                :checked="locked || draft.has(g.page.perm_code)"
                :disabled="locked"
                @change="(e: any) => togglePage(g, e.target.checked)"
              >
                访问页面
              </a-checkbox>
              <span v-else class="muted">操作权限</span>
              <div class="sp-btns">
                <a-checkbox
                  v-for="a in g.actions"
                  :key="a.perm_code"
                  :checked="locked || draft.has(a.perm_code)"
                  :disabled="locked"
                  @change="(e: any) => toggleAction(g, a.perm_code, e.target.checked)"
                >
                  {{ a.perm_name }}
                </a-checkbox>
                <span v-if="!g.actions.length" class="muted" style="font-size:12px">无子操作项</span>
              </div>
            </div>
          </div>
          <div v-if="!curGroups.length" class="muted" style="padding:24px;text-align:center">暂无权限项</div>
        </div>
      </section>
    </div>
  </a-spin>
</template>
<style scoped>
.sp { height: calc(100vh - 190px); min-height: 0; display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 16px; }
.sp > .pp-panel { min-height: 0; display: flex; flex-direction: column; }
.sp-t { padding: 4px 4px 12px; font-weight: 500; color: var(--title); }
.sp-list { flex: 1; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
.sp-role { padding: 10px 12px; border: 1px solid transparent; border-radius: 8px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; transition: all .2s; }
.sp-role small { color: var(--muted); font-size: 12px; }
.sp-role:hover { background: rgba(46,211,230,.05); }
.sp-role.on { border-color: rgba(46,211,230,.45); background: rgba(46,211,230,.1); }
.sp-role.on b { color: var(--cyan, #2ED3E6); }
.sp-mods { display: flex; gap: 8px; padding-bottom: 14px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
.sp-mod { display: flex; align-items: center; gap: 8px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 8px; cursor: pointer; transition: all .2s; }
.sp-mod em { font-style: normal; font-size: 12px; color: var(--muted); font-family: var(--mono); }
.sp-mod.on { border-color: rgba(46,211,230,.6); background: rgba(46,211,230,.1); color: var(--title); }
.sp-tip { margin-top: 12px; color: var(--muted); font-size: 12px; }
.sp-body { flex: 1; overflow: auto; margin-top: 6px; }
.sp-menu { margin-top: 14px; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.sp-mh { display: flex; align-items: center; padding: 10px 14px; background: rgba(46,211,230,.06); border-bottom: 1px solid var(--line); }
.sp-mh b { color: var(--title); font-weight: 500; } .sp-mh em { margin-left: auto; font-style: normal; font-size: 12px; color: var(--muted); }
.sp-row { display: grid; grid-template-columns: 160px minmax(0, 1fr); align-items: start; gap: 16px; padding: 12px 14px 12px 24px; border-bottom: 1px dashed var(--line); }
.sp-row:last-child { border-bottom: 0; }
.sp-btns { display: flex; flex-wrap: wrap; gap: 10px 4px; }
.sp-btns :deep(.ant-checkbox-wrapper) { min-width: 132px; margin-inline-start: 0; }
</style>
