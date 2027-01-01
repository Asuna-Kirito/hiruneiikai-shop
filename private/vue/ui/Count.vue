<script setup>
/* 数字变化时滚一下。第一次直接显示，不让人等 */
import { onBeforeUnmount, ref, watch } from 'vue';
const p = defineProps({ v: Number, f: { type: Function, default: (n) => String(Math.round(n)) } }), now = ref(p.v); let raf = 0; const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
watch(() => p.v, (to, from) => { cancelAnimationFrame(raf); if (calm || typeof from !== 'number' || typeof to !== 'number') { now.value = to; return; } const t0 = performance.now(); const step = (t) => { const k = Math.min(1, (t - t0) / 450), e = 1 - (1 - k) ** 3; now.value = k < 1 ? Math.round(from + (to - from) * e) : to; if (k < 1) raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step); });
onBeforeUnmount(() => cancelAnimationFrame(raf));
</script>
<template><b v-fit>{{ f(now) }}</b></template>
