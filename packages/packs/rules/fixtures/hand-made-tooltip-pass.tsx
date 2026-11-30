import * as Tooltip from '@radix-ui/react-tooltip'

export function Screen(p: Record<string, unknown>) {
  return (
    <>
      <div role="tooltip" popover="hint">Native</div>
      <div role="tooltip" {...p}>Spread</div>
      <Tooltip.Content role="tooltip">Radix</Tooltip.Content>
    </>
  )
}
