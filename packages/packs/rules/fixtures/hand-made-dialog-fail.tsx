declare const Box: any

export function Screen() {
  return (
    <>
      <div role="dialog">One</div>
      <section aria-modal="true">Two</section>
      <div role="Dialog">Three</div>
      <Box aria-modal={true}>Four</Box>
    </>
  )
}
