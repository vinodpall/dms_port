import type { ControlDef, ParamDef } from '@/plugins/types'

export const isPtz = (c: ControlDef) =>
  ['form', 'button', 'select'].includes(c.kind) && /云台|ptz|gimbal/i.test(c.key + ' ' + c.label)

export const opensDialog = (c: ControlDef) => c.kind === 'form' || (c.kind === 'button' && !!c.params?.length) || (c.kind === 'select' && isPtz(c))

// 只为插件已声明的选项分配位置，提交时仍用原始值。
const positions: Record<string, number> = {
  upleft: 1, leftup: 1, 左上: 1, up: 2, tiltup: 2, 上: 2, 上转: 2, 上移: 2, 抬头: 2,
  upright: 3, rightup: 3, 右上: 3, left: 4, panleft: 4, 左: 4, 左转: 4, 左移: 4,
  home: 5, center: 5, reset: 5, stop: 5, 回中: 5, 复位: 5, 停止: 5,
  right: 6, panright: 6, 右: 6, 右转: 6, 右移: 6, downleft: 7, leftdown: 7, 左下: 7,
  down: 8, tiltdown: 8, 下: 8, 下转: 8, 下移: 8, 低头: 8, downright: 9, rightdown: 9, 右下: 9,
}

function position(name: string) {
  const key = String(name).toLowerCase().replace(/[\s_-]/g, '').replace(/^(?:ptz|gimbal|move|云台|向)+/, '')
  return Object.prototype.hasOwnProperty.call(positions, key) ? positions[key] : undefined
}

export function controlFields(c: ControlDef) {
  const params: ParamDef[] = c.kind === 'select'
    ? [{ key: 'value', label: '操作', type: 'enum', required: true,
        options: Object.fromEntries((c.options ?? []).map(o => [o.value, o.label])) }]
    : c.params ?? []
  const ptz = isPtz(c)
  return params.map(p => {
    const choices = Object.entries(p.options ?? {}).map(([value, label]) => ({
      value, label, pos: ptz ? position(value) ?? position(label) : undefined,
    }))
    const used = new Set<number>()
    const pad = ptz ? choices.filter(o => {
      if (!o.pos || used.has(o.pos)) return false
      used.add(o.pos)
      return true
    }) : []
    if (pad.filter(o => o.pos !== 5).length < 2) pad.length = 0
    return { ...p, pad, choices, other: choices.filter(o => !pad.includes(o)) }
  })
}
