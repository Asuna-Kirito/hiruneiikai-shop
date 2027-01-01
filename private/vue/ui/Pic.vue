<script setup>
import { computed, ref, watch } from 'vue';
import { pic } from '../lib.js';
import Ic from './Ic.vue';
const p = defineProps({ src: String, s: Boolean }), bad = ref(false), url = computed(() => pic(p.src)); watch(url, () => { bad.value = false; });
</script>
<template><img v-if="url && !bad" class="pic" :class="{ s }" :src="url" alt="" loading="lazy" @error="bad = true"><span v-else class="pic none0" :class="{ s }"><Ic n="image" /></span></template>
