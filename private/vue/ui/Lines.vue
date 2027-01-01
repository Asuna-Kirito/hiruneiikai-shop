<script setup>
/* 单子里的货：搜一个加一行，填件数（和金额） */
import { computed, ref } from 'vue';
import { full, lists, need, place } from '../lib.js';
import Ic from './Ic.vue';
import Pic from './Pic.vue';
import Pick from './Pick.vue';
const p = defineProps({ modelValue: Array, amount: String, from: Number, filter: Function, hint: Function }), emit = defineEmits(['update:modelValue']); need('items'); const again = ref(0);
const rows = computed(() => p.modelValue.map((l) => ({ l, it: lists.items.find((i) => i.id === l.item) }))), have = (it) => it?.at.find((a) => a.place === p.from)?.qty || 0, ok = (i) => !p.modelValue.some((l) => l.item === i.id) && !i.off && (!p.filter || p.filter(i));
const add = (i) => { if (!i) return; emit('update:modelValue', [...p.modelValue, { item: i.id, qty: 1, amount: '' }]); again.value++; }, cut = (l) => emit('update:modelValue', p.modelValue.filter((x) => x !== l));
</script>
<template>
  <div><Pick :key="again" of="items" ph="搜名字、规格、货号，选一个加进来" :filter="ok" @pick="add" />
    <div v-if="rows.length" class="lines gap"><div v-for="{ l, it } in rows" :key="l.item" class="ln"><Pic :src="it?.image" s /><div class="sp"><div class="cut">{{ it ? full(it) : '…' }}</div><small class="mute cut" style="display:block">{{ it?.code }}<template v-if="from">　{{ place(from) }}有 {{ have(it) }} 件</template><template v-if="hint">　{{ hint(l, it) }}</template></small></div><input v-model.number="l.qty" class="inp r" type="number" min="1" inputmode="numeric" aria-label="件数"><div v-if="amount" class="unit"><input v-model="l.amount" class="inp r m" inputmode="decimal" :placeholder="amount" :aria-label="amount"><em>元</em></div><button type="button" class="icb" aria-label="拿掉" @click="cut(l)"><Ic n="x" /></button></div></div></div>
</template>
