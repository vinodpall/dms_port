// node --experimental-strip-types --test tests/wallLayout.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { CAPTION, GAP, wallLayout } from '../src/views/proto/device/wallLayout.ts'

const pair = { width: 1420, height: 728, ratios: [16 / 9, 4 / 3], split: 'auto', featured: false, showChannels: true }

test('双路等高布局使用实际宽高比，通道列表留在视频下方', () => {
  const plan = wallLayout(pair)
  assert.equal(plan.panel, 'bottom')
  assert.equal(plan.captions, true)
  assert.equal(plan.empty, 0)
  assert.deepEqual([...plan.columns.matchAll(/([\d.]+)fr/g)].map(m => Number(m[1])), pair.ratios)
  assert.equal(parseInt(plan.rows), Math.round((pair.width - GAP) / (16 / 9 + 4 / 3) + CAPTION))
})

test('开启主次后主画面跨行，交换主次时按新副画面比例计算高度', () => {
  const options = { ...pair, featured: true }
  const plan = wallLayout(options)
  assert.equal(plan.panel, 'right')
  assert.equal(plan.primary, '1 / 1 / -1 / 2')
  const swapped = wallLayout({ ...options, ratios: [...pair.ratios].reverse() })
  assert.ok(parseInt(swapped.rows) < parseInt(plan.rows))
  const hidden = wallLayout({ ...options, showChannels: false })
  assert.equal(hidden.panel, 'hidden')
  assert.equal(hidden.rows, '1fr')
})

test('窄屏主次模式改用上下排列，三路自适应使用一大两小', () => {
  const narrow = wallLayout({ ...pair, width: 500, featured: true })
  assert.equal(narrow.panel, 'bottom')
  assert.equal(narrow.columns, '1fr')
  const triple = wallLayout({ ...pair, ratios: [...pair.ratios, 1.5] })
  assert.match(triple.primary, /span 2/)
  assert.equal(triple.empty, 0)
})

test('手动分屏保留空位，超出时自动扩展到足以容纳所有通道的规格', () => {
  for (const split of [1, 4, 9, 16, 25, 32]) {
    for (let n = 1; n <= 32; n++) {
      const plan = wallLayout({ ...pair, split, ratios: Array(n).fill(16 / 9) })
      const capacity = [1, 4, 9, 16, 25, 32].find(k => k >= n && k >= split)
      assert.equal(plan.empty, capacity - n)
      assert.equal(plan.panel, 'left')
    }
  }
})
