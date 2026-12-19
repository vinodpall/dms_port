import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { ROLES, type RoleKey } from '@/constants'
import { authApi, type LoginOut, type MeOut, type MeUser, type RoleBrief, type UserBrief } from '@/api/auth'
import { ApiError, PROFILE_KEY, getToken, removeToken, setToken } from '@/api/client'
import { wsClient } from '@/api/ws'
import { lsGet, lsSet } from '@/utils'

interface StoredProfile {
  user: UserBrief
  role: RoleBrief
  roles: RoleBrief[]
  pages: string[]
  actions: string[]
  is_all?: boolean
  must_reset_pwd?: boolean
}

function loadProfile(): StoredProfile | null {
  const raw = lsGet(PROFILE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as StoredProfile
  } catch {
    return null
  }
}

function mapRoleKey(code?: string | null): RoleKey {
  if (!code) return 'admin'
  const c = code.toLowerCase()
  if (c === 'admin' || c === 'super_admin' || c === 'sys_admin') return 'admin'
  if (c in ROLES) return c as RoleKey
  return 'admin'
}

export const useSession = defineStore('session', () => {
  const cached = getToken() ? loadProfile() : null
  const profile = ref<StoredProfile | null>(cached)
  const authed = ref<boolean>(!!getToken())
  const role = ref<RoleKey>(mapRoleKey(cached?.role?.code))
  const mustResetPwd = ref<boolean>(!!cached?.must_reset_pwd)

  const dark = ref(lsGet('dms_port_theme') !== 'light')
  function toggleTheme() {
    dark.value = !dark.value
    lsSet('dms_port_theme', dark.value ? 'dark' : 'light')
  }
  const info = computed(() => {
    const p = profile.value
    if (p?.user) {
      const user = p.user.full_name || p.user.username
      const name = p.role?.name || ROLES[role.value].name
      return { name, user, init: user.slice(0, 1) || '用' }
    }
    return ROLES[role.value]
  })

  const user = computed(() => profile.value?.user ?? null)
  const roles = computed(() => profile.value?.roles ?? [])
  const pages = computed(() => profile.value?.pages ?? [])
  const actions = computed(() => profile.value?.actions ?? [])

  watch(dark, (enabled) => {
    document.documentElement.setAttribute('data-theme', enabled ? 'dark' : 'light')
    document.documentElement.setAttribute('data-skin', 'cyber')
  }, { immediate: true })

  const can = (permission: string) => authed.value && !mustResetPwd.value && actions.value.includes(permission)
  const hasPage = (page: string) => pages.value.includes(page)

  function applyAuth(data: Pick<LoginOut | MeOut, 'user' | 'role' | 'roles' | 'pages' | 'actions'> & { is_all?: boolean; must_reset_pwd?: boolean }) {
    const mustReset = 'must_reset_pwd' in data && data.must_reset_pwd !== undefined
      ? !!data.must_reset_pwd
      : !!(data.user as Partial<MeUser>).must_reset_pwd
    const next: StoredProfile = {
      user: data.user,
      role: data.role,
      roles: data.roles ?? [],
      pages: data.pages ?? [],
      actions: data.actions ?? [],
      is_all: data.is_all,
      must_reset_pwd: mustReset,
    }
    profile.value = next
    role.value = mapRoleKey(data.role?.code)
    mustResetPwd.value = mustReset
    authed.value = true
    lsSet(PROFILE_KEY, JSON.stringify(next))
  }

  function clearMustResetPwd() {
    mustResetPwd.value = false
    if (profile.value) {
      const next = { ...profile.value, must_reset_pwd: false }
      profile.value = next
      lsSet(PROFILE_KEY, JSON.stringify(next))
    }
  }

  async function login(u: string, pwd: string, remember: boolean): Promise<string | null> {
    try {
      const res = await authApi.login({ username: u.trim(), password: pwd, remember })
      setToken(res.access_token, remember)
      applyAuth(res)
      return null
    } catch (e) {
      if (e instanceof ApiError) return e.message
      return '登录失败，请稍后重试'
    }
  }

  async function refreshMe(): Promise<boolean> {
    if (!getToken()) {
      authed.value = false
      profile.value = null
      mustResetPwd.value = false
      return false
    }
    try {
      const me = await authApi.me()
      applyAuth(me)
      return true
    } catch {
      return false
    }
  }

  function clearSession() {
    wsClient.disconnect()
    authed.value = false
    profile.value = null
    mustResetPwd.value = false
    removeToken()
    lsSet('portal-auth', '')
  }

  function logout() {
    if (getToken()) {
      authApi.logout().catch(() => {})
    }
    clearSession()
  }

  return { can, hasPage, role, authed, mustResetPwd, user, roles, pages, actions, login, logout, clearSession, refreshMe, clearMustResetPwd, dark, toggleTheme, info }
})
