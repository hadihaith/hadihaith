/**
 * The torch: whichever forged plate the mouse is over gets the pointer's
 * position as --mx/--my, and its stylesheet lights the edge nearest to it.
 * One listener for the whole page, and only where there is a mouse.
 */
export const lightPlates = () => {
  if (!window.matchMedia('(hover: hover)').matches) return
  let x = 0
  let y = 0
  let frame = 0
  let target: Element | null = null
  const paint = () => {
    frame = 0
    const plate = target?.closest<HTMLElement>('.forged')
    if (!plate) return
    const box = plate.getBoundingClientRect()
    plate.style.setProperty('--mx', `${(x - box.left).toFixed(1)}px`)
    plate.style.setProperty('--my', `${(y - box.top).toFixed(1)}px`)
  }
  window.addEventListener(
    'pointermove',
    (e) => {
      x = e.clientX
      y = e.clientY
      target = e.target as Element
      frame ||= requestAnimationFrame(paint)
    },
    { passive: true },
  )
}
