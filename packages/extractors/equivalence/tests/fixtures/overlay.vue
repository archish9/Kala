<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { createFocusTrap } from 'focus-trap'

const show = ref(true)
const panel = ref<HTMLElement | null>(null)

watch(show, async (open) => {
  if (!open) return
  await nextTick()
  createFocusTrap(panel.value!).activate()
  document.body.style.overflow = 'hidden'
}, { immediate: true })

function onBackdropClick(event: MouseEvent) {
  const dialog = event.currentTarget as HTMLDialogElement
  if (event.target === dialog) dialog.close()
}
</script>

<template>
  <div v-if="show" ref="panel" role="dialog" aria-modal="true" @keydown.esc="show = false">
    <input type="password" name="password" />
  </div>
  <dialog @click="onBackdropClick">
    <p>Session expired</p>
  </dialog>
</template>
