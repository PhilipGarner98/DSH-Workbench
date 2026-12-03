'use strict';

(async () => {
  const view = await window.computerPicker.view()
  const { copy } = view
  const byId = id => document.getElementById(id)
  document.title = copy.title
  document.documentElement.lang = view.language
  for (const [id, label] of Object.entries({
    title: copy.title, local: copy.local, remote: copy.remote, label: copy.address,
    hint: copy.hint, 'local-hint': copy.localHint, 'server-hint': copy.serverHint,
  })) byId(id).textContent = label
  byId('local-choice').hidden = !view.localAvailable
  const address = byId('address')
  address.placeholder = view.origin || 'http://127.0.0.1:3080'
  const status = byId('status')
  status.textContent = copy[view.problem] || ''
  const select = async mode => {
    byId('remote').disabled = byId('local').disabled = true
    status.textContent = mode === 'remote' ? copy.opening : ''
    try {
      const problem = await window.computerPicker.select(mode, address.value || view.origin)
      if (problem) status.textContent = copy[problem] || copy.offline
    } catch { status.textContent = copy.offline }
    finally { byId('remote').disabled = byId('local').disabled = false }
  }
  byId('local').addEventListener('click', () => void select('local'))
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    void select('remote')
  })
  address.focus()
})()
