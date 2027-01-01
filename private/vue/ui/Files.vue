<script setup>
/* 不公开的文件：设计稿、打样照、合同、报价、付款截图、发票。登录才能看 */
import { computed, onMounted, ref } from 'vue';
import { api, ask, can, del, E, fail, get, toast, useBusy } from '../lib.js';
import Ic from './Ic.vue';
const p = defineProps({ kind: String, id: Number, tags: { type: Array, default: () => ['design', 'sample', 'contract', 'quote', 'pay', 'invoice', 'other'] } }), NAME = { design: '设计稿', sample: '打样照', contract: '合同', quote: '报价', pay: '付款截图', invoice: '发票', other: '其他' };
const l = ref([]), tag = ref(''), inp = ref(null), [busy, run] = useBusy(), mine = computed(() => p.tags.filter((t) => can('super') || ['design', 'sample'].includes(t))); const load = async () => { l.value = (await get(`/files?kind=${p.kind}&ref=${p.id}`)).files; }; onMounted(() => { tag.value = mine.value[0]; load().catch(fail); });
const add = (e) => run(async () => { for (const f of [...e.target.files]) { if (f.size > 20e6) throw new Error(`「${f.name}」超过 20 MB`); await api('POST', `/files?kind=${p.kind}&ref=${p.id}&tag=${tag.value}&name=${encodeURIComponent(f.name)}`, f, true); } e.target.value = ''; await load(); toast('传好了'); });
const drop = async (f) => { if (await ask('删掉这个文件？', f.name, { ok: '删掉', danger: true })) { await del('/files/' + f.id).catch(fail); await load(); } };
defineExpose({ list: l });
</script>
<template>
  <div><div class="bar" style="margin-bottom:8px"><select v-model="tag" class="inp" style="width:112px" aria-label="是什么文件"><option v-for="t in mine" :key="t" :value="t">{{ NAME[t] }}</option></select><button type="button" class="btn line" :class="{ wait: busy }" @click="inp.click()"><Ic n="upload" />传文件</button><input ref="inp" type="file" multiple hidden accept="image/*,.pdf,.docx,.xlsx,.zip" @change="add"></div>
    <div class="files"><div v-for="f in l" :key="f.id"><a :href="`${E}/files/${f.id}`" target="_blank" rel="noopener"><img v-if="f.image" :src="`${E}/files/${f.id}`" alt="" loading="lazy"><Ic v-else n="file" /></a><button class="icb" type="button" aria-label="删掉" @click="drop(f)"><Ic n="x" /></button><div class="cut">{{ f.name }}</div><div class="mute">{{ NAME[f.tag] }}</div></div></div></div>
</template>
