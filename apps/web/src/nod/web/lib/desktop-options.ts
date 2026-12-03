/** Steve's native window handles this navigation locally and presents the operating system menu. */
export function desktopOptionsAvailable(): boolean {
  return navigator.userAgent.includes('SteveDesktopOptions/1')
}

export function openDesktopOptions(): void {
  if (desktopOptionsAvailable()) location.assign('/.steve/desktop-options')
}
