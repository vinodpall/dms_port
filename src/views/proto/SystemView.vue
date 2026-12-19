<script setup lang="ts">
/** 系统管理：用户、角色、权限配置、系统设置、审计日志 */
import { ref } from 'vue'
import { TeamOutlined, SafetyCertificateOutlined, KeyOutlined, SettingOutlined, FileTextOutlined } from '@ant-design/icons-vue'
import ModuleShell from '@/components/proto/ModuleShell.vue'
import SysUsers from './system/SysUsers.vue'
import SysRoles from './system/SysRoles.vue'
import SysPerms from './system/SysPerms.vue'
import SysSettings from './system/SysSettings.vue'
import SysAudit from './system/SysAudit.vue'

document.title = '系统管理 · 具身智能训练场'
const MENU = [
  { key: 'user', label: '用户管理', icon: TeamOutlined, group: '系统' },
  { key: 'role', label: '角色管理', icon: SafetyCertificateOutlined, group: '系统' },
  { key: 'perm', label: '权限配置', icon: KeyOutlined, group: '系统' },
  { key: 'setting', label: '系统设置', icon: SettingOutlined, group: '安全与审计' },
  { key: 'audit', label: '审计日志', icon: FileTextOutlined, group: '安全与审计' },
]
const tab = ref('setting')
const roleId = ref<number | null>(null)
const toPerm = (id: number) => { roleId.value = id; tab.value = 'perm' }
</script>
<template>
  <ModuleShell v-model:active="tab" title="系统管理" en="System Settings" :menu="MENU">
    <SysUsers v-if="tab === 'user'" />
    <SysRoles v-else-if="tab === 'role'" @perm="toPerm" />
    <SysPerms v-else-if="tab === 'perm'" v-model:role="roleId" />
    <SysSettings v-else-if="tab === 'setting'" />
    <SysAudit v-else />
  </ModuleShell>
</template>
