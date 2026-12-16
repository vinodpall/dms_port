<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { message, type FormInstance } from 'ant-design-vue'
import { authApi, ApiError } from '@/api'
import { useSession } from '@/stores/session'

const session = useSession()
const router = useRouter()

const open = ref(false)
const forced = ref(false)
const submitting = ref(false)
const formRef = ref<FormInstance>()

const form = reactive({
  old_password: '',
  new_password: '',
  confirm_password: '',
})

const visible = computed({
  get: () => open.value || (session.authed && session.mustResetPwd),
  set: (v: boolean) => {
    if (!v && isForced.value) return
    open.value = v
  },
})

const isForced = computed(() => forced.value || (session.authed && session.mustResetPwd))

function resetForm() {
  form.old_password = ''
  form.new_password = ''
  form.confirm_password = ''
  formRef.value?.clearValidate()
}

watch(
  () => session.mustResetPwd && session.authed,
  (need) => {
    if (need) {
      forced.value = true
      open.value = true
    } else if (forced.value) {
      forced.value = false
      open.value = false
      resetForm()
    }
  },
  { immediate: true },
)

const onMustReset = () => {
  if (!session.authed) return
  forced.value = true
  open.value = true
}

const onOpenManual = () => {
  if (!session.authed) return
  forced.value = false
  resetForm()
  open.value = true
}

onMounted(() => {
  window.addEventListener('dms:must-reset-pwd', onMustReset)
  window.addEventListener('dms:open-pwd', onOpenManual)
})

onBeforeUnmount(() => {
  window.removeEventListener('dms:must-reset-pwd', onMustReset)
  window.removeEventListener('dms:open-pwd', onOpenManual)
})

async function handleOk() {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  submitting.value = true
  try {
    await authApi.changePassword({
      old_password: form.old_password,
      new_password: form.new_password,
    })
    session.clearMustResetPwd()
    forced.value = false
    open.value = false
    resetForm()
    message.success('密码修改成功')
    await session.refreshMe()
  } catch (e) {
    message.error(e instanceof ApiError ? e.message : '修改密码失败')
  } finally {
    submitting.value = false
  }
}

function handleLogout() {
  forced.value = false
  open.value = false
  resetForm()
  session.logout()
  router.replace({ name: 'login' })
}

const confirmRules = [
  { required: true, message: '请再次输入新密码' },
  {
    validator: (_: unknown, val: string) =>
      val === form.new_password ? Promise.resolve() : Promise.reject('两次输入的新密码不一致'),
  },
]
</script>

<template>
  <a-modal
    v-model:open="visible"
    :title="isForced ? '首次登录请修改临时密码' : '修改密码'"
    :width="440"
    :closable="!isForced"
    :mask-closable="!isForced"
    :keyboard="!isForced"
  >
    <a-alert
      v-if="isForced"
      type="warning"
      show-icon
      style="margin: 8px 0 16px"
      message="您当前使用的是临时或初始密码，请先设置新密码后再继续操作。"
    />
    <a-form ref="formRef" :model="form" layout="vertical" style="margin-top: 12px">
      <a-form-item
        label="原密码"
        name="old_password"
        :rules="[{ required: true, message: '请输入原密码' }]"
      >
        <a-input-password v-model:value="form.old_password" placeholder="请输入当前密码" autocomplete="current-password" />
      </a-form-item>
      <a-form-item
        label="新密码"
        name="new_password"
        :rules="[
          { required: true, message: '请输入新密码' },
          { min: 6, max: 128, message: '密码长度需在 6 ~ 128 个字符之间' },
        ]"
      >
        <a-input-password v-model:value="form.new_password" placeholder="请输入新密码（至少 6 位）" autocomplete="new-password" />
      </a-form-item>
      <a-form-item
        label="确认新密码"
        name="confirm_password"
        style="margin-bottom: 0"
        :rules="confirmRules"
      >
        <a-input-password v-model:value="form.confirm_password" placeholder="请再次输入新密码" autocomplete="new-password" @press-enter="handleOk" />
      </a-form-item>
    </a-form>
    <template #footer>
      <a-button v-if="isForced" danger @click="handleLogout">退出登录</a-button>
      <a-button v-else @click="visible = false">取消</a-button>
      <a-button type="primary" :loading="submitting" @click="handleOk">确认修改</a-button>
    </template>
  </a-modal>
</template>
