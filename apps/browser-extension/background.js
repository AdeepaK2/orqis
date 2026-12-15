/* Fixed typed operations only. No model-provided scripts or raw CDP commands are accepted. */
let socket = null
let connected = false
let lastError = ''
let retry = null
let heartbeat = null
const attached = new Set()
const snapshots = new Map()
const command = (tabId, method, params = {}) => chrome.debugger.sendCommand({ tabId }, method, params)

async function tab(tabId) {
  if (!Number.isInteger(tabId)) throw new Error('Invalid tab ID')
  const value = await chrome.tabs.get(tabId)
  if (!/^https?:\/\//i.test(value.url || '') || value.incognito) throw new Error('Only ordinary HTTP/HTTPS tabs can be controlled')
  return value
}
async function attach(tabId) {
  await tab(tabId)
  if (!attached.has(tabId)) {
    await chrome.debugger.attach({ tabId }, '1.3')
    attached.add(tabId)
    await command(tabId, 'Page.enable')
    await command(tabId, 'Accessibility.enable')
    await command(tabId, 'DOM.enable')
  }
}
async function detachAll() {
  for (const tabId of attached) {
    try { await chrome.debugger.detach({ tabId }) } catch { /* closed tab */ }
  }
  attached.clear(); snapshots.clear()
}
chrome.debugger.onDetach.addListener(({ tabId }) => { attached.delete(tabId); snapshots.delete(tabId) })
chrome.debugger.onEvent.addListener(({ tabId }, method) => {
  if (['Page.frameNavigated', 'DOM.documentUpdated'].includes(method)) snapshots.delete(tabId)
})
function attributes(node) {
  const map = {}
  for (let i = 0; i < (node.attributes || []).length; i += 2) map[node.attributes[i]] = node.attributes[i + 1]
  return map
}
async function describe(tabId, node) {
  const { node: dom } = await command(tabId, 'DOM.describeNode', { backendNodeId: node.backendDOMNodeId })
  const attrs = attributes(dom)
  return { name: (node.name?.value || '').slice(0, 160), role: node.role?.value || '',
    password: attrs.type?.toLowerCase() === 'password',
    submit: dom.nodeName === 'BUTTON' ? !attrs.type || attrs.type === 'submit' : ['submit', 'image'].includes(attrs.type),
    href: (attrs.href || '').slice(0, 2048), input_type: (attrs.type || '').slice(0, 40) }
}
async function inspect(tabId) {
  await attach(tabId)
  const current = await tab(tabId)
  const { nodes } = await command(tabId, 'Accessibility.getFullAXTree')
  const controls = []
  const refs = new Map()
  const texts = []
  let textLength = 0
  for (const node of nodes) {
    if (node.ignored) continue
    const role = node.role?.value || ''
    const name = node.name?.value || ''
    if (role === 'StaticText' && name && textLength < 16000) {
      const text = name.slice(0, 16000 - textLength)
      texts.push(text); textLength += text.length
    }
    if (controls.length >= 180 || !node.backendDOMNodeId || !['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'tab', 'menuitem'].includes(role)) continue
    try {
      const meta = await describe(tabId, node)
      if (meta.password) continue
      const elementId = String(controls.length + 1)
      refs.set(elementId, { backendNodeId: node.backendDOMNodeId, meta })
      controls.push({ element_id: elementId, ...meta })
    } catch { /* detached/inaccessible node */ }
  }
  const layout = await command(tabId, 'Page.getLayoutMetrics')
  const view = layout.cssVisualViewport || layout.visualViewport
  const ratio = await command(tabId, 'Runtime.evaluate', { expression: 'window.devicePixelRatio', returnByValue: true })
  const deviceScale = Number(ratio.result?.value) || 1
  const capture = await command(tabId, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false,
    clip: { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight,
      scale: Math.min(1, 1280 / (Math.max(view.clientWidth, view.clientHeight) * deviceScale)) } })
  const bytes = Uint8Array.from(atob(capture.data.slice(0, 48)), c => c.charCodeAt(0))
  const header = new DataView(bytes.buffer)
  const width = header.getUint32(16); const height = header.getUint32(20)
  const snapshotId = crypto.randomUUID()
  snapshots.set(tabId, { id: snapshotId, url: current.url, refs, width, height,
    viewportWidth: view.clientWidth, viewportHeight: view.clientHeight, created: Date.now() })
  return { snapshot_id: snapshotId, title: current.title, url: current.url, controls, width, height,
    text: texts.join('\n').slice(0, 16000), _images: [capture.data] }
}
async function snapshotFor(args) {
  const current = await tab(args.tab_id)
  const s = snapshots.get(args.tab_id)
  if (!s || s.id !== args.snapshot_id || s.url !== current.url || Date.now() - s.created > 300000) throw new Error('Page observation is stale; inspect again')
  return s
}
async function validate(args) {
  const s = await snapshotFor(args)
  const ref = s.refs.get(args.element_id)
  if (!ref) throw new Error('Unknown element; inspect again')
  const { nodes } = await command(args.tab_id, 'Accessibility.getPartialAXTree', { backendNodeId: ref.backendNodeId, fetchRelatives: false })
  const node = nodes.find(n => n.backendDOMNodeId === ref.backendNodeId)
  if (!node) throw new Error('Element no longer exists; inspect again')
  const meta = await describe(args.tab_id, node)
  if (JSON.stringify(meta) !== JSON.stringify(ref.meta)) throw new Error('Element changed; inspect again before acting')
  return meta
}
async function clickAt(tabId, x, y) {
  await command(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await command(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
async function dispatch(item) {
  const tabId = item.tab_id
  if (item.op === 'open') {
    const url = new URL(item.url)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an HTTP/HTTPS URL without credentials')
    const created = await chrome.tabs.create({ url: url.href, active: true })
    return { tab_id: created.id, message: 'Tab opened. Inspect it to read its contents.' }
  }
  if (item.op === 'tabs') return { tabs: (await chrome.tabs.query({})).filter(t => /^https?:\/\//.test(t.url || '') && !t.incognito)
    .map(t => ({ tab_id: t.id, title: t.title, url: t.url, active: t.active })) }
  if (item.op === 'inspect') return inspect(tabId)
  await attach(tabId)
  if (item.op === 'navigate') {
    const url = new URL(item.url)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an HTTP/HTTPS URL without credentials')
    snapshots.delete(tabId)
    await chrome.tabs.update(tabId, { url: url.href, active: true })
    return { message: 'Navigation started. Inspect the tab to read its new state.' }
  }
  const s = await snapshotFor(item)
  if (item.op === 'validate') return validate(item)
  await chrome.tabs.update(tabId, { active: true })
  await chrome.windows.update((await tab(tabId)).windowId, { focused: true })
  if (['click', 'fill'].includes(item.op)) {
    const meta = await validate(item)
    if (meta.password) throw new Error('Enter passwords yourself')
    const ref = s.refs.get(item.element_id)
    if (item.op === 'click') {
      const { model } = await command(tabId, 'DOM.getBoxModel', { backendNodeId: ref.backendNodeId })
      const q = model.content
      await clickAt(tabId, (q[0]+q[2]+q[4]+q[6])/4, (q[1]+q[3]+q[5]+q[7])/4)
    } else {
      if (!['textbox', 'searchbox', 'combobox'].includes(meta.role)) throw new Error('Target is not editable')
      if (typeof item.text !== 'string' || item.text.length > 4000) throw new Error('Invalid text')
      await command(tabId, 'DOM.focus', { backendNodeId: ref.backendNodeId })
      await command(tabId, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
      await command(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
      await command(tabId, 'Input.insertText', { text: item.text })
    }
  } else if (item.op === 'click_coordinate') {
    if (!Number.isInteger(item.x) || !Number.isInteger(item.y) || item.x < 0 || item.y < 0 || item.x >= s.width || item.y >= s.height) throw new Error('Coordinates are outside the screenshot')
    await clickAt(tabId, item.x / s.width * s.viewportWidth, item.y / s.height * s.viewportHeight)
  } else if (item.op === 'scroll') {
    await command(tabId, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: s.viewportWidth/2, y: s.viewportHeight/2,
      deltaX: 0, deltaY: Math.max(-10, Math.min(10, item.amount || 1)) * -120 })
  } else if (item.op === 'hotkey') {
    const keys = { 'TAB': ['Tab', 9, 0], 'SHIFT+TAB': ['Tab', 9, 8], 'ENTER': ['Enter', 13, 0], 'ESC': ['Escape', 27, 0],
      'CTRL+A': ['a', 65, 2], 'CTRL+C': ['c', 67, 2], 'CTRL+F': ['f', 70, 2], 'UP': ['ArrowUp', 38, 0],
      'DOWN': ['ArrowDown', 40, 0], 'LEFT': ['ArrowLeft', 37, 0], 'RIGHT': ['ArrowRight', 39, 0] }
    const key = keys[String(item.keys).toUpperCase()]
    if (!key) throw new Error('Unsupported browser shortcut')
    for (const type of ['keyDown', 'keyUp']) await command(tabId, 'Input.dispatchKeyEvent', { type, key: key[0], windowsVirtualKeyCode: key[1], modifiers: key[2] })
  } else throw new Error('Unsupported operation')
  snapshots.delete(tabId)
  return { message: 'Action completed. Inspect again to verify the result.' }
}
async function connect(address, credentials) {
  const url = new URL(address)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password) throw new Error('Engine address must be http://127.0.0.1 with the local engine port')
  clearTimeout(retry)
  if (socket) { socket.onclose = null; socket.close() }
  connected = false
  const ws = new WebSocket(`ws://${url.host}/ws/assistant/browser`)
  socket = ws
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { ws.close(); reject(new Error('Connection timed out')) }, 12000)
    ws.onopen = () => ws.send(JSON.stringify({ ...credentials, name: navigator.userAgent.includes('Edg/') ? 'Microsoft Edge' : 'Google Chrome' }))
    ws.onmessage = async ({ data }) => {
      let request
      try {
        request = JSON.parse(data)
        if (request.type === 'connected') {
          connected = true; lastError = ''; clearTimeout(timeout)
          await chrome.storage.local.set({ address: url.origin, token: request.token })
          // WebSocket traffic keeps a Manifest V3 service worker alive while connected.
          clearInterval(heartbeat); heartbeat = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping' })) }, 20000)
          resolve({ connected: true }); return
        }
        const result = await dispatch(request)
        if (ws.readyState === 1) ws.send(JSON.stringify({ id: request.id, result }))
      } catch (error) {
        if (request?.id && ws.readyState === 1) ws.send(JSON.stringify({ id: request.id, error: error.message }))
      }
    }
    ws.onclose = async (event) => {
      if (socket !== ws) return
      connected = false; clearTimeout(timeout); clearInterval(heartbeat)
      await detachAll()
      lastError = event.code === 1008 ? 'Pairing was rejected. Generate a new code in Orqis.' : 'Engine disconnected; reconnecting when available.'
      reject(new Error(lastError))
      if (event.code === 1008) await chrome.storage.local.remove('token')
      else retry = setTimeout(reconnect, 3000)
    }
    ws.onerror = () => { lastError = 'Cannot reach the local Orqis engine' }
  })
}
async function reconnect() {
  if (connected || socket?.readyState === 0) return
  const { address, token } = await chrome.storage.local.get(['address', 'token'])
  if (address && token) { try { await connect(address, { token }) } catch { /* retry through onclose */ } }
}
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  ;(async () => {
    try {
      if (message.type === 'status') return { connected, error: lastError }
      if (message.type === 'pair') {
        if (!/^\d{6}$/.test(message.code)) throw new Error('Enter the six-digit pairing code')
        return await connect(message.address, { code: message.code })
      }
      if (message.type === 'disconnect') {
        clearTimeout(retry); clearInterval(heartbeat)
        if (socket) { socket.onclose = null; socket.close(); socket = null }
        connected = false; await chrome.storage.local.remove('token'); await detachAll(); return { connected: false }
      }
      throw new Error('Unknown request')
    } catch (error) { return { error: error.message } }
  })().then(respond)
  return true
})
chrome.alarms.create('orqis-reconnect', { periodInMinutes: 1 })
chrome.alarms.onAlarm.addListener(() => reconnect())
chrome.runtime.onStartup.addListener(reconnect)
reconnect()
