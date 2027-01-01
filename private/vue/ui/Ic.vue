<script setup>
import icons from 'virtual:icons';
defineProps({ n: { type: String, required: true } });
</script>
<template><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" v-html="icons[n]" /></template>
