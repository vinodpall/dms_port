<script setup lang="ts">
import type { ModuleKey } from '@/constants'
defineProps<{ kind: ModuleKey | 'system' }>()
</script>

<template>
  <svg viewBox="0 0 200 200" class="drawing" aria-hidden="true" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <defs>
      <linearGradient :id="kind+'-metal'" x1="0" x2="1" y1="0" y2=".5">
        <stop stop-color="#F4FCFF"/><stop offset="1" stop-color="#91BDDE"/>
      </linearGradient>
      <linearGradient :id="kind+'-edge'" x1="0" x2="1" y1="0" y2="0">
        <stop stop-color="#457CAC"/><stop offset=".5" stop-color="#1A476F"/><stop offset="1" stop-color="#387DAB"/>
      </linearGradient>
    </defs>
    <!-- 共用等距投影平面。每个模块独立绘制，缩放时保持细节。 -->
    <path d="M16 130 100 82 184 130 100 178Z" fill="var(--accent-soft)" />
    <path d="M16 122 100 74 184 122 100 170Z" stroke="var(--accent)" opacity=".42" stroke-dasharray="3 4" />
    <g :style="{ '--metal': 'url(#'+kind+'-metal)', '--edge': 'url(#'+kind+'-edge)' }">
      <g v-if="kind === 'device'">
        <path d="M48 114v11c0 18 65 18 65 0v-11" fill="var(--edge)"/>
        <ellipse cx="80.5" cy="114" rx="32.5" ry="13" fill="var(--metal)"/>
        <ellipse cx="80" cy="114" rx="23" ry="9" fill="#5181a9"/>
        <path d="M65 113V92l-8-29 18-8 18 34v24q-15 9-28 0" fill="var(--edge)"/>
        <path d="M83 110V96L61 61 76 53l22 35v21q-6 6-15 1" fill="var(--metal)"/>
        <circle cx="87" cy="92" r="12" fill="#c5e1f4"/><circle cx="87" cy="92" r="7" fill="#236997"/>
        <path d="M60 52 105 30l15 14-45 29Z" fill="#489abf"/>
        <path d="M71 59 112 36l12 16-46 26Z" fill="var(--metal)"/>
        <circle cx="69" cy="64" r="16" fill="var(--metal)"/>
        <circle cx="69" cy="64" r="10" fill="#245881" stroke="#5ae1f7" stroke-width="2"/>
        <path d="M115 35 153 62l-13 15-36-23Z" fill="var(--edge)"/>
        <path d="M120 33 154 57l-3 13-43-22Z" fill="var(--metal)"/>
        <circle cx="114" cy="44" r="13" fill="#b4d6ed"/><circle cx="114" cy="44" r="7" fill="#187c9a"/>
        <path d="M147 72v11m-9 12-4-6 7-9h12l7 9-5 6" stroke="#5a93bf" stroke-width="5"/>
        <circle cx="147" cy="67" r="11" fill="#36c8db"/><circle cx="147" cy="67" r="6" fill="#196383"/>
      </g>
      <g v-else-if="kind === 'biz'">
        <path d="M34 116v9l66 37 66-37v-9" fill="var(--edge)"/>
        <path d="M34 116 100 78l66 38-66 38Z" fill="var(--metal)"/>
        <path d="m59 102 65 38m-46-49 65 38m-90-3 67-37m-43 51 66-38" stroke="#6096b8" stroke-width="2"/>
        <path d="m65 119 22-13 24 14 27-16" stroke="#007f86" stroke-width="4"/>
        <ellipse cx="65" cy="119" rx="8" ry="4" fill="#0f9aac" stroke="white" stroke-width="2"/>
        <path d="M137 104c-3-9-17-22-17-33a17 17 0 1 1 34 0c0 11-14 24-17 33" fill="#357aa9"/>
        <circle cx="137" cy="71" r="7" fill="#daf7ff"/>
        <path d="M65 115C61 103 40 83 40 66a25 25 0 1 1 50 0c0 17-21 37-25 49" fill="#12b8b6" stroke="#6af9ea" stroke-width="1.5"/>
        <circle cx="65" cy="66" r="11" fill="#14647b" stroke="#e0ffff" stroke-width="5"/>
      </g>
      <g v-else-if="kind === 'collect'">
        <g v-for="i in 3" :key="i" :transform="'translate(0 '+(3-i)*28+')'">
          <path d="M49 61v17c0 28 102 28 102 0V61Z" fill="var(--edge)"/>
          <ellipse cx="100" cy="61" rx="51" ry="21" fill="var(--metal)"/>
          <ellipse cx="100" cy="61" rx="36" ry="13" fill="#7aaaca"/>
          <ellipse cx="100" cy="61" rx="28" ry="10" fill="#27c5da"/>
          <path d="M61 79q10 5 23 6" stroke="#70efff" stroke-width="3"/>
          <circle v-for="j in 3" :key="j" :cx="110+j*8" :cy="90-j*2" r="2" fill="#6deaff"/>
        </g>
      </g>
      <g v-else-if="kind === 'sim'">
        <path d="M100 31 157 64 100 97 43 64Z" fill="var(--metal)"/>
        <path d="M43 64 100 97v65l-57-33Z" fill="#4d91c6"/>
        <path d="M157 64 100 97v65l57-33Z" fill="#245585"/>
        <g stroke="#9adcfe" stroke-width="1.4">
          <path v-for="j in 2" :key="j" :d="'M43 '+(64+j*22)+'l57 33 57-33'"/>
          <path d="M62 140V75l57-33M81 151V86l57-33M138 140V75L81 42M119 151V86L62 53"/>
        </g>
        <path d="m119 86 19-11 19 11-19 11Z" fill="#50c4ec"/>
        <path d="m119 86 19 11v22l-19-11Z" fill="#12345a"/>
        <path d="m142 72 19-11 19 11-19 11Z" fill="#90faff"/>
        <path d="m142 72 19 11v22l-19-11Z" fill="#11bdcf"/>
        <path d="m180 72-19 11v22l19-11Z" fill="#0a819e"/>
      </g>
      <g v-else-if="kind === 'system'">
        <path d="M45 120v10c0 29 110 29 110 0v-10" fill="var(--edge)"/>
        <ellipse cx="100" cy="120" rx="55" ry="21" fill="var(--metal)"/>
        <ellipse cx="100" cy="120" rx="44" ry="15" fill="#2879a4" stroke="#60ecfa" stroke-width="2"/>
        <g transform="translate(94 81) skewY(-15) scale(.86 1)">
          <defs>
            <g id="system-gear">
              <rect v-for="i in 4" :key="i" :transform="'rotate('+i*45+')'" x="-10" y="-53" width="20" height="106" rx="3"/>
              <circle r="43"/>
            </g>
          </defs>
          <use href="#system-gear" x="13" y="7" fill="#2a6598"/>
          <use href="#system-gear" x="7" y="4" fill="#3d86af"/>
          <use href="#system-gear" fill="var(--metal)"/>
          <circle r="29" fill="var(--edge)" stroke="#b1e6fc" stroke-width="2"/>
          <circle r="20" fill="#0b526e" stroke="#2ed3e6" stroke-width="6"/>
          <circle r="11" fill="#57ddeb"/>
        </g>
      </g>
      <g v-else>
        <path d="M34 119v7l66 37 66-37v-7" fill="var(--edge)"/>
        <path d="M34 119 100 81l66 38-66 38Z" fill="#75b0d0"/>
        <g v-for="([x,y,h],i) in [[100,72,47],[67,82,25],[133,92,31],[100,99,16]]" :key="i" :transform="'translate('+x+' '+(y-h+26)+')'">
          <path d="M-22 0 0-13 22 0 0 13Z" fill="#dff5ff"/>
          <path :d="'M-22 0 0 13v'+h+'l-22-13Z'" fill="var(--metal)"/>
          <path :d="'M22 0 0 13v'+h+'l22-13Z'" fill="var(--edge)"/>
          <path v-for="j in Math.floor(h/9)" :key="j" :d="'M4 '+(j*9+8)+'l14-8'" stroke="#63dfed" stroke-width="3"/>
        </g>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.drawing { display: block; width: 76%; margin: 10% auto 8%; }
@media (max-width: 660px) { .drawing { width: 78px; margin: 4px 0 4px 10px; } }
</style>
