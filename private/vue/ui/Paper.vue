<script setup>
/* 一笔账有没有发票。点一下，在「没票」和「不用票」之间切换；有票的是因为附件里传了发票 */
import { PAPER } from '../lib.js';
defineProps({ v: String }); defineEmits(['flip']);
</script>
<template><button v-if="v" type="button" class="tag paper" :class="PAPER[v][1]" :title="v === 'have' ? '附件里传过发票' : v === 'no' ? '点一下改回没票' : '点一下标成不用票'" @click.stop="$emit('flip')">{{ PAPER[v][0] }}</button></template>
