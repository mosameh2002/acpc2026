import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'

test('push displays a notification and tapping focuses the inbox without reloading an active login', async () => {
  const handlers = {}, shown = [], messages = [], opened = []
  let focused = 0, closed = 0
  const client = { url: 'https://acpc.example/', postMessage: (data) => messages.push(data), focus: async () => { focused++ } }
  const self = { location: { origin: 'https://acpc.example' }, addEventListener: (name, fn) => { handlers[name] = fn }, registration: { showNotification: async (...args) => { shown.push(args) } }, clients: { matchAll: async () => [client], openWindow: async (url) => { opened.push(url) } } }
  vm.runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL })
  let done
  handlers.push({ data: { json: () => ({ id: 'n1', title: 'New task', body: 'Team 42', url: 'https://untrusted.example/' }) }, waitUntil: (promise) => { done = promise } }); await done
  assert.equal(shown[0][0], 'New task'); assert.equal(shown[0][1].tag, 'acpc-n1'); assert.equal(shown[0][1].data.url, '/#notifications')
  assert.equal(messages[0].type, 'acpc-notification')
  const click = () => handlers.notificationclick({ notification: { close: () => { closed++ } }, waitUntil: (promise) => { done = promise } })
  click(); await done; assert.equal(messages[1].type, 'acpc-open-notifications'); assert.equal(focused, 1); assert.equal(opened.length, 0)
  self.clients.matchAll = async () => []; click(); await done
  assert.deepEqual(opened, ['https://acpc.example/#notifications']); assert.equal(closed, 2)
})
