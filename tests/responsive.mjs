import { chromium, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { browserOptions } from './browser.mjs'

// Every API call is fulfilled locally. This visual audit never touches live data.
const url = process.env.ACPC_TEST_URL || 'http://localhost:5173'
const artifacts = fileURLToPath(new URL('../../.recovery/verification/responsive/', import.meta.url))
await mkdir(artifacts, { recursive: true })
const sizes = [[320, 568], [360, 640], [390, 844], [844, 390], [1024, 768], [1280, 720], [1920, 1080]]
const longName = 'Alexandria Abdulrahman Mohammed ElSayed Hassan'
const unbrokenName = 'AbdulrahmanMohammedElSayedHassanMostafaIbrahim'
const roles = { admin: 'Admin', usher: 'Usher', volunteer: 'MC Volunteer' }
const people = [
  { id: 'admin', name: longName, role: 'admin', gender: 'Male', available: true },
  { id: 'usher', name: longName, role: 'usher', gender: 'Female', available: true },
  { id: 'volunteer', name: longName, role: 'volunteer', gender: 'Male', available: true },
  { id: 'long-volunteer', name: unbrokenName, role: 'volunteer', gender: 'Male', available: true },
  ...Array.from({ length: 8 }, (_, index) => ({ id: `person-${index}`, name: `${index % 2 ? longName : 'Mohamed Saafan'} ${index + 1}`, role: index % 3 ? 'volunteer' : 'usher', gender: index % 2 ? 'Female' : 'Male', available: index % 3 !== 0 })),
]
// Four live requests, then one done and one cancelled for the folded list below them.
const requests = Array.from({ length: 6 }, (_, index) => ({
  id: `request-${index}`, team: index % 2 ? `${201 + index}` : '123456789012345678901234567890', gender: 'Male', need: index % 2 ? 'Bathroom' : 'Prayer', needsWudhu: index % 2 === 0,
  status: ['assigned', 'picked_up', 'assigned', 'picked_up', 'done', 'cancelled'][index], volunteerId: 'volunteer',
  personCount: [3, 1, 2, 1, 3, 2][index], ...(index % 2 ? {} : { note: index ? 'المشارك في الصف الأخير، يحتاج مساعدة في المشي' : `Seat B12 near the stage door, uses crutches ${'x'.repeat(60)}` }), createdById: 'usher', createdAt: '2026-12-09T14:20:00.000Z',
  events: [{ type: 'Request created', at: '2026-12-09T14:20:00.000Z', by: longName }, { type: 'Assigned automatically', at: '2026-12-09T14:20:00.000Z', by: 'System' }],
}))
const reports = [], errors = []
const browser = await chromium.launch(browserOptions)
async function inspect(page, screen, width, height) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('.developed-by')).toHaveText('Developed by: Mohamed Sameh')
  await expect(page.locator('.developed-by')).toBeInViewport({ ratio: 1 })
  const result = await page.evaluate(() => {
    const dialog = document.querySelector('dialog[open]')
    const root = dialog || document.querySelector('.dashboard-shell')
    const rect = root.getBoundingClientRect()
    const scope = dialog ? [...dialog.querySelectorAll('*')] : [...document.querySelectorAll('.dashboard-shell *')]
    const protrusions = scope.filter((element) => {
      const r = element.getBoundingClientRect(), style = getComputedStyle(element)
      return r.width && r.height && style.visibility !== 'hidden' && !element.matches('.sr-only') && (r.left < Math.max(0, rect.left) - 1 || r.right > Math.min(innerWidth, rect.right) + 1)
    }).map((element) => ({ element: `${element.tagName.toLowerCase()}.${element.className}`, text: element.textContent.trim().slice(0, 85), left: Math.round(element.getBoundingClientRect().left), right: Math.round(element.getBoundingClientRect().right) }))
    return {
      pageOverflow: document.documentElement.scrollWidth - innerWidth,
      dialogOverflow: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
      dialogBounds: dialog ? { top: rect.top, bottom: rect.bottom, scrollHeight: dialog.scrollHeight, clientHeight: dialog.clientHeight } : null,
      protrusions: protrusions.slice(0, 12),
      smallControls: scope.filter((el) => el.matches('button, input:not([type=checkbox]), select') && el.getBoundingClientRect().height && el.getBoundingClientRect().height < 40).slice(0, 8).map((el) => ({ element: el.id || el.className, height: Math.round(el.getBoundingClientRect().height) })),
    }
  })
  reports.push({ screen, width, height, ...result })
  await page.screenshot({ path: path.join(artifacts, `${screen}-${width}x${height}.png`) })
  if (result.dialogBounds) {
    const lastAction = page.locator('dialog .modal-actions button').last()
    await lastAction.scrollIntoViewIfNeeded()
    const reachable = await lastAction.evaluate((element) => {
      const rect = element.getBoundingClientRect(), dialogRect = element.closest('dialog').getBoundingClientRect()
      return rect.top >= Math.max(0, dialogRect.top) && rect.bottom <= Math.min(innerHeight, dialogRect.bottom) + 1
    })
    reports.at(-1).actionsReachable = reachable
    if (!reachable) console.log('ISSUE', JSON.stringify({ screen, width, height, actionsReachable: false }))
    if (width === 320 || width === 844) await page.screenshot({ path: path.join(artifacts, `${screen}-actions-${width}x${height}.png`) })
    await page.locator('dialog').evaluate((element) => { element.scrollTop = 0 })
  }
  if (result.pageOverflow > 1 || result.dialogOverflow > 1 || result.protrusions.length) console.log('ISSUE', JSON.stringify({ screen, width, height, ...result }))
}
async function inspectSizes(page, screen) {
  for (const [width, height] of sizes) await inspect(page, screen, width, height)
}
async function signIn(role) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const db = structuredClone({ people, requests, emergency: true })
  let nextId = 0
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname
    const body = route.request().postDataJSON()
    let result
    if (pathname === '/api/login') result = { token: 'a'.repeat(64), person: people.find((person) => person.id === role) }
    else if (pathname === '/api/state') result = db
    else if (pathname === '/api/people') {
      result = { ...body, id: `generated-${++nextId}`, available: true, passcode: String(4000 + nextId) }
      db.people.push(result)
    } else if (pathname === '/api/people/bulk') {
      result = { added: body.people.map((person) => ({ ...person, id: `generated-${++nextId}`, available: true, passcode: String(4000 + nextId) })), rejected: [] }
      db.people.push(...result.added)
    } else if (pathname === '/api/logout') result = { ok: true }
    else if (pathname === '/api/health') result = { status: 'ok' }
    else if (/^\/api\/people\/[^/]+\/passcode$/.test(pathname)) result = { id: decodeURIComponent(pathname.split('/')[3]), passcode: '4321' }
    else throw new Error(`Unexpected API route in read-only visual audit: ${pathname}`)
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) })
  })
  await page.goto(url)
  await page.getByRole('button', { name: roles[role], exact: true }).click()
  await page.locator('#passcode').fill('1234')
  await page.locator('#submit-login').click()
  await expect(page.locator('.live-dot')).toHaveText('Live')
  return page
}
try {
  const admin = await signIn('admin')
  await admin.locator('.request-timeline').first().evaluate((element) => { element.open = true })
  await expect(admin.locator('#finished-count')).toHaveText('2')
  await admin.locator('#finished-requests').evaluate((element) => { element.open = true })
  await inspectSizes(admin, 'admin-dashboard')
  for (const [width, height] of sizes) {
    await admin.setViewportSize({ width, height })
    await admin.locator('.staff-panel').scrollIntoViewIfNeeded()
    await inspect(admin, 'admin-people', width, height)
  }
  await admin.locator('.staff-row').filter({ hasText: unbrokenName }).locator('[data-action=passcode]').click()
  await expect(admin.locator('dialog .generated-passcode')).toHaveValue('4321')
  await inspectSizes(admin, 'person-passcode')
  await admin.locator('[data-done]').click()
  await admin.locator('#add-person').click()
  await inspectSizes(admin, 'add-person')
  await admin.locator('#person-name').fill(longName)
  await admin.locator('dialog .modal-confirm').click()
  await expect(admin.locator('.generated-passcode')).toBeVisible()
  await inspectSizes(admin, 'created-credential')
  await admin.locator('[data-done]').click()
  await admin.locator('#bulk-add-person').click()
  await inspectSizes(admin, 'bulk-add')
  await admin.locator('.bulk-person [name=name]').nth(0).fill(longName)
  await admin.locator('.bulk-person [name=name]').nth(1).fill(unbrokenName)
  await admin.locator('dialog .modal-confirm').click()
  await expect(admin.locator('.generated-passcode')).toHaveCount(2)
  await inspectSizes(admin, 'bulk-credentials')
  await admin.locator('[data-done]').click()
  await admin.locator('#staff-select-all').check()
  await admin.locator('#delete-selected').click()
  await inspectSizes(admin, 'bulk-delete-confirm')
  await admin.locator('dialog [data-close]').click()
  await admin.context().close()
  for (const role of ['usher', 'volunteer']) {
    const page = await signIn(role)
    await expect(page.locator('.instructions-modal')).toBeVisible()
    await inspectSizes(page, `${role}-instructions`)
    await page.getByRole('button', { name: 'I understand' }).click()
    if (role === 'usher') {
      await page.locator('[name=need]').selectOption('Prayer')
      await page.getByLabel('Needs Wudhu before prayer').check()
      await page.locator('[name=team]').fill('123456789012345678901234567890')
      await page.getByRole('radio', { name: '3', exact: true }).check()
      await page.getByLabel('Note (optional)').fill(`Seat B12 near the stage door ${'x'.repeat(80)}`)
    }
    await page.locator('.request-timeline').first().evaluate((element) => { element.open = true })
    await page.evaluate(() => scrollTo(0, 0))
    await inspectSizes(page, `${role}-dashboard`)
    await page.context().close()
  }
  await writeFile(path.join(artifacts, 'report.json'), JSON.stringify({ reports, errors }, null, 2))
  const issues = reports.filter((item) => item.pageOverflow > 1 || item.dialogOverflow > 1 || item.protrusions.length || item.actionsReachable === false)
  console.log(`Audited ${reports.length} viewport/screen combinations; ${issues.length} overflow findings; ${errors.length} browser exceptions.`)
  if (issues.length || errors.length) process.exitCode = 1
} finally {
  await browser.close()
}
