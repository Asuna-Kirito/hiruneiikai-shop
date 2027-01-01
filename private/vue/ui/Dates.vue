<script setup>
/* 日期：一天，或者从哪天到哪天。用 Element Plus 的 DatePicker */
import { computed, onMounted } from 'vue';
import { ElDatePicker } from 'element-plus/es/components/date-picker/index.mjs';
import { ElConfigProvider } from 'element-plus/es/components/config-provider/index.mjs';
import zh from 'element-plus/es/locale/lang/zh-cn.mjs';
import { dayOf, elCss, plus, today } from '../lib.js';
const p = defineProps({ modelValue: [String, Array], range: Boolean, ph: String, clear: { type: Boolean, default: true }, max: String }), emit = defineEmits(['update:modelValue']);
const v = computed({ get: () => (p.range ? p.modelValue : p.modelValue || undefined), set: (x) => emit('update:modelValue', x || (p.range ? [] : '')) }), m = () => today().slice(0, 7), last = () => { const d = new Date(m() + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); }, off = (d) => !!p.max && dayOf(d.getTime()) > p.max;
const quick = [{ text: '今天', value: () => [today(), today()].map(at) }, { text: '近 7 天', value: () => [plus(today(), -6), today()].map(at) }, { text: '本月', value: () => [m() + '-01', today()].map(at) }, { text: '上月', value: () => [last() + '-01', plus(m() + '-01', -1)].map(at) }, { text: '今年', value: () => [today().slice(0, 4) + '-01-01', today()].map(at) }], at = (d) => new Date(d + 'T00:00:00'); onMounted(elCss);
</script>
<template><ElConfigProvider :locale="zh"><ElDatePicker v-model="v" :type="range ? 'daterange' : 'date'" value-format="YYYY-MM-DD" :format="range ? 'YYYY-MM-DD' : 'YYYY-MM-DD'" :placeholder="ph || '选日期'" start-placeholder="从" end-placeholder="到" range-separator="到" :clearable="clear" :editable="false" :shortcuts="range ? quick : []" :disabled-date="off" unlink-panels :teleported="false" :style="{ width: range ? '268px' : '100%' }" /></ElConfigProvider></template>
