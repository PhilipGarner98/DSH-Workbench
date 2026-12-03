/** Select the Nod work surface, the native Harness settings client, or the offline worker preview. */
const advanced = new URLSearchParams(location.search).get('harness') === '1'
const preview = location.pathname.endsWith('/preview.html')

try {
  if (advanced || preview) {
    await import('./main.ts')
    if (advanced) {
      const back = document.createElement('a')
      back.href = '/'
      back.textContent = 'Back to Steve'
      back.setAttribute('aria-label', 'Return to Steve')
      back.style.cssText = 'position:fixed;bottom:8px;right:12px;z-index:2147483640;padding:5px 12px;border:1px solid #7778;border-radius:20px;background:Canvas;color:CanvasText;font:13px system-ui;text-decoration:none'
      document.body.append(back)
    }
  } else {
    await window.dshDesktopBoot?.ready()
    await import('./nod/mount.tsx')
  }
} catch (error) {
  const root = document.getElementById('root')
  const message = document.createElement('p')
  message.textContent = 'Steve could not open. ' + (error instanceof Error ? error.message : String(error))
  const retry = document.createElement('button')
  retry.textContent = 'Try again'
  retry.onclick = () => location.reload()
  root?.replaceChildren(message, retry)
}
