<script setup>
/* 右侧编辑面板。确定时跑 save：返回 false 或者报错就不关 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { ask, filling, useBusy } from '../lib.js';
import Ic from './Ic.vue';
const p = defineProps({ title: String, save: Function, ok: { type: String, default: '保存' }, width: { type: String, default: '520px' }, dirty: Boolean }), emit = defineEmits(['close']);
const el = ref(null), [busy, run] = useBusy(); let down = false; const me = {}, touch = () => { if (p.save) filling.add(me); };
const close = async () => { if ((p.dirty || filling.has(me)) && !(await ask('还没保存', '关掉的话，刚才填的就没了。', { ok: '不保存，关掉', danger: true }))) return; filling.delete(me); emit('close'); };
const go = () => run(async () => { if ((await p.save()) !== false) { filling.delete(me); emit('close'); } else filling.delete(me); });
onMounted(() => { el.value.showModal(); el.value.focus(); document.body.style.overflow = 'hidden'; }); onBeforeUnmount(() => { filling.delete(me); document.body.style.overflow = ''; });
defineExpose({ el });
</script>
<template>
  <dialog ref="el" class="pane" tabindex="-1" :style="{ '--w': width }" @input="touch" @cancel.prevent="close" @pointerdown="down = $event.target === el" @click="down && $event.target === el && $event.clientX < el.getBoundingClientRect().left && close()">
    <header><h2 class="cut">{{ title }}</h2><slot name="head" /><button class="icb" aria-label="关闭" @click="close"><Ic n="x" /></button></header>
    <section><slot /></section>
    <footer v-if="save || $slots.foot"><slot name="foot" /><span class="sp" /><button v-if="save" class="btn" :class="{ wait: busy }" :disabled="busy" @click="go">{{ ok }}</button></footer>
  </dialog>
</template>
