const status = document.getElementById('status')
chrome.storage.local.get(['address']).then(({ address }) => {
  if (address) document.getElementById('address').value = address
})
async function refresh() {
  const result = await chrome.runtime.sendMessage({ type: 'status' })
  status.textContent = result.connected ? 'Connected. Orqis can work in your open tabs.' : (result.error || 'Not connected. Create a pairing code in Orqis.')
}
document.getElementById('pair').addEventListener('click', async () => {
  try {
    status.textContent = 'Connecting…'
    const result = await chrome.runtime.sendMessage({ type: 'pair', address: document.getElementById('address').value,
      code: document.getElementById('code').value })
    if (result.error) throw new Error(result.error)
    await refresh()
  } catch (error) { status.textContent = error.message }
})
document.getElementById('disconnect').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'disconnect' }); await refresh()
})
refresh()
