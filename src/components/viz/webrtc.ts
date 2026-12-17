import { onBeforeUnmount, ref } from 'vue'
import { getToken } from '@/api/client'

// 仅向平台发送登录凭据，Location 可能是相对路径。
function platformUrl(path: string, base?: string) {
  const api = new URL(import.meta.env.VITE_API_BASE || '/', location.origin)
  const url = new URL(path, base || api)
  if (url.origin !== api.origin) throw new Error('播放地址不属于当前平台')
  return url.href
}

function gatherIce(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === 'complete') return
  return new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer)
      pc.onicegatheringstatechange = null
      resolve()
    }
    const timer = setTimeout(finish, 2000)
    pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') finish() }
  })
}

export function useWebRtc() {
  const status = ref<'idle' | 'connecting' | 'playing' | 'retrying' | 'failed'>('idle')
  const error = ref('')
  const retries = ref(0)
  let timer: ReturnType<typeof setTimeout>
  let dispose: (() => void) | undefined

  function stop() {
    clearTimeout(timer)
    dispose?.()
    dispose = undefined
    status.value = 'idle'
  }

  async function connect(url: string, el: HTMLVideoElement) {
    const token = getToken()
    if (!token || !url) {
      status.value = 'failed'
      error.value = '缺少播放地址或登录信息'
      return
    }
    const headers = { Authorization: 'Bearer ' + token }
    let session = ''
    let active = true
    let pc: RTCPeerConnection | undefined
    const release = () => {
      if (session) void fetch(session, { method: 'DELETE', headers, keepalive: true }).catch(() => {})
      session = ''
    }
    dispose = () => {
      active = false
      pc?.close()
      el.srcObject = null
      release()
    }
    const fail = (reason: string, retry = true) => {
      if (!active) return
      stop()
      error.value = reason
      if (!retry || retries.value >= 6) { status.value = 'failed'; return }
      status.value = 'retrying'
      timer = setTimeout(() => connect(url, el), Math.min(2000 * 1.5 ** retries.value++, 15000))
    }
    try {
      const endpoint = platformUrl(url)
      const peer = pc = new RTCPeerConnection()
      peer.addTransceiver('video', { direction: 'recvonly' })
      peer.addTransceiver('audio', { direction: 'recvonly' })
      peer.ontrack = e => {
        if (active && e.track.kind === 'video') {
          el.srcObject = e.streams[0] ?? new MediaStream([e.track])
          void el.play().catch(() => {})
        }
      }
      peer.oniceconnectionstatechange = () => {
        if (['failed', 'disconnected'].includes(peer.iceConnectionState)) fail('视频连接中断')
      }
      await peer.setLocalDescription(await peer.createOffer())
      await gatherIce(peer)
      if (!active) return
      const res = await fetch(endpoint, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/sdp' },
        body: peer.localDescription!.sdp, signal: AbortSignal.timeout(15000),
      })
      if (res.status !== 201) {
        const data = await res.json().catch(() => ({}))
        fail(data.message || '视频服务 ' + res.status, res.status >= 500)
        return
      }
      const path = res.headers.get('Location')
      if (path) session = platformUrl(path, endpoint)
      if (!active) { release(); return }
      await peer.setRemoteDescription({ type: 'answer', sdp: await res.text() })
      if (active && status.value !== 'playing') timer = setTimeout(() => fail('等待视频超时'), 15000)
    } catch (e) { fail((e as Error).message) }
  }

  function play(url: string, el: HTMLVideoElement) {
    stop()
    status.value = 'connecting'
    retries.value = 0
    error.value = ''
    void connect(url, el)
  }
  function onFrame() {
    clearTimeout(timer)
    status.value = 'playing'
    retries.value = 0
  }
  onBeforeUnmount(stop)
  return { status, error, retries, play, stop, onFrame }
}
