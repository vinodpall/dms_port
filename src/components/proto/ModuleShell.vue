<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { AppstoreOutlined, LogoutOutlined, BellOutlined, MenuFoldOutlined, MenuUnfoldOutlined, KeyOutlined } from '@ant-design/icons-vue'
import BrandMark from '@/components/BrandMark.vue'
import AppIcon from '@/components/AppIcon.vue'
import { PLATFORM } from '@/constants'
import { useClock } from '@/composables/entry'
import { useSession } from '@/stores/session'
import { authApi, wsClient, type NotificationOut } from '@/api'
import ThemeSwitch from '@/components/ThemeSwitch.vue'
import QuickJump from './QuickJump.vue'

export interface ShellNotice { id: string | number; level: 'crit' | 'warn' | 'info'; title: string; desc: string; time: string; read?: boolean; link?: string | null }
export interface ShellMenu { key: string; label: string; icon?: unknown; group?: string; badge?: number; soft?: boolean }
const props = withDefaults(defineProps<{ title: string; en: string; customSearch?: boolean; menu?: ShellMenu[]; active?: string; flush?: boolean; noBell?: boolean; notices?: ShellNotice[] }>(), { menu: () => [], active: '', flush: false, noBell: false, notices: undefined })
const emit = defineEmits<{ 'update:active': [string] }>()
const router = useRouter()
const session = useSession()
const { time } = useClock()
const current = computed(() => props.menu.find(item => item.key === props.active))
const selected = computed(() => [props.active])
const groups = computed(() => {
  const out: { g: string; items: ShellMenu[] }[] = []
  for (const m of props.menu) {
    const g = m.group ?? ''
    let last = out[out.length - 1]
    if (!last || last.g !== g) { last = { g, items: [] }; out.push(last) }
    last.items.push(m)
  }
  return out
})
/** 侧栏收缩（仅图标 + 悬浮提示），记忆在本地 */
const collapsed = ref(localStorage.getItem('pp-side-collapsed') === '1')
watch(collapsed, (v) => { localStorage.setItem('pp-side-collapsed', v ? '1' : '0'); setTimeout(() => window.dispatchEvent(new Event('resize')), 220) })

function mapNoticeLevel(category?: string): ShellNotice['level'] {
  const c = (category || '').toLowerCase()
  if (c.includes('alarm') || c.includes('fault') || c.includes('crit') || c.includes('error')) return 'crit'
  if (c.includes('warn') || c.includes('offline')) return 'warn'
  return 'info'
}

function fmtNoticeTime(iso?: string): string {
  if (!iso) return ''
  return iso.replace('T', ' ').slice(5, 16)
}

function mapNotice(n: NotificationOut): ShellNotice {
  return {
    id: n.id,
    level: mapNoticeLevel(n.category),
    title: n.title,
    desc: n.content || n.category || '系统通知',
    time: fmtNoticeTime(n.created_at),
    read: n.is_read,
    link: n.link,
  }
}

const list = ref<ShellNotice[]>(props.notices ? props.notices.map((n) => ({ ...n })) : [])
watch(() => props.notices, (v) => { if (v) list.value = v.map((n) => ({ ...n })) })
const unread = computed(() => list.value.filter((n) => !n.read).length)
const bellOpen = ref(false)
let unsubAlerts: (() => void) | null = null

async function loadNotices() {
  if (props.notices || props.noBell || !session.authed) return
  try {
    const page = await authApi.getNotifications({ size: 20, sort: '-created_at' })
    list.value = (page.items ?? []).map(mapNotice)
  } catch { /* ignore */ }
}

watch(bellOpen, (open) => {
  if (open && !props.notices) loadNotices()
})

onMounted(() => {
  if (!props.notices && !props.noBell && session.authed) {
    loadNotices()
    unsubAlerts = wsClient.subscribe('alerts', () => {
      loadNotices()
    })
  }
})

onBeforeUnmount(() => {
  unsubAlerts?.()
  unsubAlerts = null
})

async function markRead(a: ShellNotice) {
  const wasUnread = !a.read
  a.read = true
  if (!props.notices && typeof a.id === 'number' && wasUnread) {
    authApi.readNotifications({ ids: [a.id] }).catch(() => {})
  }
}

async function readAll() {
  list.value.forEach((n) => (n.read = true))
  if (!props.notices) {
    authApi.readNotifications({ all: true }).catch(() => {})
  }
}

