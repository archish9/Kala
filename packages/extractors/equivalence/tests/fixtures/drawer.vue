<script setup lang="ts" generic="T extends Record<string, unknown>">
import { onMounted, onUnmounted, ref } from 'vue'

defineProps<{ items: T[] }>()
const emit = defineEmits<{ close: [] }>()
const dlg = ref<HTMLDialogElement | null>(null)

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}

onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <dialog ref="dlg" @click.self="dlg?.close()">
    <ul>
      <li v-for="(item, i) in items" :key="i">{{ item.label }}</li>
    </ul>
  </dialog>
</template>
