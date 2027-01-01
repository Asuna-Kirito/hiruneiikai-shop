<script setup>
/* 能搜的下拉框：货品、人、展会、账户……用 Element Plus 的 Select */
import { computed, onMounted } from 'vue';
import { ElOption } from 'element-plus/es/components/select/index.mjs';
import { ElSelect } from 'element-plus/es/components/select/index.mjs';
import { elCss, full, lists, need } from '../lib.js';
const p = defineProps({ of: String, list: Array, modelValue: [Number, String], ph: { type: String, default: '选一个' }, none: String, filter: Function }), emit = defineEmits(['update:modelValue', 'pick']);
const rows = computed(() => { const l = p.list || lists[p.of] || [], f = p.filter ? l.filter(p.filter) : l.filter((x) => !x.off || x.id === p.modelValue); return f.map((x) => ({ id: x.id ?? x[0], name: x.name === undefined ? x[1] : p.of === 'items' ? full(x) : x.name, sub: p.of === 'items' ? x.code : x.sub || '' })); });
const on = (v) => { const id = v === '' || v === undefined || v === null ? (p.none ? 0 : undefined) : v; emit('update:modelValue', id); emit('pick', (p.list || lists[p.of]).find((x) => x.id === id)); };
onMounted(() => { elCss(); if (p.of) need(p.of).catch(() => {}); });
</script>
<template>
  <ElSelect :model-value="modelValue || (none ? 0 : undefined)" filterable :placeholder="ph" no-data-text="没有可选的" no-match-text="没有找到" :append-to="$attrs.to" style="width:100%" :teleported="false" @update:model-value="on">
    <ElOption v-if="none" :value="0" :label="none" /><ElOption v-for="r in rows" :key="r.id" :value="r.id" :label="r.sub ? `${r.name}　${r.sub}` : r.name" />
  </ElSelect>
</template>
