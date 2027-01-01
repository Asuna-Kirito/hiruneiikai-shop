<script setup>
import { computed } from 'vue';
import { brief } from '../lib.js';
import Count from './Count.vue';
import Ic from './Ic.vue';
const p = defineProps({ name: String, term: String, v: Number, prev: { type: Number, default: undefined }, icon: String, tone: String, to: String, f: { type: Function, default: brief }, sub: String, vs: { type: String, default: '比上月同期' } });
const diff = computed(() => (p.prev === undefined || p.v === undefined || !p.prev ? null : (p.v - p.prev) / Math.abs(p.prev)));
</script>
<template>
  <component :is="to ? 'a' : 'div'" class="card stat" :href="to && '#/' + to">
    <i v-if="icon" :class="tone"><Ic :n="icon" /></i>
    <div><p class="two">{{ name }} <small v-if="term" class="nowrap">{{ term }}</small></p><Count :v="v" :f="f" /><small v-if="diff !== null" class="cut" style="display:block"><span :class="diff >= 0 ? 'ok' : 'bad'"><Ic :n="diff >= 0 ? 'up' : 'fall'" /> {{ diff >= 0 ? '涨' : '跌' }} {{ Math.abs(diff) > 9.99 ? '999%+' : (Math.abs(diff) * 100).toFixed(1) + '%' }}</span> {{ vs }}</small><small v-else-if="sub" class="cut" style="display:block">{{ sub }}</small></div>
  </component>
</template>
