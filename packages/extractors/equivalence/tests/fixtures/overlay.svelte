<script>
  import { createFocusTrap } from 'focus-trap'

  let open = $state(true)
  let panel = $state()

  $effect(() => {
    if (!open || !panel) return
    const trap = createFocusTrap(panel)
    trap.activate()
    document.body.style.overflow = 'hidden'
    return () => trap.deactivate()
  })

  function closeOnBackdrop(event) {
    if (event.target === event.currentTarget) event.currentTarget.close()
  }
</script>

{#if open}
  <div
    bind:this={panel}
    role="dialog"
    aria-modal="true"
    onkeydown={(e) => {
      if (e.key === 'Escape') open = false
    }}
  >
    <input type="password" name="password" />
  </div>
{/if}

<dialog onclick={closeOnBackdrop}>
  <p>Session expired</p>
</dialog>
