<script setup>
import { computed } from 'vue';
import { ask, del, fail, get, toast, useLive } from '../lib.js';
import Ic from '../ui/Ic.vue';
const KIND = { project: ['企划', '在企划里点「存成模板」'], draft: ['约稿、打样', '在约稿单里点「存成模板」'], mass: ['大货', '在大货单里点「存成模板」'], pack: ['装箱', '在装箱页点「存成模板」'], spend: ['展会费用', '在费用里选一场，点「存成模板」'], helper: ['代摆', '在代摆的约定里存'] }, { data: d, load } = useLive(() => get('/templates')), groups = computed(() => Object.entries(KIND).filter(([k]) => k !== 'helper').map(([k, n]) => ({ k, name: n[0], how: n[1], list: (d.value?.templates || []).filter((t) => t.kind === k) }))), drop = async (t) => { if (await ask('删掉这个模板？', t.name, { ok: '删掉', danger: true })) try { await del('/templates/' + t.id); toast('删掉了'); load(); } catch (e) { fail(e); } };
</script>
<template><div class="grid g2"><section v-for="g in groups" :key="g.k" class="card"><header><h2>{{ g.name }}</h2></header><div class="in"><ul v-if="g.list.length" class="rows"><li v-for="t in g.list" :key="t.id"><Ic n="template" class="mute" /><span class="sp cut">{{ t.name }}</span><button class="lnk bad" @click="drop(t)">删</button></li></ul><p v-else class="mute">还没有。{{ g.how }}</p></div></section></div></template>
