import { authApi } from './auth'
import { getToken } from './client'

export interface WsPushMessage<T = unknown> {
  type: string
  channel?: string
  ts?: number
  data?: T
  op?: string
  ok?: boolean
  device_id?: number
  message?: string
  channels?: string[]
}

export type WsHandler<T = unknown> = (msg: WsPushMessage<T>) => void

interface AckWaiter {
  op: string
  deviceId?: number
  resolve: (msg: WsPushMessage) => void
  reject: (err: Error) => void
  timer: number
}

const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

function buildWsUrl(ticket: string): string {
  const qs = `ticket=${encodeURIComponent(ticket)}`
  if (API_BASE && (API_BASE.startsWith('http://') || API_BASE.startsWith('https://'))) {
    const base = API_BASE.replace(/^http/, 'ws')
    return `${base}/ws?${qs}`
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws?${qs}`
}

class WsClient {
  private ws: WebSocket | null = null
  private connecting: Promise<void> | null = null
  private listeners = new Map<string, Set<WsHandler>>()
  private subscribedChannels = new Set<string>()
  private pingTimer: number | null = null
  private reconnectTimer: number | null = null
  private backoffMs = 1000
  private closedManually = false
  private teleopErrors = new Set<(id: number | undefined, message: string) => void>()
  onTeleopError(fn: (id: number | undefined, message: string) => void) {
    this.teleopErrors.add(fn)
    return () => this.teleopErrors.delete(fn)
  }

  private ackWaiters: AckWaiter[] = []

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer)
      this.pingTimer = null
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private rejectAllWaiters(reason: string): void {
    const waiters = this.ackWaiters.splice(0)
    for (const w of waiters) {
      window.clearTimeout(w.timer)
      w.reject(new Error(reason))
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually || !getToken() || this.listeners.size === 0) return
    if (this.reconnectTimer !== null) return
    const delay = this.backoffMs
    this.backoffMs = Math.min(this.backoffMs * 2, 15000)
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null
      this.ensureConnected().catch(() => {})
    }, delay)
  }

  async ensureConnected(): Promise<void> {
    if (!getToken()) return
    if (this.ws?.readyState === WebSocket.OPEN) return
    if (this.connecting) return this.connecting

    this.closedManually = false
    this.connecting = (async () => {
      try {
        const { ticket } = await authApi.wsTicket()
        if (!ticket || this.closedManually || !getToken()) return

        await new Promise<void>((resolve, reject) => {
          const url = buildWsUrl(ticket)
          const sock = new WebSocket(url)
          let settled = false

          sock.onopen = () => {
            settled = true
            this.ws = sock
            this.backoffMs = 1000
            if (this.pingTimer !== null) window.clearInterval(this.pingTimer)
            this.pingTimer = window.setInterval(() => {
              this.send({ op: 'ping' })
            }, 25000)
            if (this.listeners.size > 0) {
              const all = Array.from(this.listeners.keys())
              this.subscribedChannels = new Set(all)
              this.send({ op: 'subscribe', channels: all })
            }
            resolve()
          }

          sock.onmessage = (ev) => {
            this.handleMessage(ev.data)
          }

          sock.onerror = () => {
            if (!settled) {
              settled = true
              reject(new Error('WebSocket 连接失败'))
            }
          }

          sock.onclose = () => {
            const wasActive = this.ws === sock
            if (wasActive) {
              this.ws = null
              this.subscribedChannels.clear()
              if (this.pingTimer !== null) {
                window.clearInterval(this.pingTimer)
                this.pingTimer = null
              }
              this.rejectAllWaiters('WebSocket 连接已断开')
              this.teleopErrors.forEach(fn => fn(undefined, '实时连接中断，请重新申请控制权'))
            }
            if (!settled) {
              settled = true
              reject(new Error('WebSocket 连接关闭'))
            }
            if (!this.closedManually && getToken() && this.listeners.size > 0) {
              this.scheduleReconnect()
            }
          }
        })
      } catch {
        this.scheduleReconnect()
      } finally {
        this.connecting = null
      }
    })()

    return this.connecting
  }

  private handleMessage(raw: unknown): void {
    if (typeof raw !== 'string') return
    let msg: WsPushMessage
    try {
      msg = JSON.parse(raw) as WsPushMessage
    } catch {
      return
    }
    if (msg.type === 'pong') return

    if (msg.type === 'ack') {
      if (msg.op === 'teleop.move' && msg.ok === false) {
        this.teleopErrors.forEach(fn => fn(msg.device_id, msg.message || '已失去控制权'))
      }
      const idx = this.ackWaiters.findIndex(
        (w) => w.op === msg.op && (w.deviceId === undefined || w.deviceId === msg.device_id),
      )
      if (idx >= 0) {
        const [waiter] = this.ackWaiters.splice(idx, 1)
        window.clearTimeout(waiter.timer)
        waiter.resolve(msg)
      }
      return
    }

    if (msg.channel) {
      const set = this.listeners.get(msg.channel)
      if (set) {
        for (const fn of Array.from(set)) {
          try { fn(msg) } catch { /* ignore subscriber errors */ }
        }
      }
    }
  }

  send(payload: Record<string, unknown>): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false
    try {
      this.ws.send(JSON.stringify(payload))
      return true
    } catch {
      return false
    }
  }

  subscribe(channels: string | string[], handler: WsHandler): () => void {
    const list = (Array.isArray(channels) ? channels : [channels]).filter(Boolean)
    const added: string[] = []

    for (const ch of list) {
      let set = this.listeners.get(ch)
      if (!set) {
        set = new Set()
        this.listeners.set(ch, set)
        added.push(ch)
      }
      set.add(handler)
    }

    if (getToken() && list.length > 0) {
      if (this.ws?.readyState === WebSocket.OPEN) {
        const toSub = added.filter((ch) => !this.subscribedChannels.has(ch))
        if (toSub.length > 0) {
          toSub.forEach((ch) => this.subscribedChannels.add(ch))
          this.send({ op: 'subscribe', channels: toSub })
        }
      } else {
        this.ensureConnected().catch(() => {})
      }
    }

    return () => {
      const removed: string[] = []
      for (const ch of list) {
        const set = this.listeners.get(ch)
        if (!set) continue
        set.delete(handler)
        if (set.size === 0) {
          this.listeners.delete(ch)
          if (this.subscribedChannels.has(ch)) {
            this.subscribedChannels.delete(ch)
            removed.push(ch)
          }
        }
      }
      if (removed.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
        this.send({ op: 'unsubscribe', channels: removed })
      }
    }
  }

  private waitForAck(op: string, deviceId?: number, timeoutMs = 6000): Promise<WsPushMessage> {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        const idx = this.ackWaiters.indexOf(waiter)
        if (idx >= 0) this.ackWaiters.splice(idx, 1)
        reject(new Error('指令确认超时'))
      }, timeoutMs)
      const waiter: AckWaiter = { op, deviceId, resolve, reject, timer }
      this.ackWaiters.push(waiter)
    })
  }

  async teleopStart(deviceId: number): Promise<WsPushMessage> {
    await this.ensureConnected()
    if (!this.connected) throw new Error('实时通道未连接，请稍后重试')
    const p = this.waitForAck('teleop.start', deviceId)
    this.send({ op: 'teleop.start', device_id: deviceId })
    return p
  }

  teleopMove(deviceId: number, axes: Record<string, number>): boolean {
    return this.send({ op: 'teleop.move', device_id: deviceId, axes })
  }

  async teleopStop(deviceId: number): Promise<void> {
    if (!this.connected) return
    const p = this.waitForAck('teleop.stop', deviceId, 3000).catch(() => undefined)
    this.send({ op: 'teleop.stop', device_id: deviceId })
    await p
  }

  disconnect(): void {
    this.closedManually = true
    this.clearTimers()
    this.subscribedChannels.clear()
    this.rejectAllWaiters('会话已结束')
    if (this.ws) {
      const s = this.ws
      this.ws = null
      try { s.close() } catch { /* ignore */ }
    }
    this.connecting = null
  }
}

export const wsClient = new WsClient()
export default wsClient
