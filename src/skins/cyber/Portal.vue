<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ArrowRightOutlined, KeyOutlined, LoadingOutlined, LockOutlined, LogoutOutlined } from '@ant-design/icons-vue'
import BrandMark from '@/components/BrandMark.vue'
import ThemeSwitch from '@/components/ThemeSwitch.vue'
import { MODULES, PLATFORM, type ModuleDef } from '@/constants'
import { usePortal } from '@/composables/entry'
import { prefetchModules, routeLoading } from '@/router'
import ModuleArt from './ModuleArt.vue'

const { session, ok, enter, logout } = usePortal()
const pending = ref('')
const openPwd = () => window.dispatchEvent(new CustomEvent('dms:open-pwd'))
function go(module: ModuleDef) {
  if (routeLoading.value) return
  pending.value = module.key
  enter(module)
}
onMounted(prefetchModules)
</script>

<template>
  <div class="portal">
    <header>
      <BrandMark /><b>{{ PLATFORM.name }}</b>
      <div class="tools">
        <ThemeSwitch />
        <a-dropdown placement="bottomRight" :trigger="['click']">
          <button class="account" aria-label="用户菜单">
            <span>{{ session.info.init }}</span><strong>{{ session.info.user }}</strong>
          </button>
          <template #overlay>
            <a-menu>
              <a-menu-item key="pwd" @click="openPwd"><KeyOutlined />修改密码</a-menu-item>
              <a-menu-item key="out" danger @click="logout"><LogoutOutlined />退出登录</a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
    </header>
    <main>
      <h1>选择模块</h1>
      <nav aria-label="平台模块">
        <button v-for="m in MODULES" :key="m.key" type="button" class="module"
          :disabled="!ok(m)" :aria-busy="routeLoading && pending === m.key"
          :title="ok(m) ? m.title : '当前账号无访问权限'" @click="go(m)">
          <ModuleArt :kind="m.key" />
          <span class="label">
            {{ m.title }}
            <LockOutlined v-if="!ok(m)" aria-label="无权限" />
            <LoadingOutlined v-else-if="routeLoading && pending === m.key" aria-label="加载中" />
            <ArrowRightOutlined v-else />
          </span>
        </button>
        <RouterLink class="module" to="/m/system">
          <ModuleArt kind="system" />
          <span class="label">系统设置<ArrowRightOutlined /></span>
        </RouterLink>
      </nav>
    </main>
  </div>
</template>

<style scoped>
.portal {
  min-height: 100dvh; display: flex; flex-direction: column; color: var(--text);
  background: radial-gradient(ellipse at 50% 40%, var(--bg-hi), var(--bg) 74%);
}
header, .tools, .account, .label { display: flex; align-items: center; }
header { gap: 12px; padding: 16px clamp(20px, 4vw, 80px); border-bottom: 1px solid var(--line); }
header b { font: 600 19px var(--font-brand); letter-spacing: .06em; }
.tools { margin-left: auto; gap: 10px; }
.account { gap: 10px; background: none; border: 0; border-left: 1px solid var(--line-strong); padding: 0 0 0 22px; }
.account span { display: grid; place-items: center; width: 32px; height: 32px; background: var(--accent-solid); border-radius: 7px; color: #fff; }
.account strong { font-weight: 500; max-width: 12em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
main { width: min(92vw, 1600px); margin: auto; padding: 64px 0 min(16vh,150px); }
h1 { margin: 0 0 clamp(24px, 4vh, 40px); font-size: clamp(24px, 2vw, 32px); font-weight: 600; letter-spacing: .04em; }
nav { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: clamp(12px, 1.3vw, 24px); }
.module {
  display: flex; flex-direction: column; align-items: stretch; padding: 0; min-width: 0;
  text-decoration: none; text-align: left; border-radius: 14px; overflow: hidden; color: var(--title); background: var(--surface);
  border: 1px solid var(--line-strong); box-shadow: 0 8px 28px rgba(5,23,43,.07);
  transition: border-color .2s, transform .2s, box-shadow .2s;
}
.module:not(:disabled):is(:hover,:focus-visible) { transform: translateY(-5px); border-color: var(--accent); box-shadow: 0 14px 30px rgba(5,23,43,.16); }
.module:disabled { opacity: .54; filter: grayscale(.55); cursor: not-allowed; }
.label { gap: 6px; justify-content: space-between; margin: 0 9%; padding: 10% 0; border-top: 1px solid var(--line); font-size: clamp(15px,1.25vw,20px); font-weight: 500; }
.label .anticon { color: var(--muted); font-size: 17px; transition: transform .2s; }
.module:not(:disabled):is(:hover,:focus-visible) .label .anticon { color: var(--accent); transform: translateX(3px); }
@media (max-width: 1239px) {
  main { width: min(92vw, clamp(600px, 90vh, 840px)); padding-block: 24px; }
  nav { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  h1 { margin-bottom: 20px; }
}
@media (max-width: 660px) {
  header { padding: 14px; gap: 8px; }
  header b { font-size: 16px; letter-spacing: 0; }
  header > svg { width: 28px; }
  .tools { gap: 2px; }
  .account strong { display: none; }
  .account { padding-left: 8px; }
  main { padding-block: 24px; }
  nav { display: flex; flex-direction: column; }
  .module { flex-direction: row; align-items: center; }
  .label { flex: 1; margin: 0 18px 0 8px; padding: 0; border: 0; font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) { .module, .label .anticon { transition: none; } }
</style>
