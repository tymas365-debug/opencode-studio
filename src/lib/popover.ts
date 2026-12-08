let openPopover: (() => void) | null = null

/** Only one popover may own the screen: opening another closes the previous one. */
export function claimPopover(close: () => void): void {
  if (openPopover && openPopover !== close) openPopover()
  openPopover = close
}

export function releasePopover(close: () => void): void {
  if (openPopover === close) openPopover = null
}
