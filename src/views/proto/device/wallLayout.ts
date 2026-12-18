export const GAP = 8
export const CAPTION = 36
const FIXED = { 1: [1, 1], 4: [2, 2], 9: [3, 3], 16: [4, 4], 25: [5, 5], 32: [8, 4] } as const
export type Split = 'auto' | keyof typeof FIXED
interface Options {
  width: number
  height: number
  ratios: number[]
  split: Split
  featured: boolean
  showChannels: boolean
}
interface Layout {
  columns: string
  rows: string
  panel: 'left' | 'bottom' | 'right' | 'hidden'
  primary?: string
  captions: boolean
  empty: number
}

const tracks = (n: number) => `repeat(${n}, minmax(0, 1fr))`
const px = (n: number) => `${Math.round(n)}px`

// 以完整画面的总可见面积选行列，保留手动分屏指定的空位。
function grid(ratios: number[], width: number, height: number, split: Split) {
  const count = Math.max(1, ratios.length)
  if (split !== 'auto') {
    const [cols, rows] = Object.values(FIXED).find(([c, r]) => c * r >= Math.max(count, split))!
    return { cols, rows }
  }
  if (count === 4) return { cols: 2, rows: 2 }
  let best = { cols: 1, rows: count, area: 0 }
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols)
    const w = (width - GAP * (cols - 1)) / cols
    const h = (height - GAP * (rows - 1)) / rows
    if (w <= 0 || h <= 0) continue
    const area = ratios.reduce((sum, ratio) => sum + Math.min(w / ratio, h) ** 2 * ratio, 0)
    if (area > best.area) best = { cols, rows, area }
  }
  return best
}

// 通道列表和视频共用一个网格，切换布局时播放器留在原节点。
export function wallLayout({ width, height, ratios, split, featured, showChannels }: Options): Layout {
  const n = ratios.length
  const narrow = width < 680
  const pair = n === 2 && (featured || split === 'auto')
  const bottom = showChannels && (narrow || (pair && !featured))
  const left = showChannels && !bottom && !pair
  const panel = !showChannels ? 'hidden' : bottom ? 'bottom' : left ? 'left' : 'right'
  const base = { panel, empty: 0, captions: true } as const
  const [a, b] = ratios

  if (pair && !narrow && featured) {
    // 给右下的搜索和通道树预留可操作高度，切换主画面时重新读取两路比例。
    const available = width - GAP
    const side = Math.min(available * .44, Math.max(280, available * .31, available - (height - CAPTION) * a))
    const subHeight = Math.min(height - 210 - GAP, side / b + CAPTION)
    return {
      ...base, columns: `1fr ${px(side)}`,
      rows: showChannels ? `${px(Math.max(120, subHeight))} 1fr` : '1fr',
      primary: '1 / 1 / -1 / 2',
    }
  }

  if (pair && !narrow) {
    const natural = (width - GAP) / (a + b) + CAPTION
    const videoHeight = Math.max(110, Math.min(height - 144 - GAP, Math.max(natural, height * .62)))
    return {
      ...base, columns: `minmax(0, ${a}fr) minmax(0, ${b}fr)`,
      rows: bottom ? `${px(videoHeight)} 1fr` : '1fr',
    }
  }

  const footer = bottom ? ' 166px' : ''
  const availableH = height - (bottom ? 166 + GAP : 0)
  if (pair) {
    const mediaHeight = Math.max(0, availableH - GAP - 2 * CAPTION)
    const first = CAPTION + mediaHeight * (featured ? .61 : b / (a + b))
    return { ...base, columns: '1fr', rows: `${px(first)} minmax(0, 1fr)${footer}` }
  }

  const rail = left ? Math.min(280, Math.max(240, width * .24)) : 0
  const availableW = width - (left ? rail + GAP : 0)
  const lead = n > 1 && (featured || (n === 3 && split === 'auto' && availableW >= 540))
  const mainW = lead ? availableW * (n === 3 ? .64 : .55) : 0
  const rest = lead ? ratios.slice(1) : ratios
  const { cols, rows } = lead && n === 3
    ? { cols: 1, rows: 2 }
    : grid(rest, availableW - (lead ? mainW + GAP : 0), availableH, lead ? 'auto' : split)
  return {
    panel, columns: [left && px(rail), lead && px(mainW), tracks(cols)].filter(Boolean).join(' '),
    rows: tracks(rows) + footer,
    primary: lead ? `1 / ${left ? 2 : 1} / span ${rows} / span 1` : undefined,
    captions: n <= 3 && split === 'auto' && availableH / rows >= 165 && availableW / cols >= 260,
    empty: n ? cols * rows - rest.length : 0,
  }
}
