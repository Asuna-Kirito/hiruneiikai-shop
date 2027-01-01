<script setup>
const p = defineProps({ modelValue: Boolean, label: String, disabled: Boolean }), emit = defineEmits(['update:modelValue']);
</script>
<template><button type="button" class="tog" role="switch" :aria-checked="String(!!modelValue)" :aria-label="label" :disabled="disabled" @click="emit('update:modelValue', !p.modelValue)" /></template>
