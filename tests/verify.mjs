import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { browserOptions } from './browser.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const temporary = await mkdtemp(path.join(tmpdir(), 'acpc-browser-test-'))
const artifacts = path.join(root, '.recovery/verification')
await mkdir(artifacts, { recursive: true })
const productionDataFile = path.join(root, 'acpc-movement-backend/data.json')
const readOriginalData = () => readFile(productionDataFile, 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return null
  throw error
})
const original = await readOriginalData()
const people = [
  { id: 'admin', name: 'Test Admin', role: 'admin', gender: 'Male', passcode: '919191', available: true },
  { id: 'usher', name: 'Test Usher', role: 'usher', gender: 'Male', passcode: '818181', available: true },
  { id: 'male', name: 'Test MC Male', role: 'volunteer', gender: 'Male', passcode: '717171', available: true },
  { id: 'female', name: 'Test MC Female', role: 'volunteer', gender: 'Female', passcode: '616161', available: true },
]
const dataFile = path.join(temporary, 'data.json')
await writeFile(dataFile, JSON.stringify({ people, requests: [], emergency: false, events: [] }))
const child = spawn(process.execPath, [path.join(root, 'acpc-movement-backend/src/server.js')], { env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: '', PGHOST: '', PORT: '0', DATA_FILE: dataFile }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let browser
try {
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Backend did not start')), 10000)
    child.stdout.on('data', (chunk) => { const found = chunk.toString().match(/http:\/\/localhost:\d+/); if (found) { clearTimeout(timeout); resolve(found[0]) } })
    child.once('exit', (code) => { clearTimeout(timeout); reject(new Error(`Backend exited ${code}`)) })
  })
  browser = await chromium.launch({ ...browserOptions, args: ['--autoplay-policy=no-user-gesture-required'] })
  const errors = []
  const visual = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await visual.addInitScript(() => {
    const NativeAudio = window.Audio
    window.Audio = function (...args) { const audio = new NativeAudio(...args); window.__introAudio = audio; return audio }
    window.Audio.prototype = NativeAudio.prototype
  })
  visual.on('pageerror', (error) => errors.push(error.message))
  // These checks replay the intro, which otherwise plays once per device.
  await visual.addInitScript(() => localStorage.removeItem('acpc-intro-seen'))
  await visual.goto(url)
  await visual.evaluate(() => document.fonts.ready)
  await visual.reload({ waitUntil: 'domcontentloaded' })
  await expect(visual.locator('.sound-toggle')).toHaveCount(0)
  await visual.waitForTimeout(3300)
  assert.equal(await visual.evaluate(() => window.__introAudio.paused), false)
  assert.ok(await visual.evaluate(() => window.__introAudio.currentTime > 2))
  await expect(visual.locator('.stage .logo')).toHaveCSS('opacity', '1')
  await expect(visual.locator('.login-preview')).toHaveCSS('visibility', 'hidden')
  await visual.screenshot({ path: path.join(artifacts, 'intro-desktop.png') })
  await visual.waitForTimeout(3400)
  await expect(visual.locator('.stage')).toHaveCSS('visibility', 'hidden')
  await expect(visual.getByRole('button', { name: 'Admin', exact: true })).toBeVisible()
  await visual.mouse.click(20, 20)
  assert.equal(await visual.evaluate(() => window.__introAudio.paused), true, 'A background click must stop remaining music after the animation')
  await expect(visual.getByRole('button', { name: /replay/i })).toHaveCount(0)
  assert.equal(await visual.locator('.balloon').count(), 32)
  const duration = await visual.evaluate(() => new Promise((resolve, reject) => { const audio = new Audio('/assets/intro.mp3'); audio.onloadedmetadata = () => resolve(audio.duration); audio.onerror = reject }))
  assert.ok(Math.abs(duration - 9.322) < 0.1)
  await visual.screenshot({ path: path.join(artifacts, 'roles-desktop.png') })
  await visual.reload({ waitUntil: 'domcontentloaded' })
  await expect(visual.locator('.login-preview')).toHaveCSS('visibility', 'hidden')
  await visual.mouse.click(20, 20)
  await expect(visual.locator('.stage')).toHaveCSS('visibility', 'hidden', { timeout: 500 })
  await expect(visual.getByRole('button', { name: 'Admin', exact: true })).toBeVisible({ timeout: 500 })
  await expect(visual.getByRole('button', { name: 'Admin', exact: true })).toHaveCSS('opacity', '1')
  assert.equal(await visual.evaluate(() => window.__introAudio.paused), true)
  await visual.waitForTimeout(150)
  assert.equal(await visual.evaluate(() => window.__introAudio.paused), true, 'Pending playback must not restart audio after skipping')
  await expect(visual.locator('#submit-login')).toHaveCount(0)
  for (const key of ['Enter', 'Space']) {
    await visual.reload({ waitUntil: 'domcontentloaded' })
    await visual.keyboard.press(key)
    await expect(visual.getByRole('button', { name: 'Admin', exact: true })).toBeVisible({ timeout: 500 })
    assert.equal(await visual.evaluate(() => window.__introAudio.paused), true)
    await expect(visual.locator('#submit-login')).toHaveCount(0)
  }
  await visual.getByRole('button', { name: 'Admin', exact: true }).click()
  await expect(visual.locator('#submit-login')).toBeVisible()
  await visual.locator('#passcode').fill('wrong')
  await visual.locator('#submit-login').click()
  await expect(visual.locator('#login-error')).toContainText('Invalid passcode')
  await visual.locator('#cancel-login').click()
  await expect(visual.getByRole('button', { name: 'Admin', exact: true })).toBeVisible({ timeout: 500 })
  console.log('PASS natural cinematic intro/audio, immediate click and keyboard skip, stopped music, role handoff, invalid login, immediate Back')

  for (const [width, height] of [[390, 844], [360, 640], [1440, 900]]) {
    await visual.setViewportSize({ width, height })
    const overflow = await visual.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(overflow <= 1, `horizontal overflow at ${width}: ${overflow}`)
    if (width === 390) await visual.screenshot({ path: path.join(artifacts, 'roles-mobile.png'), fullPage: true })
    await visual.getByRole('button', { name: 'Admin', exact: true }).click()
    await expect(visual.locator('#submit-login')).toBeInViewport()
    await expect(visual.locator('#cancel-login')).toBeInViewport()
    if (width === 390) await visual.screenshot({ path: path.join(artifacts, 'login-mobile.png'), fullPage: true })
    await visual.locator('#cancel-login').click()
  }
  console.log('PASS desktop and mobile roles/inline login, no horizontal overflow')

  async function signIn(role, passcode, mobile = false) {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    const fixture = people.find((person) => person.passcode === passcode)
    if (fixture && role !== 'Admin') await context.addInitScript(({ role, id }) => localStorage.setItem(`instructions-read-${role}-${id}`, 'true'), fixture)
    const page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(url); await page.getByRole('button', { name: role, exact: true }).click()
    await page.locator('#passcode').fill(passcode); await page.locator('#submit-login').click()
    await expect(page.locator('.dashboard-shell')).toBeVisible()
    if (role !== 'Admin') {
      const instructions = page.locator('dialog')
      const name = (await page.locator('.dashboard-header small').innerText()).split(' · ').slice(1).join(' · ')
      await expect(instructions.locator('.instructions-thanks')).toContainText(name)
      await expect(instructions.locator('.instructions-thanks')).toContainText(/thank/i)
      if (role === 'MC Volunteer') {
        await expect(instructions).toContainText(/website/i)
        await expect(instructions).toContainText(/emergency/i)
        await expect(instructions).toContainText(/pick up all old requests first/i)
        await expect(instructions).toContainText(/concentrat|focus/i)
        await expect(instructions).toContainText('Pick up')
        await expect(instructions).toContainText('Done')
      } else {
        await expect(instructions).toContainText(/team/i)
        await expect(instructions).toContainText(/gender/i)
        await expect(instructions).toContainText(/reason/i)
        await expect(instructions).toContainText(/correct|check|accur/i)
      }
      const thankYou = await instructions.locator('.instructions-thanks').boundingBox()
      const acknowledge = await page.getByRole('button', { name: 'I understand' }).boundingBox()
      assert.ok(thankYou && acknowledge && thankYou.y < acknowledge.y, 'Personalized thanks must appear before acknowledgment')
      if (name === 'Test Usher' || name === 'Test MC Male') await page.screenshot({ path: path.join(artifacts, role === 'Usher' ? 'usher-instructions-mobile.png' : 'volunteer-instructions-mobile.png'), fullPage: true })
      await page.getByRole('button', { name: 'I understand' }).click()
    } else await expect(page.locator('dialog')).toHaveCount(0)
    return page
  }
  const generatedCodes = new Set()
  async function readGeneratedCode(page, name, role) {
    const credential = page.locator('dialog .created-credential').filter({ hasText: name })
    await expect(credential).toBeVisible()
    await expect(credential).toContainText(role)
    await expect(credential).toHaveAttribute('data-person-id', /\S+/)
    const input = credential.locator('.generated-passcode')
    await expect(input).toHaveAttribute('readonly', '')
    const passcode = await input.inputValue()
    assert.match(passcode, /^\d{4}$/, `Expected a generated four-digit passcode for ${name}`)
    assert.ok(!generatedCodes.has(passcode), 'New team members must receive unique passcodes')
    generatedCodes.add(passcode)
    return passcode
  }
  async function verifyGeneratedLogin(role, passcode, name) {
    const page = await signIn(role, passcode, true)
    await expect(page.locator('.dashboard-header')).toContainText(name)
    await expect(page.locator('.dashboard-header h1')).toHaveText(role === 'Usher' ? 'Create request' : 'My tasks')
    await page.getByRole('button', { name: 'Logout', exact: true }).click()
    await expect(page.getByRole('button', { name: role, exact: true })).toBeVisible()
    await page.context().close()
  }
  const admin = await signIn('Admin', '919191')
  const usher = await signIn('Usher', '818181', true)
  const volunteer = await signIn('MC Volunteer', '717171', true)
  const needsWudhu = usher.locator('[name=needsWudhu]')
  await expect(usher.locator('[name=need] option[value=Wudhu]')).toHaveCount(0)
  await expect(usher.locator('#prayer-options')).toBeHidden()
  await usher.locator('[name=team]').fill('42')
  await usher.locator('[name=need]').selectOption('Prayer')
  await expect(usher.getByLabel('Needs Wudhu before prayer')).toBeVisible()
  await needsWudhu.check()
  await usher.locator('[name=need]').selectOption('Bathroom')
  await expect(usher.locator('#prayer-options')).toBeHidden()
  await expect(needsWudhu).not.toBeChecked()
  await usher.locator('[name=need]').selectOption('Prayer')
  await expect(needsWudhu).not.toBeChecked()
  await needsWudhu.check()
  await usher.getByRole('button', { name: 'Create request', exact: true }).click()
  await expect(volunteer.locator('.task-card')).toContainText('Team 42', { timeout: 8000 })
  await expect(volunteer.locator('.task-card')).toContainText('Prayer + Wudhu')
  await expect(admin.locator('.admin-request')).toContainText('Team 42', { timeout: 8000 })
  await expect(admin.locator('.admin-request')).toContainText('Prayer + Wudhu')
  await expect(usher.locator('#recent-requests')).toContainText('Prayer + Wudhu')
  await expect(usher.locator('#recent-requests')).toContainText('Test MC Male')
  await expect(usher.locator('#prayer-options')).toBeHidden()
  await expect(needsWudhu).not.toBeChecked()
  await volunteer.getByRole('button', { name: 'Pick up', exact: true }).click()
  await expect(admin.locator('.request-status')).toHaveText('picked up', { timeout: 8000 })
  await volunteer.screenshot({ path: path.join(artifacts, 'volunteer-mobile.png'), fullPage: true })
  await volunteer.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(admin.locator('.request-status')).toHaveText('done', { timeout: 8000 })
  await expect(usher.locator('#recent-requests')).toContainText('done', { timeout: 8000 })
  console.log('PASS optional Wudhu under Prayer, reset when switching request type, multi-device Prayer + Wudhu → assignment → pickup → done')
  // A finished request leaves the live list for its own folded list below it.
  await expect(admin.locator('#admin-request-list .admin-request')).toHaveCount(0)
  await expect(admin.locator('#admin-request-list')).toContainText('No active requests')
  await expect(admin.locator('#finished-count')).toHaveText('1')
  const finishedRow = admin.locator('#finished-request-list .admin-request').filter({ hasText: 'Team 42' })
  await expect(finishedRow).toBeHidden()
  await admin.locator('#finished-requests > summary').click()
  await expect(finishedRow).toBeVisible()
  await expect(finishedRow.locator('select')).toBeDisabled()
  await expect(finishedRow.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  console.log('PASS done requests move out of the live list into their own folded list')

  await admin.locator('#add-person').click()
  await admin.locator('#person-name').fill('Added Volunteer')
  await admin.locator('#person-role').selectOption('volunteer')
  await admin.locator('#person-gender').selectOption('Male')
  await expect(admin.locator('#person-code')).toHaveCount(0)
  await expect(admin.getByRole('button', { name: 'Generate passcode', exact: true })).toHaveCount(0)
  await admin.locator('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  await expect(admin.locator('dialog')).toContainText('Team member added')
  const addedVolunteerCode = await readGeneratedCode(admin, 'Added Volunteer', 'MC Volunteer')
  await expect(admin.locator('dialog').getByRole('button', { name: /Copy passcode/ })).toBeVisible()
  await expect(admin.locator('#staff-list')).toContainText('Added Volunteer')
  await admin.locator('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await verifyGeneratedLogin('MC Volunteer', addedVolunteerCode, 'Added Volunteer')

  await admin.locator('#add-person').click()
  await admin.locator('#person-name').fill('Added Usher')
  await admin.locator('#person-role').selectOption('usher')
  await admin.locator('#person-gender').selectOption('Female')
  await admin.locator('dialog').getByRole('button', { name: 'Add', exact: true }).click()
  const addedUsherCode = await readGeneratedCode(admin, 'Added Usher', 'Usher')
  await admin.locator('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(admin.locator('.staff-row').filter({ hasText: 'Added Usher' })).toContainText('Usher · Female')
  await verifyGeneratedLogin('Usher', addedUsherCode, 'Added Usher')
  console.log('PASS single volunteer and usher creation, unique generated four-digit passcodes, correct role login/logout')

  await usher.locator('[name=team]').fill('43')
  await usher.locator('[name=need]').selectOption('Prayer')
  await needsWudhu.check()
  await usher.getByRole('button', { name: 'Create request', exact: true }).click()
  const second = admin.locator('.admin-request').filter({ hasText: 'Team 43' })
  await expect(second).toBeVisible({ timeout: 8000 })
  await expect(second).toContainText('Prayer + Wudhu')
  await expect(second).toContainText('Assigned volunteer')
  await second.locator('select').selectOption({ label: 'Added Volunteer' })
  await expect(usher.locator('.request-row').filter({ hasText: 'Team 43' })).toContainText('Added Volunteer', { timeout: 8000 })
  await expect(usher.locator('.request-row').filter({ hasText: 'Team 43' })).toContainText('Prayer + Wudhu')
  await expect(second).toContainText('Prayer + Wudhu')
  const reassignedVolunteer = await signIn('MC Volunteer', addedVolunteerCode, true)
  await expect(reassignedVolunteer.locator('.task-card').filter({ hasText: 'Team 43' })).toContainText('Prayer + Wudhu')
  await expect(volunteer.locator('.task-card').filter({ hasText: 'Team 43' })).toHaveCount(0, { timeout: 8000 })
  await second.getByRole('button', { name: 'Cancel', exact: true }).click()
  await admin.getByRole('button', { name: 'Cancel request', exact: true }).click()
  await expect(second.locator('.request-status')).toHaveText('cancelled')
  await expect(reassignedVolunteer.locator('.task-card')).toHaveCount(0, { timeout: 8000 })
  await reassignedVolunteer.context().close()
  const member = admin.locator('.staff-row').filter({ hasText: 'Added Volunteer' })
  await member.locator('[data-action=delete]').click()
  await admin.locator('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(member).toHaveCount(0)
  await admin.locator('#emergency-button').click()
  await expect(volunteer.locator('.emergency-banner')).toBeVisible({ timeout: 8000 })
  await admin.locator('#emergency-button').click()
  await expect(volunteer.locator('.emergency-banner')).toHaveCount(0, { timeout: 8000 })
  await admin.locator('#bulk-add-person').click()
  await expect(admin.locator('dialog')).toContainText('Bulk add team members')
  const rows = admin.locator('.bulk-person')
  await rows.nth(0).locator('[name=name]').fill('Bulk Volunteer')
  await rows.nth(0).locator('[name=role]').selectOption('volunteer')
  await rows.nth(1).locator('[name=name]').fill('Bulk Usher')
  await rows.nth(1).locator('[name=role]').selectOption('usher')
  await rows.nth(1).locator('[name=gender]').selectOption('Female')
  await expect(rows.locator('[name=passcode]')).toHaveCount(0)
  await admin.locator('dialog button[type=submit]').click()
  await expect(admin.locator('dialog .created-credential')).toHaveCount(2)
  const bulkVolunteerCode = await readGeneratedCode(admin, 'Bulk Volunteer', 'MC Volunteer')
  const bulkUsherCode = await readGeneratedCode(admin, 'Bulk Usher', 'Usher')
  await expect(admin.locator('dialog').getByRole('button', { name: /Copy passcode/ })).toBeVisible()
  await admin.locator('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await expect(admin.locator('.staff-row').filter({ hasText: 'Bulk Volunteer' })).toContainText('MC Volunteer · Male')
  await expect(admin.locator('.staff-row').filter({ hasText: 'Bulk Usher' })).toContainText('Usher · Female')
  await verifyGeneratedLogin('MC Volunteer', bulkVolunteerCode, 'Bulk Volunteer')
  await verifyGeneratedLogin('Usher', bulkUsherCode, 'Bulk Usher')
  console.log('PASS mixed-role bulk creation and generated-code login, staff deletion, reassignment/cancellation, emergency synchronization')
  await expect(admin.locator('[data-person-select=admin]')).toHaveCount(0)
  await admin.locator('#staff-search').fill('Bulk')
  await expect(admin.locator('.staff-row')).toHaveCount(2)
  await admin.locator('#staff-select-all').check()
  await expect(admin.locator('#delete-selected')).toHaveText('Delete selected (2)')
  await admin.locator('#staff-role-filter').selectOption('usher')
  await expect(admin.locator('.staff-row')).toHaveCount(1)
  await expect(admin.locator('.staff-row')).toContainText('Bulk Usher')
  await expect(admin.locator('#delete-selected')).toHaveText('Delete selected (2)')
  await admin.locator('#clear-selection').click()
  await expect(admin.locator('[data-person-select]:checked')).toHaveCount(0)
  await admin.locator('#staff-role-filter').selectOption('all')
  await admin.locator('#staff-select-all').check()
  await admin.locator('#staff-search').fill('no-such-person')
  await expect(admin.locator('.staff-row')).toHaveCount(0)
  await expect(admin.locator('#delete-selected')).toHaveText('Delete selected (2)')
  await admin.locator('#staff-search').fill('')
  await admin.locator('#delete-selected').click()
  await expect(admin.locator('dialog h2')).toHaveText('Delete 2 team members?')
  await expect(admin.locator('dialog')).toContainText('Bulk Volunteer')
  await expect(admin.locator('dialog')).toContainText('Bulk Usher')
  await admin.locator('dialog [data-close]').click()
  await expect(admin.locator('.staff-row').filter({ hasText: 'Bulk Volunteer' })).toHaveCount(1)
  await expect(admin.locator('.staff-row').filter({ hasText: 'Bulk Usher' })).toHaveCount(1)
  await admin.screenshot({ path: path.join(artifacts, 'admin-people-desktop.png'), fullPage: true })
  await admin.setViewportSize({ width: 390, height: 844 })
  await admin.screenshot({ path: path.join(artifacts, 'admin-people-mobile.png'), fullPage: true })
  assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Admin people management must fit mobile')
  await admin.locator('#delete-selected').click()
  await admin.locator('dialog .modal-confirm').click()
  await expect(admin.locator('dialog')).toHaveCount(0)
  await expect(admin.locator('.staff-row').filter({ hasText: 'Bulk Volunteer' })).toHaveCount(0)
  await expect(admin.locator('.staff-row').filter({ hasText: 'Bulk Usher' })).toHaveCount(0)
  await expect(admin.locator('.staff-row').filter({ hasText: 'Test Usher' })).toHaveCount(1)
  await expect(admin.locator('.staff-row').filter({ hasText: 'Test MC Male' })).toHaveCount(1)
  for (const [role, passcode] of [['volunteer', bulkVolunteerCode], ['usher', bulkUsherCode]]) {
    const response = await admin.request.post(`${url}/api/login`, { data: { role, passcode } })
    assert.equal(response.status(), 401, 'Deleted team members must not be able to sign in')
  }
  await admin.setViewportSize({ width: 1440, height: 900 })
  console.log('PASS staff search/filter, selection across filters, cancel and confirm bulk deletion, preserved survivors, revoked deleted credentials, mobile layout')
  // Passcodes never travel with the shared state: the admin opens one by tapping a name or its avatar.
  const maleRow = admin.locator('.staff-row').filter({ hasText: 'Test MC Male' })
  await maleRow.locator('.staff-avatar').click()
  await expect(admin.locator('dialog h2')).toHaveText('Passcode')
  await expect(admin.locator('dialog .created-credential')).toContainText('Test MC Male')
  await expect(admin.locator('dialog .generated-passcode')).toHaveValue('717171')
  await admin.locator('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  await admin.locator('.staff-row').filter({ hasText: 'Test Usher' }).locator('[data-action=passcode]').click()
  await expect(admin.locator('dialog .generated-passcode')).toHaveValue('818181')
  await admin.locator('dialog').getByRole('button', { name: 'Done', exact: true }).click()
  // A volunteer holds one active request until the admin raises the capacity; waiting requests then move at once.
  const capacity = maleRow.getByLabel('Capacity for Test MC Male')
  await expect(capacity).toHaveValue('1')
  for (const team of ['51', '52']) {
    await usher.locator('[name=team]').fill(team)
    await usher.getByRole('button', { name: 'Create request', exact: true }).click()
    await expect(admin.locator('.admin-request').filter({ hasText: `Team ${team}` })).toBeVisible({ timeout: 8000 })
  }
  const waiting = admin.locator('.admin-request').filter({ hasText: 'Team 52' })
  await expect(admin.locator('.admin-request').filter({ hasText: 'Team 51' }).locator('select')).toHaveValue('male')
  await expect(waiting.locator('.request-status')).toHaveText('pending')
  // Test MC Male already has Team 51, so the waiting request does not offer that volunteer until the capacity is raised.
  await expect(admin.locator('.admin-request').filter({ hasText: 'Team 51' }).locator('select option:checked')).toHaveText('Test MC Male')
  await expect(waiting.locator('select option', { hasText: 'Test MC Male' })).toHaveCount(0)
  await expect(waiting.locator('select option:disabled')).toHaveText('No free male volunteer')
  await capacity.selectOption('2')
  await expect(admin.locator('.notice-region')).toContainText('Test MC Male can now take up to 2 requests at once.')
  await expect(waiting.locator('select')).toHaveValue('male', { timeout: 8000 })
  await expect(volunteer.locator('.task-card')).toHaveCount(2, { timeout: 8000 })
  await admin.reload()
  await expect(admin.locator('.staff-row').filter({ hasText: 'Test MC Male' }).getByLabel('Capacity for Test MC Male')).toHaveValue('2')
  for (const team of ['51', '52']) {
    await admin.locator('.admin-request').filter({ hasText: `Team ${team}` }).getByRole('button', { name: 'Cancel', exact: true }).click()
    await admin.getByRole('button', { name: 'Cancel request', exact: true }).click()
  }
  await expect(volunteer.locator('.task-card')).toHaveCount(0, { timeout: 8000 })
  console.log('PASS tapping a name or avatar shows its passcode; capacity holds extra requests until the admin raises it')
  // The server creates the request but its answer is lost; the second tap must not create a duplicate.
  let dropped = false
  await usher.route('**/api/requests', async (route) => {
    if (dropped || route.request().method() !== 'POST') return route.fallback()
    dropped = true; await route.fetch(); await route.abort('connectionreset')
  })
  await usher.locator('[name=team]').fill('61')
  const createRequest = usher.getByRole('button', { name: 'Create request', exact: true })
  await createRequest.click()
  await expect(usher.locator('#request-form .form-error')).toContainText('Cannot reach the server')
  await createRequest.click()
  await expect(usher.locator('[name=team]')).toHaveValue('')
  await usher.unroute('**/api/requests')
  const retried = admin.locator('.admin-request').filter({ hasText: 'Team 61' })
  await expect(retried).toHaveCount(1, { timeout: 8000 })
  await usher.waitForTimeout(2500)
  await expect(retried).toHaveCount(1)
  await retried.getByRole('button', { name: 'Cancel', exact: true }).click()
  await admin.getByRole('button', { name: 'Cancel request', exact: true }).click()
  await expect(retried.locator('.request-status')).toHaveText('cancelled')
  console.log('PASS a request whose answer was lost is created once when tapped again')
  {
    // The browser may translate the page, e.g. into Arabic, as Chrome does: options get the translated words,
    // other text is wrapped in <font> elements, and content added later is translated too.
    const translate = (page) => page.evaluate(() => {
      const words = { Male: 'ذكر', Female: 'أنثى', Smoking: 'تدخين', Bathroom: 'حمام', Prayer: 'صلاة' }, translated = new WeakSet()
      const translateText = (root) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), found = []
        while (walker.nextNode()) { const node = walker.currentNode; if (node.data.trim() && !translated.has(node) && !node.parentElement?.closest('script, style, font')) found.push(node) }
        for (const node of found) {
          const text = words[node.data.trim()] ?? `ترجمة ${node.data.trim()}`
          if (node.parentElement?.tagName === 'OPTION') { node.data = text; translated.add(node); continue }
          const outer = document.createElement('font'), inner = document.createElement('font'); inner.textContent = text; outer.append(inner); node.replaceWith(outer)
        }
      }
      translateText(document.body)
      new MutationObserver((changes) => { for (const change of changes) for (const node of change.addedNodes) if (node.nodeType === Node.TEXT_NODE || node.nodeName !== 'FONT') translateText(node.nodeType === Node.TEXT_NODE ? node.parentNode : node) }).observe(document.body, { childList: true, subtree: true })
    })
    const translatedUsher = await signIn('Usher', '818181', true), translatedAdmin = await signIn('Admin', '919191')
    await expect(translatedAdmin.locator('.live-dot')).toHaveText('Live')
    for (const page of [translatedUsher, translatedAdmin]) await translate(page)
    await expect(translatedUsher.locator('[name=gender] option[value=Female]')).toHaveText('أنثى')
    // Marks parts that nothing changes, to show they are not rewritten (back into English) by the next update.
    await translatedAdmin.evaluate(() => { document.querySelector('#staff-list .staff-row').dataset.kept = 'yes'; document.querySelector('.live-dot font').dataset.kept = 'yes' })
    await translatedUsher.locator('[name=team]').fill('71')
    await translatedUsher.locator('[name=gender]').selectOption({ label: 'أنثى' })
    await translatedUsher.locator('[name=need]').selectOption({ label: 'صلاة' })
    await translatedUsher.locator('[name=needsWudhu]').check()
    await translatedUsher.locator('#request-form button[type=submit]').click()
    await expect(translatedUsher.locator('[name=team]')).toHaveValue('')
    await expect(translatedUsher.locator('#request-form .form-error')).toBeEmpty()
    await expect(admin.locator('.admin-request').filter({ hasText: 'Team 71' })).toContainText('Female · Prayer + Wudhu', { timeout: 8000 })
    const translatedRow = translatedAdmin.locator('#admin-request-list .admin-request').filter({ hasText: 'Team 71' })
    await expect(translatedRow).toContainText('ترجمة', { timeout: 8000 })
    await expect(translatedRow.locator('select option:checked')).toContainText('Test MC Female')
    // Taps land on the translated words inside each button.
    await translatedRow.locator('[data-action=cancel] font font').click()
    await translatedAdmin.locator('dialog .modal-confirm font font').click()
    await expect(translatedAdmin.locator('#finished-request-list .admin-request').filter({ hasText: 'Team 71' })).toHaveCount(1, { timeout: 8000 })
    await expect(admin.locator('.admin-request').filter({ hasText: 'Team 71' }).locator('.request-status')).toHaveText('cancelled', { timeout: 8000 })
    await expect(translatedAdmin.locator('#staff-list .staff-row[data-kept=yes]')).toHaveCount(1)
    await expect(translatedAdmin.locator('.live-dot font[data-kept=yes]')).toHaveCount(1)
    for (const page of [translatedUsher, translatedAdmin]) await page.context().close()
  }
  console.log('PASS a page translated into Arabic sends the chosen gender and request, its buttons work, and unchanged parts stay translated')
  await admin.screenshot({ path: path.join(artifacts, 'admin-desktop.png'), fullPage: true })
  await usher.screenshot({ path: path.join(artifacts, 'usher-mobile.png'), fullPage: true })
  for (const page of [admin, usher, volunteer]) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await usher.getByRole('button', { name: 'Logout' }).click()
  await expect(usher.getByRole('button', { name: 'Usher', exact: true })).toBeVisible()
  await usher.getByRole('button', { name: 'Usher', exact: true }).click()
  await usher.locator('#passcode').fill('818181')
  await usher.locator('#submit-login').click()
  await expect(usher.locator('.dashboard-shell')).toBeVisible()
  await expect(usher.locator('.live-dot')).toHaveText('Live')
  await expect(usher.locator('dialog')).toHaveCount(0)
  await admin.locator('#notifications-toggle').click()
  await expect(admin.locator('.inbox-modal')).toBeVisible()
  await expect(admin.locator('.notification-item').first()).toBeVisible()
  await admin.locator('#mark-all-notifications-read').click()
  await expect(admin.locator('#notifications-toggle')).toHaveAttribute('data-unread-count', '0')
  await admin.locator('.inbox-modal .modal-confirm').click()
  await admin.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'acpc-open-notifications' } })))
  await expect(admin.locator('.inbox-modal')).toBeVisible()
  await admin.locator('.inbox-modal .modal-confirm').click()
  console.log('PASS inbox rendering, mark all read and notification tap without losing the active login')
  for (const mode of ['iphone', 'unsupported', 'denied', 'granted']) {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, ...(mode === 'iphone' ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' } : {}) })
    let subscribeCalls = 0, unsubscribeCalls = 0
    await context.addInitScript((mode) => {
      window.__permissionRequests = 0
      if (mode === 'unsupported') { delete window.Notification; return }
      if (mode === 'iphone') return
      let permission = mode === 'denied' ? 'denied' : 'default'
      Object.defineProperty(window, 'Notification', { configurable: true, value: { get permission() { return permission }, async requestPermission() { window.__permissionRequests++; permission = 'granted'; return permission } } })
      Object.defineProperty(window, 'PushManager', { configurable: true, value: function () {} })
      const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/browser-fixture', toJSON() { return { endpoint: this.endpoint, keys: {} } }, async unsubscribe() { return true } }
      const registration = { pushManager: { async getSubscription() { return subscription }, async subscribe() { return subscription } } }
      const serviceWorker = new EventTarget()
      Object.assign(serviceWorker, { register: async () => registration, ready: Promise.resolve(registration), getRegistration: async () => registration })
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker })
    }, mode)
    await context.route('**/api/notifications/subscribe', async (route) => {
      if (route.request().method() === 'POST') subscribeCalls++; else unsubscribeCalls++
      await route.fulfill({ json: { subscribed: route.request().method() === 'POST' } })
    })
    const page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(url); await page.getByRole('button', { name: 'Admin', exact: true }).click()
    await page.locator('#passcode').fill('919191'); await page.locator('#submit-login').click()
    await expect(page.locator('#device-notifications')).not.toBeEmpty()
    assert.equal(await page.evaluate(() => window.__permissionRequests), 0, 'Never prompt for permission automatically')
    if (mode === 'iphone') { await expect(page.locator('#device-notifications')).toContainText('Add to Home Screen'); await expect(page.locator('#device-notifications-action')).toHaveCount(0) }
    if (mode === 'unsupported') await expect(page.locator('#device-notifications')).toContainText('does not support')
    if (mode === 'denied') { await expect(page.locator('#device-notifications')).toContainText('blocked'); await page.locator('#device-notifications-action').click(); assert.equal(subscribeCalls, 0) }
    if (mode === 'granted') {
      await page.locator('#device-notifications-action').click()
      await expect(page.locator('#device-notifications')).toHaveAttribute('data-enabled', 'true')
      assert.equal(subscribeCalls, 1); assert.equal(await page.evaluate(() => window.__permissionRequests), 1)
      await page.locator('#device-notifications-action').click()
      await expect(page.locator('#device-notifications')).toHaveAttribute('data-enabled', 'false'); assert.equal(unsubscribeCalls, 1)
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await context.close()
  }
  console.log('PASS simulated iPhone installation guidance, unsupported and denied permission states, explicit opt-in and opt-out')
  {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } })
    let page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message))
    const open = async () => { await page.goto(url); await page.waitForLoadState() }
    const enter = async () => { await page.getByRole('button', { name: 'Admin', exact: true }).click(); await page.locator('#passcode').fill('919191'); await page.locator('#submit-login').click(); await expect(page.locator('.live-dot')).toHaveText('Live') }
    await open(); await enter()
    await page.reload(); await expect(page.locator('.live-dot')).toHaveText('Live'); await expect(page.locator('.intro')).toHaveCount(0)
    await page.close(); page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message))
    await open(); await expect(page.locator('#stats')).toBeVisible(); await expect(page.locator('.live-dot')).toHaveText('Live')
    await page.route('**/api/state', (route) => route.abort()); await page.reload()
    await expect(page.locator('.live-dot')).toHaveText('Reconnecting…'); await page.unroute('**/api/state')
    await expect(page.locator('.live-dot')).toHaveText('Live')
    await page.locator('[data-action=logout]').click(); await expect(page.getByRole('button', { name: 'Admin', exact: true })).toBeVisible()
    await page.reload(); await expect(page.locator('.dashboard-shell')).toHaveCount(0); await enter()
    await page.evaluate(() => { const saved = JSON.parse(localStorage.getItem('acpc-session')); localStorage.setItem('acpc-session', JSON.stringify({ ...saved, token: 'f'.repeat(64) })) })
    await page.reload(); await expect(page.getByRole('button', { name: 'Admin', exact: true })).toBeVisible()
    assert.equal(await page.evaluate(() => localStorage.getItem('acpc-session')), null)
    await page.evaluate(() => localStorage.setItem('acpc-session', '{broken')); await page.reload(); await enter()
    await context.close()
  }
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage()
    // A transparent button still counts as visible, so check that each one has fully faded in.
    const rolesShown = async (target, timeout) => {
      await expect(target.locator('.roles > button')).toHaveCount(3)
      for (const button of await target.locator('.roles > button').all()) await expect(button).toHaveCSS('opacity', '1', { timeout })
    }
    await page.goto(url); await expect(page.locator('.stage')).toBeVisible(); await expect(page.locator('.login-preview')).toHaveCSS('visibility', 'hidden')
    await rolesShown(page, 9000)
    await page.reload(); await rolesShown(page, 1000)
    const later = await context.newPage(), music = []
    later.on('request', (request) => { if (request.url().includes('intro.mp3')) music.push(request.url()) })
    await later.goto(url); await rolesShown(later, 1000)
    assert.deepEqual(music, [], 'Later visits must not download the intro music')
    await context.close()
  }
  console.log('PASS intro plays on the first visit only; later visits show the roles at once without downloading the intro music')
  console.log('PASS stays signed in after refresh, reopening and connection loss; logout and ended sessions return to sign-in')
  {
    // Normal motion: logout must bring the role buttons back fully shown, not after the intro's delayed entrance.
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await context.addInitScript(() => localStorage.setItem('acpc-intro-seen', 'yes'))
    const page = await context.newPage(); page.on('pageerror', (error) => errors.push(error.message))
    const states = []
    page.on('response', async (response) => { if (response.url().includes('/api/state')) states.push({ url: response.url(), body: await response.json().catch(() => null) }) })
    await page.goto(url)
    await page.getByRole('button', { name: 'Admin', exact: true }).click(); await page.locator('#passcode').fill('919191'); await page.locator('#submit-login').click()
    await expect(page.locator('.live-dot')).toHaveText('Live')
    // Background checks send the version on screen and get a few bytes back while nothing changed.
    await expect.poll(() => states.some((state) => state.url.includes('since=') && state.body?.unchanged === true), { timeout: 8000 }).toBe(true)
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem('acpc-session')).token)
    await page.locator('[data-action=logout]').click()
    await expect(page.locator('.roles > button')).toHaveCount(3)
    for (const button of await page.locator('.roles > button').all()) await expect(button).toHaveCSS('opacity', '1', { timeout: 1000 })
    await expect.poll(async () => (await page.request.get(`${url}/api/state`, { headers: { Authorization: `Bearer ${token}` } })).status(), { timeout: 8000 }).toBe(401)
    await context.close()
  }
  console.log('PASS logout returns to fully shown roles at once and still ends the session; unchanged checks answer in a few bytes')
  assert.deepEqual(errors, [])
  assert.equal(await readOriginalData(), original)
  console.log('PASS logout, no browser exceptions, production data unchanged')
} finally {
  await browser?.close()
  child.kill()
  await new Promise((resolve) => { if (child.exitCode !== null) resolve(); else child.once('exit', resolve) })
  const resolved = path.resolve(temporary)
  if (resolved.startsWith(path.resolve(tmpdir()) + path.sep) && path.basename(resolved).startsWith('acpc-browser-test-')) await rm(resolved, { recursive: true, force: true })
}