const openPwdModal = () => { window.dispatchEvent(new CustomEvent('dms:open-pwd')) }
const logout = () => { session.logout(); router.replace({ name: 'login' }) }
</script>

<template>
  <div class="pp">
    <header class="pp-top">
      <button type="button" class="pp-brand" aria-label="返回模块选择" @click="router.push('/portal')">
        <BrandMark /><b>{{ PLATFORM.name }}</b>
      </button>
      <nav class="pp-crumb" aria-label="当前位置">
        <span>{{ title }}</span>
        <template v-if="current">
          <span class="pp-crumb-sep">/</span>
          <span class="pp-crumb-cur" aria-current="page">{{ current.label }}</span>
        </template>
      </nav>
      <div class="pp-top-r">
        <slot name="extra" />
        <QuickJump v-if="!customSearch && menu.length" :items="menu" @select="emit('update:active', $event)" />
        <ThemeSwitch />
        <a-popover v-if="!noBell" v-model:open="bellOpen" trigger="click" placement="bottomRight" :arrow="false" overlay-class-name="plain-pop">
          <template #content>
            <div style="width:360px;max-width:92vw">
              <div class="pop-head"><span>通知</span><button type="button" class="btn ghost sm" @click="readAll">全部标为已读</button></div>
              <div style="max-height:380px;overflow:auto">
                <button v-for="a in list" :key="a.id" type="button" class="notif menu-item" :class="{ unread: !a.read }" style="align-items:flex-start" @click="markRead(a)">
                  <span class="alert-ico" :class="a.level"><AppIcon :name="a.level === 'info' ? 'info' : 'alert'" size="sm" /></span>
                  <span style="flex:1;min-width:0"><p>{{ a.title }}</p><small>{{ a.desc }}<template v-if="a.time"> · {{ a.time }}</template></small></span>
                </button>
                <div v-if="!list.length" class="notif" style="justify-content:center;color:var(--faint)">暂无通知</div>
              </div>
            </div>
          </template>
          <a-badge :count="unread" size="small" :offset="[-6, 6]"><a-button type="text" class="pp-ico" :aria-label="`通知，${unread} 条未读`"><BellOutlined /></a-button></a-badge>
        </a-popover>
        <span v-if="active === 'wall'" class="pp-clock">{{ time }}</span>
        <a-dropdown placement="bottomRight">
          <button type="button" class="pp-user" aria-label="用户菜单">
            <span class="av">{{ session.info.init }}</span>
            <span class="pp-user-info">{{ session.info.user }}<small v-if="session.info.name !== session.info.user">{{ session.info.name }}</small></span>
          </button>
          <template #overlay>
            <a-menu>
              <a-menu-item key="portal" @click="router.push('/portal')"><AppstoreOutlined /> 模块导航</a-menu-item>
              <a-menu-item key="pwd" @click="openPwdModal"><KeyOutlined /> 修改密码</a-menu-item>
              <a-menu-item key="out" danger @click="logout"><LogoutOutlined /> 退出登录</a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
    </header>
    <div class="pp-body">
      <aside v-if="menu.length" class="pp-side" :class="{ folded: collapsed }">
        <a-menu mode="inline" :inline-collapsed="collapsed" :selected-keys="selected" class="pp-menu" @click="(e: any) => emit('update:active', String(e.key))">
          <template v-for="(g, gi) in groups" :key="gi">
            <a-menu-item-group v-if="g.g" :title="g.g">
              <a-menu-item v-for="m in g.items" :key="m.key"><template #icon><component :is="m.icon" /></template><span class="pp-menu-name">{{ m.label }}</span><span v-if="m.badge" class="pp-mbadge" :class="{ soft: m.soft }">{{ m.badge }}</span></a-menu-item>
            </a-menu-item-group>
            <template v-else>
              <a-menu-item v-for="m in g.items" :key="m.key"><template #icon><component :is="m.icon" /></template><span class="pp-menu-name">{{ m.label }}</span><span v-if="m.badge" class="pp-mbadge" :class="{ soft: m.soft }">{{ m.badge }}</span></a-menu-item>
            </template>
          </template>
        </a-menu>
        <a-tooltip :title="collapsed ? '展开菜单' : ''" placement="right"><button type="button" class="pp-side-foot pp-fold" @click="collapsed = !collapsed"><MenuUnfoldOutlined v-if="collapsed" /><template v-else><MenuFoldOutlined /><span>收起菜单</span></template></button></a-tooltip>
      </aside>
      <main class="pp-main" :class="{ flush }"><slot /></main>
    </div>
  </div>
</template>
