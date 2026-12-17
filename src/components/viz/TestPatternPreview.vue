<script setup lang="ts">
import { CaretRightOutlined } from '@ant-design/icons-vue'

defineProps<{ label: string }>()
defineEmits<{ play: [] }>()
</script>

<template>
  <div class="preview" :class="{ thermal: /红外|热成像|^ir$/i.test(label) }">
    <!-- 示意线框与真实视频区分，避免把测试通道误认为现场画面。 -->
    <svg viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
      <g stroke="currentColor" stroke-width="1">
        <g opacity=".2">
          <path v-for="x in 17" :key="x" :d="'M320 170 L' + (x * 100 - 580) + ' 360'" />
          <path v-for="y in [198,204,213,226,246,278,330]" :key="y" :d="'M0 ' + y + 'H640'" />
          <path d="M0 312 320 170 640 312M0 37 320 170 640 37M26 0 320 170 614 0M0 119 320 170 640 119" />
        </g>
        <g v-for="side in [1,-1]" :key="side" :transform="'translate(320 170) scale(' + side + ' 1)'">
          <g v-for="(k,i) in [1.32, .92, .65, .47, .35, .27, .21]" :key="i" :transform="'scale(' + k + ')'" :opacity="1 - i * .105">
            <path d="M-300 128V-126L-247 -176H0V-162H-242L-286 -121V122Z" fill="#0b2035" stroke-opacity=".52" />
            <path d="M-286 -120L-191 -80V80L-286 121Z" fill="currentColor" fill-opacity=".065" stroke-opacity=".25" />
            <path d="M-271 -94L-206 -70V65L-271 90Z M-244 -84V79M-224 -77V71M-271 -47L-206 -35" stroke-opacity=".32" />
            <path d="M-265 -84L-251 -79M-239 -76L-230 -73M-219 -68L-210 -65" stroke-width="3" />
            <path d="M-284 111L-193 74 M-146 -153L-106 -111" stroke-width="3" stroke-opacity=".65" />
          </g>
          <path d="M-171 190L-18 20" stroke-dasharray="16 12" stroke-width="2" opacity=".7" />
        </g>
      </g>
    </svg>
    <div class="rtv-preview-label"><span>{{ label }}</span><small>模拟通道</small></div>
    <button type="button" @click.stop="$emit('play')" @dblclick.stop><CaretRightOutlined />播放测试流</button>
  </div>
</template>

<style scoped>
.preview { position: absolute; inset: 0; display: grid; place-items: center; color: #53cfef; background: radial-gradient(ellipse at center, #174567, #0b1b30 75%); container-type: size; }
.preview.thermal { color: #ffa967; background: radial-gradient(ellipse at center, #633852, #171c36 76%); }
.preview > svg { position: absolute; inset: 0; width: 100%; height: 100%; opacity: .72; }
.rtv-preview-label { position: absolute; top: 12px; left: 12px; max-width: calc(100% - 24px); font-size: 12px; display: flex; gap: 8px; align-items: center; background: #081725d9; padding: 4px 9px; border-radius: 5px; }
.rtv-preview-label span { color: #edf7ff; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.rtv-preview-label small { flex: none; font-size: 11px; }
button { position: relative; display: flex; align-items: center; justify-content: center; gap: 6px; font: inherit; font-size: 13px; padding: 8px 15px; border: 1px solid #acdfff66; border-radius: 20px; color: #f3faff; background: #091629db; cursor: pointer; box-shadow: 0 2px 18px #04132466; }
button:hover, button:focus-visible { border-color: #caf4ff; background: #12364e; }
@container (height < 138px) {
  .rtv-preview-label { display: none; }
  button { padding: 4px 8px; font-size: 11px; }
}
</style>
