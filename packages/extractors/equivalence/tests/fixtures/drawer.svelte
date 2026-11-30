<script lang="ts" generics="T extends Record<string, unknown>">
  let { items, onclose }: { items: T[]; onclose: () => void } = $props()
  let dlg: HTMLDialogElement

  function onkey(e: KeyboardEvent) {
    if (e.key === 'Escape') onclose()
  }
</script>

<svelte:window onkeydown={onkey} />

<dialog
  bind:this={dlg}
  onclick={(e) => {
    if (e.target === e.currentTarget) dlg.close()
  }}
>
  <ul>
    {#each items as item}
      <li>{String(item.label)}</li>
    {/each}
  </ul>
</dialog>
