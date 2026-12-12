// Fonts are served with the site; an external stylesheet delayed the first screen by seconds.
import '@fontsource/montserrat/700.css'
import '@fontsource/montserrat/800.css'
import '@fontsource/montserrat/900.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/600.css'
import './style.css'
import './dashboard-responsive.css'
import { mountIntro } from './intro'
import { mountDeviceNotifications } from './device-notifications'
import './developed-by.css'

type Role = 'admin' | 'usher' | 'volunteer'
type Person = { id: string; name: string; gender: string; role: Role; available: boolean; capacity?: number }
type CreatedPerson = Person & { passcode: string }
type Movement = { id: string; team: string; gender: string; need: string; needsWudhu?: boolean; personCount?: number; note?: string; status: string; volunteerId?: string; createdAt: string; events: { type: string; at: string; by: string }[] }
type InboxNotification = { id: string; title: string; body: string; kind: string; createdAt: string; readAt?: string; requestId?: string }
type State = { people: Person[]; requests: Movement[]; emergency: boolean; notifications?: InboxNotification[]; unreadNotificationCount?: number; version?: string }
type Login = { person: Person; token: string }
const app = document.querySelector<HTMLDivElement>('#app')!
// Empty when the backend serves this site; set only when the site is hosted separately, e.g. on Vercel.
const apiBase = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '')
// Two seconds unless a build asks for fewer requests; actions and device notifications still refresh at once.
const syncSeconds = Math.min(60, Math.max(2, Number(import.meta.env.VITE_SYNC_SECONDS) || 2))
const names = { admin: 'Admin', usher: 'Usher', volunteer: 'MC Volunteer' }
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const date = (value: string) => new Date(value).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'medium' })
const active = (item: Movement) => !['done', 'cancelled'].includes(item.status)
const requestNeed = (item: Movement) => item.need === 'Wudhu' || (item.need === 'Prayer' && item.needsWudhu) ? 'Prayer + Wudhu' : item.need
const participants = (item: Movement) => { const count = item.personCount ?? 1; return `${count} participant${count === 1 ? '' : 's'}` }
// The usher's note may be written in Arabic, so it takes the direction of its own text.
const requestNote = (item: Movement) => item.note ? `<div class="request-note"><span>Note</span><p dir="auto">${esc(item.note)}</p></div>` : ''
// The page is rewritten only where something changed. When the browser translates it (e.g. into Arabic),
// everything else keeps its translation instead of switching back to English on every update.
const written = new WeakMap<Element, string>()
function setContent(element: Element | null, content: string, asText = false) {
  const key = (asText ? 't' : 'h') + content
  if (!element || written.get(element) === key) return
  written.set(element, key)
  if (asText) element.textContent = content; else element.innerHTML = content
}
// Each row is one element: unchanged rows stay as they are, so they keep their translation and open timeline.
function setRows(container: Element | null, rows: string[], empty: string) {
  if (!container) return
  if (!rows.length) { setContent(container, empty); return }
  written.delete(container)
  const spare = new Map<string, Element[]>()
  for (const child of container.children) { const key = written.get(child); if (key) spare.set(key, [...(spare.get(key) ?? []), child]) }
  const template = document.createElement('template')
  container.replaceChildren(...rows.map((html) => {
    const kept = spare.get(`h${html}`)?.shift()
    if (kept) return kept
    template.innerHTML = html
    const row = template.content.firstElementChild!
    written.set(row, `h${html}`)
    return row
  }))
}
let db: State = { people: [], requests: [], emergency: false }
let login: Login | null = null
let intro: ReturnType<typeof mountIntro> | undefined
let timer: ReturnType<typeof setInterval> | undefined
let syncing: Promise<void> | undefined
// Finishes a logout in the background; the next sign-in waits for it before setting up notifications.
let signingOut: Promise<void> | undefined
let signature = ''
let staffSearch = ''
let staffRole = 'all'
const selectedPeople = new Set<string>()
let deviceNotifications: ReturnType<typeof mountDeviceNotifications> | undefined
let notificationsLoaded = false
let knownNotifications = new Set<string>()
let wasOffline = false

class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}
async function api<T>(path: string, method = 'GET', body?: unknown, token = login?.token, keepalive = false): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${apiBase}${path}`, { method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), cache: 'no-store', keepalive, signal: AbortSignal.timeout(10000) })
  } catch { throw new ApiError('Cannot reach the server. Check your connection and try again.', 0) }
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(result.error || 'Unable to save the change. Please try again.', response.status)
  return result as T
}
function notice(message: string, error = false, notificationId?: string) {
  let region = document.querySelector<HTMLElement>('.notice-region')
  if (!region) { region = document.createElement('div'); region.className = 'notice-region'; document.body.append(region) }
  // Compared with the message itself: a translated page shows other words.
  if ([...region.children].some((el) => (el as HTMLElement).dataset.message === message)) return
  const element = document.createElement('div')
  element.className = `notice${error ? ' notice-error' : ''}`; element.setAttribute('role', error ? 'alert' : 'status'); element.dataset.message = message
  if (notificationId) element.dataset.notificationId = notificationId
  const content = document.createElement('div'); content.className = 'notice-content'
  const text = document.createElement('span'); text.textContent = message
  const close = document.createElement('button'); close.type = 'button'; close.className = 'notice-close'; close.setAttribute('aria-label', 'Dismiss message'); close.textContent = '×'; close.onclick = () => element.remove()
  content.append(text, close); element.append(content); region.append(element)
  while (region.children.length > 3) region.firstElementChild?.remove()
  setTimeout(() => element.remove(), error ? 12000 : 8000)
}
// Keeps this device signed in across refreshes until logout or until the server ends the session.
const sessionKey = 'acpc-session'
function savedLogin(): Login | null {
  try {
    const saved = JSON.parse(localStorage.getItem(sessionKey) || 'null') as Login | null
    return saved && typeof saved.token === 'string' && saved.person?.id && Object.hasOwn(names, saved.person.role) ? saved : null
  } catch { return null }
}
function rememberLogin(value: Login) { try { localStorage.setItem(sessionKey, JSON.stringify(value)) } catch { /* Stay signed in for this visit only. */ } }
// Another tab may have signed in since; only forget the session that ended.
function forgetLogin(token?: string) { try { if (savedLogin()?.token === token) localStorage.removeItem(sessionKey) } catch { /* Nothing was saved. */ } }
function reset() {
  forgetLogin(login?.token)
  deviceNotifications?.destroy(); deviceNotifications = undefined
  notificationsLoaded = false; knownNotifications = new Set(); wasOffline = false
  document.querySelector('.notice-region')?.remove()
  clearInterval(timer); login = null; signature = ''; db = { people: [], requests: [], emergency: false }
  staffSearch = ''; staffRole = 'all'; selectedPeople.clear()
  document.querySelector('dialog')?.remove(); intro?.destroy(); intro = mountIntro(app, showLogin)
}
function handleError(error: unknown) {
  if (error instanceof ApiError && error.status === 401) reset()
  notice(error instanceof Error ? error.message : 'Unable to complete the request. Please try again.', true)
}
function showLogin(role: Role) {
  // Wake the backend and its database while the passcode is typed, so signing in is quick.
  void fetch(`${apiBase}/api/health`, { cache: 'no-store' }).catch(() => undefined)
  const roles = app.querySelector<HTMLElement>('.roles')!
  roles.innerHTML = `<form class="inline-login"><div class="inline-login-title">${names[role]} Login</div><label class="sr-only" for="passcode">Passcode</label><input id="passcode" class="passcode-input inline-passcode" type="password" inputmode="numeric" maxlength="64" placeholder="Enter passcode" autocomplete="current-password" required /><div class="inline-login-actions"><button type="button" id="cancel-login" class="inline-secondary">Back</button><button type="submit" id="submit-login" class="inline-primary">Login</button></div><div id="login-error" class="login-error" role="alert"></div></form>`
  const form = roles.querySelector('form')!
  const input = form.querySelector<HTMLInputElement>('#passcode')!
  const submit = form.querySelector<HTMLButtonElement>('#submit-login')!
  const back = form.querySelector<HTMLButtonElement>('#cancel-login')!
  back.onclick = () => intro?.showRoles()
  input.focus({ preventScroll: true })
  form.onsubmit = async (event) => {
    event.preventDefault(); if (submit.disabled) return
    submit.disabled = back.disabled = true; submit.textContent = 'Signing in…'
    form.querySelector('#login-error')!.textContent = ''
    try {
      const signedIn = await api<Login>('/api/login', 'POST', { role, passcode: input.value.trim() })
      rememberLogin(signedIn); await openDashboard(signedIn)
    } catch (error) { form.querySelector('#login-error')!.textContent = error instanceof Error ? error.message : 'Unable to sign in'; input.select() }
    finally { submit.disabled = back.disabled = false; submit.textContent = 'Login' }
  }
}
async function openDashboard(session: Login) {
  login = session
  intro?.destroy(); intro = undefined; render(); await sync()
  if (login?.token !== session.token) return
  await signingOut
  if (login?.token !== session.token) return
  const token = session.token
  deviceNotifications = mountDeviceNotifications(app.querySelector<HTMLElement>('#device-notifications')!, { personId: session.person.id, api: <T>(path: string, method?: string, body?: unknown) => api<T>(path, method, body, token), onMessage: () => { void sync() }, onNotice: notice })
  timer = setInterval(() => { if (document.visibilityState === 'visible') void sync() }, syncSeconds * 1000)
  const welcome = instructions()
  if (location.hash === '#notifications') { if (welcome) welcome.addEventListener('close', showNotifications, { once: true }); else showNotifications() }
}
function modal(title: string, content: string, confirm = 'Continue', action?: (form: HTMLFormElement) => Promise<void | false> | void | false) {
  document.querySelector('dialog')?.remove()
  const dialog = document.createElement('dialog'); dialog.className = 'app-modal'; dialog.setAttribute('aria-labelledby', 'modal-title')
  dialog.innerHTML = `<div class="modal-card"><h2 id="modal-title">${esc(title)}</h2><form>${content}<p class="form-error" role="alert"></p><div class="modal-actions"><button class="secondary-button" type="button" data-close>Close</button><button class="modal-confirm" type="submit">${confirm}</button></div></form></div>`
  document.body.append(dialog)
  const form = dialog.querySelector('form')!, button = form.querySelector<HTMLButtonElement>('[type=submit]')!
  dialog.querySelector('[data-close]')!.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => dialog.remove())
  form.onsubmit = async (event) => {
    event.preventDefault(); if (button.disabled) return; button.disabled = true
    form.querySelector('.form-error')!.textContent = ''
    try { if (await action?.(form) !== false) dialog.close() }
    catch (error) { if (error instanceof ApiError && error.status === 401) handleError(error); else form.querySelector('.form-error')!.textContent = error instanceof Error ? error.message : 'Unable to save' }
    finally { button.disabled = false }
  }
  dialog.showModal(); return dialog
}
function instructions() {
  if (!login || login.person.role === 'admin') return
  const role = login.person.role, key = `instructions-read-v2-${role}-${login.person.id}`
  if (localStorage.getItem(key)) return
  const steps = role === 'usher'
    ? '<li><strong>Every detail matters.</strong><span>Enter the correct team number, gender, reason and number of participants. Add a note when the MC volunteer needs to know more. Double-check all details before submitting.</span></li><li><strong>Keep prayer details together.</strong><span>Choose Prayer, then mark Needs Wudhu before prayer when needed.</span></li><li><strong>Follow the request.</strong><span>Check the assigned MC volunteer and the request status so you can guide the participant correctly.</span></li>'
    : '<li><strong>Take care of the website.</strong><span>Keep this page open, check it regularly and follow your assigned requests closely.</span></li><li><strong>Stay ready during emergencies.</strong><span>When the emergency alert is on, stay focused, pick up all old requests first and stay organized to keep the contest floor calm.</span></li><li><strong>Keep every movement up to date.</strong><span>Make sure to mark Pick up when you meet the participant and Done once the participant is back.</span></li>'
  const dialog = modal(`${names[role]} instructions`, `<p class="instructions-intro">A little care from each of us keeps ACPC moving smoothly.</p><ol class="instructions-steps">${steps}</ol><div class="instructions-thanks"><span aria-hidden="true">&#9829;</span><p>Thank you, <strong>${esc(login.person.name)}</strong>!<br />We’re happy you’re on the team. You make a difference.</p></div>`, 'I understand', () => localStorage.setItem(key, 'true'))
  dialog.classList.add('instructions-modal')
  dialog.querySelector('[data-close]')?.remove()
  dialog.addEventListener('cancel', (event) => event.preventDefault())
  dialog.querySelector<HTMLButtonElement>('.modal-confirm')!.focus()
  return dialog
}
function shell(title: string, body: string) {
  return `<main class="dashboard-shell"><aside class="sidebar"><div class="brand"><img src="/assets/acpc-logo.png" alt="ACPC" /><span>ACPC 2026</span></div><nav><button class="nav-active">${title}</button></nav><button class="logout-button" data-action="logout">Logout</button></aside><section class="dashboard-main"><header class="dashboard-header"><div><small>${names[login!.person.role]} · ${esc(login!.person.name)}</small><h1>${title}</h1></div><div class="dashboard-tools"><span class="live-dot" role="status">Connecting…</span><button type="button" id="notifications-toggle" class="notifications-toggle" data-action="notifications" data-unread-count="0">Notifications</button></div></header><div id="emergency-banner"></div><div id="device-notifications"></div>${body}</section></main>`
}
function render() {
  if (!login) return
  signature = ''
  if (login.person.role === 'admin') app.innerHTML = shell('Control Dashboard', `<div class="stats-grid" id="stats"></div><div class="admin-layout"><section class="panel live-requests"><div class="panel-title"><h2>Live requests</h2><button class="emergency-button" data-action="emergency" id="emergency-button">Emergency alert</button></div><p class="help-text">Requests are assigned automatically, one MC volunteer each. Choose a volunteer below to change an assignment before pickup. Volunteers at full capacity are not listed until they finish a request.</p><div id="admin-request-list"></div><details class="finished-requests" id="finished-requests" hidden><summary>Done &amp; cancelled <span class="finished-count" id="finished-count"></span></summary><div id="finished-request-list"></div></details></section><section class="panel staff-panel"><div class="panel-title"><div><p class="section-eyebrow">People &amp; access</p><h2>Team management</h2></div><div class="staff-actions"><button class="small-button bulk-button" id="bulk-add-person" data-action="bulk">Bulk Add</button><button class="small-button" id="add-person" data-action="add">+ Add</button></div></div><p class="staff-description">Your team directory. Add people, manage availability and remove access. Tap a name to see its passcode. Capacity sets how many active requests a volunteer can take at once.</p><div id="team-summary" class="team-summary"></div><div class="staff-filters"><label><span class="sr-only">Search team members</span><input id="staff-search" type="search" placeholder="Search by name…" autocomplete="off" /></label><label><span class="sr-only">Filter by role</span><select id="staff-role-filter"><option value="all">All roles</option><option value="volunteer">MC Volunteers</option><option value="usher">Ushers</option></select></label></div><div class="staff-list-heading"><label class="select-shown"><input type="checkbox" id="staff-select-all" aria-label="Select all shown team members" /><span>Select shown</span></label><span id="staff-count"></span></div><div id="staff-list"></div><div class="staff-selection"><p id="selection-summary" role="status">Select people to manage access.</p><div class="selection-actions"><button type="button" class="text-button" id="clear-selection" data-action="clear-selection" disabled>Clear</button><button type="button" class="danger-button" id="delete-selected" data-action="delete-selected" disabled>Delete selected</button></div></div><p class="staff-footnote">Changes are saved automatically. Admin accounts are protected.</p></section></div>`)
  else if (login.person.role === 'usher') {
    app.innerHTML = shell('Create request', `<div class="usher-layout"><form id="request-form" class="panel request-form"><h2>New movement request</h2><label>Team number<input name="team" required inputmode="numeric" maxlength="30" placeholder="Team number" /></label><label>Gender<select name="gender"><option value="Male">Male</option><option value="Female">Female</option></select></label><label>Request<select name="need"><option value="Smoking">Smoking</option><option value="Bathroom">Bathroom</option><option value="Prayer">Prayer</option></select></label><div id="prayer-options" class="prayer-options" hidden><label class="checkbox-option"><input type="checkbox" name="needsWudhu" disabled />Needs Wudhu before prayer</label></div><fieldset class="count-field"><legend>Number of participants</legend><div class="count-options">${[1, 2, 3].map((count) => `<label><input type="radio" name="personCount" value="${count}" ${count === 1 ? 'checked' : ''} /><span>${count}</span></label>`).join('')}</div></fieldset><label>Note (optional)<textarea name="note" rows="2" maxlength="200" dir="auto" placeholder="Anything the MC volunteer should know"></textarea></label><p class="form-error" role="alert"></p><button class="primary-button" type="submit">Create request</button></form><section class="panel recent-panel"><h2>My recent requests</h2><div id="recent-requests" class="request-list"></div></section></div>`)
    app.querySelector('form')!.onsubmit = async (event) => {
      event.preventDefault(); const form = event.currentTarget as HTMLFormElement, button = form.querySelector<HTMLButtonElement>('button')!
      if (button.disabled) return; button.disabled = true; form.querySelector('.form-error')!.textContent = ''
      try {
        const data = new FormData(form)
        // Kept until the server confirms, so a retry after a lost response cannot create the request twice.
        form.dataset.requestId ||= globalThis.crypto?.randomUUID?.() ?? ''
        const item = await api<Movement>('/api/requests', 'POST', { ...(form.dataset.requestId ? { id: form.dataset.requestId } : {}), team: data.get('team'), gender: data.get('gender'), need: data.get('need'), needsWudhu: data.get('need') === 'Prayer' && data.has('needsWudhu'), personCount: Number(data.get('personCount')) || 1, note: String(data.get('note') ?? '').trim() || undefined })
        delete form.dataset.requestId
        form.reset(); updatePrayerOptions(form); await sync()
        notice(item.volunteerId ? `Team ${item.team}: request sent and assigned to an MC volunteer.` : `Team ${item.team}: request sent. We’re waiting for an available MC volunteer.`)
      }
      catch (error) { if (error instanceof ApiError && error.status === 401) handleError(error); else form.querySelector('.form-error')!.textContent = error instanceof Error ? error.message : 'Unable to create request' }
      finally { button.disabled = false }
    }
  } else app.innerHTML = shell('My tasks', '<div class="task-grid" id="tasks"></div>')
  update()
}
function updatePrayerOptions(form: HTMLFormElement) {
  const isPrayer = form.querySelector<HTMLSelectElement>('[name=need]')!.value === 'Prayer'
  form.querySelector<HTMLElement>('#prayer-options')!.hidden = !isPrayer
  const checkbox = form.querySelector<HTMLInputElement>('[name=needsWudhu]')!
  checkbox.disabled = !isPrayer
  if (!isPrayer) checkbox.checked = false
}
const timeline = (item: Movement) => `<details class="request-timeline"><summary>Timeline</summary><ol>${item.events.map((event) => `<li><b>${esc(event.type)}</b><span>${esc(date(event.at))} · ${esc(event.by)}</span></li>`).join('')}</ol></details>`
function update() {
  if (!login) return
  const next = JSON.stringify(db)
  if (signature === next || (document.activeElement?.matches('.assign-select, .capacity-select'))) return
  signature = next
  const expanded = [...app.querySelectorAll<HTMLElement>('[data-request-id]:has(details[open])')].map((el) => el.dataset.requestId)
  // Keep in step with the emergency notification text in the backend (src/notifications.js).
  const emergencyMessage = login!.person.role === 'volunteer' ? 'Please pick up all old requests first, as a priority, and stay organized to keep the contest floor calm. Thank you for staying focused, you’re doing a great job! 💪' : login!.person.role === 'usher' ? 'MC volunteers are picking up all old requests first. Please stay organized, double-check details before sending a request, and help keep the contest floor calm. Thank you, you’re doing a great job! 💪' : 'MC volunteers have been asked to pick up all old requests first. Watch the oldest requests and help everyone stay organized to keep the contest floor calm. Thank you for leading the team! 💪'
  setContent(app.querySelector('#emergency-banner'), db.emergency ? `<div class="emergency-banner" role="alert"><strong>🚨 Emergency alert: priority mode</strong><span>${emergencyMessage}</span></div>` : '')
  app.querySelector('.dashboard-shell')!.classList.toggle('emergency-active', db.emergency && login.person.role === 'volunteer')
  if (login.person.role === 'admin') {
    setContent(app.querySelector('#stats'), `<article class="stat"><span>Active requests</span><strong>${db.requests.filter(active).length}</strong></article><article class="stat"><span>Volunteers</span><strong>${db.people.filter((p) => p.role === 'volunteer').length}</strong></article><article class="stat"><span>Completed</span><strong>${db.requests.filter((r) => r.status === 'done').length}</strong></article>`)
    setContent(app.querySelector('#emergency-button'), db.emergency ? 'Stop emergency' : 'Emergency alert', true)
    // Active requests per volunteer, counted as the backend counts them: a volunteer at full capacity is not offered.
    const load = new Map<string, number>()
    for (const r of db.requests) if (r.volunteerId && active(r)) load.set(r.volunteerId, (load.get(r.volunteerId) ?? 0) + 1)
    const requestRow = (r: Movement) => {
      const open = ['pending', 'assigned'].includes(r.status)
      const choices = db.people.filter((p) => p.role === 'volunteer' && (p.id === r.volunteerId || (open && p.gender === r.gender && p.available && (load.get(p.id) ?? 0) < (p.capacity ?? 1))))
      return `<article class="admin-request" data-request-id="${esc(r.id)}"><div><b>Team ${esc(r.team)}</b><span>${esc(r.gender)} · ${esc(requestNeed(r))} · ${participants(r)}</span>${requestNote(r)}<small>${date(r.createdAt)}</small><strong class="request-status">${r.status.replace('_', ' ')}</strong></div><label class="assignment-field"><span>Assigned volunteer</span><select class="assign-select" data-assign="${esc(r.id)}" aria-label="Assigned volunteer for team ${esc(r.team)}" ${open ? '' : 'disabled'}><option value="">Unassigned</option>${choices.map((p) => `<option value="${esc(p.id)}" ${p.id === r.volunteerId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}${open && !choices.length ? `<option value="" disabled>No free ${esc(r.gender.toLowerCase())} volunteer</option>` : ''}</select></label><button class="cancel-request" data-action="cancel" data-id="${esc(r.id)}" ${active(r) ? '' : 'disabled'}>Cancel</button>${timeline(r)}</article>`
    }
    // Requests still in progress stay on top; done and cancelled ones move to their own list below.
    const newest = db.requests.slice().reverse(), finished = newest.filter((r) => !active(r))
    setRows(app.querySelector('#admin-request-list'), newest.filter(active).map(requestRow), '<p class="empty-state">No active requests</p>')
    app.querySelector<HTMLElement>('#finished-requests')!.hidden = !finished.length
    setContent(app.querySelector('#finished-count'), String(finished.length), true)
    setRows(app.querySelector('#finished-request-list'), finished.map(requestRow), '')
    renderStaff()
  } else if (login.person.role === 'usher') setRows(app.querySelector('#recent-requests'), db.requests.slice().reverse().map((r) => `<article class="request-row" data-request-id="${esc(r.id)}"><div><b>Team ${esc(r.team)}</b><span>${esc(r.gender)} · ${esc(requestNeed(r))} · ${participants(r)}</span>${requestNote(r)}</div><div><small>${date(r.createdAt)}</small><strong>${r.status.replace('_', ' ')}${r.volunteerId ? ` · ${esc(db.people.find((p) => p.id === r.volunteerId)?.name || 'Volunteer')}` : ''}</strong></div>${timeline(r)}</article>`), '<p class="empty-state">No requests yet</p>')
  else setRows(app.querySelector('#tasks'), db.requests.filter((r) => r.volunteerId === login!.person.id && active(r)).map((r) => `<article class="task-card ${r.status === 'picked_up' ? 'picked' : ''}" data-request-id="${esc(r.id)}"><div class="task-top"><span>${esc(requestNeed(r))}</span><b>Team ${esc(r.team)}</b></div><div class="task-meta"><span>${esc(r.gender)} · ${participants(r)}</span><small>Created ${date(r.createdAt)}</small></div>${requestNote(r)}<button class="task-action ${r.status === 'picked_up' ? 'done' : ''}" data-action="task" data-id="${esc(r.id)}">${r.status === 'picked_up' ? 'Done' : 'Pick up'}</button>${timeline(r)}</article>`), '<div class="panel empty-state wide">No active tasks</div>')
  app.querySelectorAll<HTMLElement>('[data-request-id]').forEach((el) => { if (expanded.includes(el.dataset.requestId)) el.querySelector('details')?.setAttribute('open', '') })
}
function shownStaff() {
  const query = staffSearch.trim().toLocaleLowerCase()
  return db.people.filter((person) => person.role !== 'admin'
    && (staffRole === 'all' || person.role === staffRole)
    && (!query || person.name.toLocaleLowerCase().includes(query)))
}
// The backend accepts 1–10; a volunteer without a setting takes one request at a time.
function capacityOptions(current = 1) {
  return Array.from({ length: 10 }, (_, index) => `<option value="${index + 1}" ${index + 1 === current ? 'selected' : ''}>${index + 1}</option>`).join('')
}
function renderStaff() {
  const people = db.people.filter((person) => person.role !== 'admin')
  for (const id of selectedPeople) if (!people.some((person) => person.id === id)) selectedPeople.delete(id)
  const shown = shownStaff()
  setContent(app.querySelector('#team-summary'), `<span><strong>${people.filter((p) => p.role === 'volunteer').length}</strong> MC Volunteers</span><span><strong>${people.filter((p) => p.role === 'usher').length}</strong> Ushers</span>`)
  setContent(app.querySelector('#staff-count'), `${shown.length} of ${people.length} people`, true)
  setRows(app.querySelector('#staff-list'), shown.map((person) => {
    const initials = person.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toLocaleUpperCase()
    return `<article class="staff-row" data-person-id="${esc(person.id)}"><input class="person-select" type="checkbox" data-person-select="${esc(person.id)}" aria-label="Select ${esc(person.name)}" ${selectedPeople.has(person.id) ? 'checked' : ''} /><span class="staff-avatar ${person.role}" aria-hidden="true">${esc(initials)}</span><button type="button" class="staff-identity" data-action="passcode" data-id="${esc(person.id)}" title="Show passcode"><b>${esc(person.name)}</b><span>${names[person.role]} · ${esc(person.gender)}</span></button><div class="staff-controls">${person.role === 'volunteer' ? `<button class="availability-button" data-action="availability" data-id="${esc(person.id)}" aria-pressed="${person.available}">${person.available ? 'Available' : 'Away'}</button><label class="capacity-field" title="How many active requests this volunteer can take at once"><span>Capacity</span><select class="capacity-select" data-capacity="${esc(person.id)}" aria-label="Capacity for ${esc(person.name)}">${capacityOptions(person.capacity)}</select></label>` : ''}<button class="delete-person" data-action="delete" data-id="${esc(person.id)}" aria-label="Delete ${esc(person.name)}">Delete</button></div></article>`
  }), `<div class="empty-state"><p>${people.length ? 'No people match your search.' : 'Your team starts here.'}</p>${people.length ? '<button class="text-button" data-action="reset-filters">Clear filters</button>' : '<button class="small-button" data-action="add">Add your first team member</button>'}</div>`)
  updateSelection()
}
function updateSelection() {
  const shown = shownStaff()
  const selectedShown = shown.filter((person) => selectedPeople.has(person.id)).length
  const selectAll = app.querySelector<HTMLInputElement>('#staff-select-all')!
  selectAll.checked = shown.length > 0 && selectedShown === shown.length
  selectAll.indeterminate = selectedShown > 0 && selectedShown < shown.length
  selectAll.disabled = !shown.length
  app.querySelectorAll<HTMLInputElement>('[data-person-select]').forEach((input) => { input.checked = selectedPeople.has(input.dataset.personSelect!) })
  const count = selectedPeople.size
  setContent(app.querySelector('#selection-summary'), count ? `${count} selected${count > selectedShown ? ' across all filters' : ''}` : 'Select people to manage access.', true)
  const remove = app.querySelector<HTMLButtonElement>('#delete-selected')!
  setContent(remove, count ? `Delete selected (${count})` : 'Delete selected', true)
  remove.disabled = !count
  app.querySelector<HTMLButtonElement>('#clear-selection')!.disabled = !count
}
function deletePeople(people: Person[], bulk = false) {
  if (!people.length) return
  const count = people.length
  const dialog = modal(bulk ? `Delete ${count} team member${count === 1 ? '' : 's'}?` : 'Delete team member?', `<p>These people will lose access to the system. Active requests will be reassigned where possible.</p><ul class="delete-people-list">${people.map((person) => `<li><strong>${esc(person.name)}</strong><span>${names[person.role]}</span></li>`).join('')}</ul><p class="help-text">This cannot be undone. Adding someone again creates a new account and passcode.</p>`, bulk ? `Delete ${count} ${count === 1 ? 'person' : 'people'}` : 'Delete', async () => {
    if (bulk) await api('/api/people/bulk-delete', 'POST', { personIds: people.map((person) => person.id) })
    else await api(`/api/people/${encodeURIComponent(people[0]!.id)}`, 'DELETE')
    people.forEach((person) => selectedPeople.delete(person.id))
    await sync()
    notice(`${count === 1 ? people[0]!.name : `${count} team members`} removed.`)
  })
  dialog.querySelector('.modal-confirm')!.classList.add('danger-confirm')
  dialog.querySelector<HTMLButtonElement>('[data-close]')!.focus()
}
function inboxContent() {
  const items = db.notifications || []
  const unread = db.unreadNotificationCount ?? items.filter((n) => !n.readAt).length
  return `<div class="inbox-toolbar"><span>${unread ? `${unread} unread update${unread === 1 ? '' : 's'}` : 'You’re all caught up'}</span><button type="button" class="text-button" id="mark-all-notifications-read" ${unread ? '' : 'disabled'}>Mark all as read</button></div><div id="notification-list">${items.length ? items.map((n) => `<article class="notification-item ${n.readAt ? '' : 'unread'}" data-notification-id="${esc(n.id)}"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><time datetime="${esc(n.createdAt)}">${esc(date(n.createdAt))}</time>${n.readAt ? '' : `<button class="text-button" type="button" data-notification-read="${esc(n.id)}">Mark as read</button>`}</article>`).join('') : '<p class="empty-state">No updates yet. Notifications for your role will appear here.</p>'}</div>`
}
function updateNotifications() {
  const items = db.notifications || []
  const unread = db.unreadNotificationCount ?? items.filter((n) => !n.readAt).length
  const toggle = app.querySelector<HTMLButtonElement>('#notifications-toggle')
  if (toggle) { setContent(toggle, `Notifications${unread ? `<span class="notifications-count">${unread > 99 ? '99+' : unread}</span>` : ''}`); toggle.dataset.unreadCount = String(unread); toggle.setAttribute('aria-label', `Notifications, ${unread} unread`) }
  const content = document.querySelector<HTMLElement>('.inbox-content')
  if (content) {
    const focused = (document.activeElement as HTMLElement)?.dataset.notificationRead
    setContent(content, inboxContent())
    if (focused) content.querySelector<HTMLButtonElement>(`[data-notification-read="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
  }
  if (notificationsLoaded && document.visibilityState === 'visible' && !deviceNotifications?.isEnabled()) {
    const fresh = items.filter((n) => !knownNotifications.has(n.id) && !n.readAt)
    if (fresh.length > 3) notice(`${fresh.length} new updates. Open Notifications to catch up.`)
    else for (const n of fresh.slice().reverse()) notice(`${n.title}. ${n.body}`, n.kind === 'emergency', n.id)
  }
  knownNotifications = new Set(items.map((n) => n.id)); notificationsLoaded = true
}
function showNotifications() {
  if (!login) return
  const dialog = modal('Notifications', '<div class="inbox-content"></div>', 'Done')
  setContent(dialog.querySelector('.inbox-content'), inboxContent())
  dialog.classList.add('inbox-modal'); dialog.querySelector('[data-close]')?.remove()
  dialog.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-notification-read], #mark-all-notifications-read')
    if (!button || button.disabled) return
    button.disabled = true
    try { await api('/api/notifications/read', 'POST', button.id === 'mark-all-notifications-read' ? { all: true } : { ids: [button.dataset.notificationRead] }); await sync() }
    catch (error) { handleError(error) } finally { button.disabled = false }
  })
}
async function sync() {
  if (!login) return; if (syncing) return syncing
  const token = login.token
  syncing = (async () => {
    try {
      // Sends the version on screen; an unchanged view comes back in a few bytes.
      const state = await api<State | { unchanged: true }>(`/api/state${db.version ? `?since=${encodeURIComponent(db.version)}` : ''}`); if (login?.token !== token) return
      if ('unchanged' in state) update()
      else { db = state; update(); updateNotifications() }
      const dot = app.querySelector('.live-dot')!; setContent(dot, 'Live', true); dot.classList.remove('offline')
      if (wasOffline) notice('You’re connected again. Your dashboard is up to date.')
      wasOffline = false
    } catch (error) {
      if (login?.token !== token) return
      if (error instanceof ApiError && error.status === 401) handleError(error)
      else { const dot = app.querySelector('.live-dot'); if (dot) { setContent(dot, 'Reconnecting…', true); dot.classList.add('offline') }; if (!wasOffline) notice('Connection lost. We’re reconnecting; updates may be delayed.', true); wasOffline = true }
    }
  })().finally(() => { syncing = undefined })
  return syncing
}
function credentialCards(people: CreatedPerson[]) {
  return people.map((person) => `<div class="created-credential" data-person-id="${esc(person.id)}"><strong>${esc(person.name)}</strong><span>${names[person.role]}</span><label>Passcode<input class="passcode-input generated-passcode" aria-label="Passcode for ${esc(person.name)}" value="${esc(person.passcode)}" readonly /></label></div>`).join('')
}
function bindCredentialControls(container: HTMLElement, people: CreatedPerson[]) {
  container.querySelectorAll<HTMLInputElement>('.generated-passcode').forEach((input) => { input.onfocus = () => input.select() })
  const button = container.querySelector<HTMLButtonElement>('[data-copy-passcodes]')
  if (!button) return
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(people.map((person) => `${person.name} (${names[person.role]}): ${person.passcode}`).join('\n'))
      button.textContent = 'Copied'
    } catch { notice('Select the passcode to copy it manually.') }
  }
}
function showCreatedCredentials(form: HTMLFormElement, people: CreatedPerson[], title = people.length === 1 ? 'Team member added' : 'Team members added', intro = 'Copy these passcodes and share them with your team before closing.') {
  const dialog = form.closest<HTMLDialogElement>('dialog')!
  dialog.querySelector('h2')!.textContent = title
  form.innerHTML = `<p>${esc(intro)}</p>${credentialCards(people)}<div class="modal-actions"><button type="button" class="secondary-button" data-copy-passcodes>${people.length === 1 ? 'Copy passcode' : 'Copy passcodes'}</button><button type="button" class="modal-confirm" data-done>Done</button></div>`
  form.onsubmit = (event) => event.preventDefault()
  form.querySelector('[data-done]')!.addEventListener('click', () => dialog.close())
  bindCredentialControls(form, people)
  form.querySelector<HTMLButtonElement>('[data-done]')!.focus()
}
async function showPasscode(person: Person) {
  const { passcode } = await api<{ passcode: string }>(`/api/people/${encodeURIComponent(person.id)}/passcode`)
  const dialog = modal('Passcode', '')
  showCreatedCredentials(dialog.querySelector('form')!, [{ ...person, passcode }], 'Passcode', 'Share this passcode only with this team member.')
}
function addPerson() {
  modal('Add team member', `<label>Name<input id="person-name" name="name" class="passcode-input" placeholder="Full name" required maxlength="100" /></label><label>Role<select id="person-role" name="role" class="passcode-input"><option value="volunteer">MC Volunteer</option><option value="usher">Usher</option></select></label><label>Gender<select id="person-gender" name="gender" class="passcode-input"><option value="Male">Male</option><option value="Female">Female</option></select></label><p class="help-text">A unique 4-digit passcode will be generated automatically.</p>`, 'Add', async (form) => {
    const person = await api<CreatedPerson>('/api/people', 'POST', Object.fromEntries(new FormData(form)))
    await sync()
    showCreatedCredentials(form, [person])
    return false as const
  })
}
function bulkAdd() {
  const added: CreatedPerson[] = []
  const row = () => `<div class="bulk-person"><label>Name<input name="name" class="passcode-input" required maxlength="100" /></label><label>Role<select name="role" class="passcode-input"><option value="volunteer">MC Volunteer</option><option value="usher">Usher</option></select></label><label>Gender<select name="gender" class="passcode-input"><option value="Male">Male</option><option value="Female">Female</option></select></label><button type="button" class="secondary-button remove-row">Remove</button></div>`
  const dialog = modal('Bulk add team members', `<p>Enter each person’s name, role and gender. A unique 4-digit passcode will be generated for each person.</p><div id="bulk-created"></div><div id="bulk-people">${row()}${row()}</div><button type="button" class="small-button" id="add-row">+ Add row</button>`, 'Add team members', async (form) => {
    const people = [...form.querySelectorAll('.bulk-person')].map((el) => ({ name: el.querySelector<HTMLInputElement>('[name=name]')!.value, role: el.querySelector<HTMLSelectElement>('[name=role]')!.value, gender: el.querySelector<HTMLSelectElement>('[name=gender]')!.value }))
    const result = await api<{ added: CreatedPerson[]; rejected: { row: number; reason: string }[] }>('/api/people/bulk', 'POST', { people })
    added.push(...result.added)
    await sync()
    if (result.rejected.length) {
      const rejected = new Set(result.rejected.map((r) => r.row))
      ;[...form.querySelectorAll('.bulk-person')].forEach((el, i) => { if (!rejected.has(i + 1)) el.remove() })
      const saved = form.querySelector<HTMLElement>('#bulk-created')!
      saved.innerHTML = added.length ? `<h3>Added successfully</h3>${credentialCards(added)}<button type="button" class="secondary-button" data-copy-passcodes>Copy passcodes</button>` : ''
      bindCredentialControls(saved, added)
      form.querySelector('.form-error')!.textContent = `${result.added.length} added. Fix the remaining rows: ${result.rejected.map((r) => r.reason).join('; ')}`
      return false as const
    }
    showCreatedCredentials(form, added)
    return false as const
  })
  dialog.querySelector('#add-row')!.addEventListener('click', () => {
    dialog.querySelector('#bulk-people')!.insertAdjacentHTML('beforeend', row())
    const rows = dialog.querySelectorAll('.bulk-person')
    rows[rows.length - 1].querySelector<HTMLInputElement>('[name=name]')!.focus()
  })
  dialog.addEventListener('click', (e) => { const button = (e.target as HTMLElement).closest('.remove-row'); if (button && dialog.querySelectorAll('.bulk-person').length > 1) button.closest('.bulk-person')!.remove() })
}
app.addEventListener('click', async (event) => {
  // The avatar stands for the name beside it, so tapping either one shows the passcode.
  const avatar = (event.target as HTMLElement).closest('.staff-avatar')
  if (avatar) { avatar.parentElement?.querySelector<HTMLButtonElement>('[data-action=passcode]')?.click(); return }
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]')
  if (!button || button.disabled || !login) return
  const action = button.dataset.action, id = button.dataset.id
  if (action === 'add') { addPerson(); return }
  if (action === 'notifications') { showNotifications(); return }
  if (action === 'bulk') { bulkAdd(); return }
  if (action === 'delete') { const person = db.people.find((p) => p.id === id); if (person) deletePeople([person]); return }
  if (action === 'delete-selected') { deletePeople(db.people.filter((p) => selectedPeople.has(p.id) && p.role !== 'admin'), true); return }
  if (action === 'clear-selection') { selectedPeople.clear(); updateSelection(); return }
  if (action === 'reset-filters') { staffSearch = ''; staffRole = 'all'; app.querySelector<HTMLInputElement>('#staff-search')!.value = ''; app.querySelector<HTMLSelectElement>('#staff-role-filter')!.value = 'all'; renderStaff(); return }
  if (action === 'cancel') { modal('Cancel request?', '<p>This movement request will be cancelled.</p>', 'Cancel request', async () => { await api(`/api/requests/${encodeURIComponent(id!)}`, 'PATCH', { status: 'cancelled' }); await sync(); notice('Request cancelled. The people involved have been notified.') }); return }
  button.disabled = true
  try {
    if (action === 'passcode') { const person = db.people.find((p) => p.id === id); if (person) await showPasscode(person); return }
    if (action === 'logout') {
      // The roles return at once; the server session and this device's push subscription are removed in the background.
      const token = login.token, device = deviceNotifications, pushEndpoint = await device?.getEndpoint()
      signingOut = api('/api/logout', 'POST', { pushEndpoint }, token, true).catch(() => undefined).then(() => device?.logout())
      reset(); return
    }
    if (action === 'emergency') { const active = !db.emergency; await api('/api/emergency', 'POST', { active }); notice(active ? 'Emergency alert activated. Your team has been notified.' : 'Emergency alert cleared. Your team has been notified.') }
    if (action === 'availability') await api(`/api/people/${encodeURIComponent(id!)}`, 'PATCH', { available: !db.people.find((p) => p.id === id)!.available })
    if (action === 'task') {
      const item = db.requests.find((r) => r.id === id)!, pickedUp = item.status === 'assigned'
      await api(`/api/requests/${encodeURIComponent(id!)}`, 'PATCH', { status: pickedUp ? 'picked_up' : 'done' })
      notice(pickedUp ? `Team ${item.team}: pickup recorded. Mark Done when the participant is back.` : `Team ${item.team}: completed. Thank you for your help!`)
    }
    await sync()
  } catch (error) { handleError(error) } finally { button.disabled = false }
})
app.addEventListener('change', async (event) => {
  const select = event.target as HTMLSelectElement
  if (select.id === 'staff-role-filter') { staffRole = select.value; renderStaff(); return }
  if (select.id === 'staff-select-all') {
    const checked = (event.target as HTMLInputElement).checked
    shownStaff().forEach((person) => { if (checked) selectedPeople.add(person.id); else selectedPeople.delete(person.id) })
    updateSelection(); return
  }
  if (select.dataset.personSelect) {
    if ((event.target as HTMLInputElement).checked) selectedPeople.add(select.dataset.personSelect)
    else selectedPeople.delete(select.dataset.personSelect)
    updateSelection(); return
  }
  if (select.name === 'need' && select.closest('#request-form')) {
    updatePrayerOptions(select.closest<HTMLFormElement>('form')!)
    return
  }
  if (select.dataset.capacity) {
    const person = db.people.find((p) => p.id === select.dataset.capacity), capacity = Number(select.value)
    select.disabled = true
    try { await api(`/api/people/${encodeURIComponent(select.dataset.capacity)}`, 'PATCH', { capacity }); select.blur(); await sync(); notice(`${person?.name || 'Volunteer'} can now take up to ${capacity} ${capacity === 1 ? 'request' : 'requests'} at once.`) }
    catch (error) { select.value = String(person?.capacity || 1); handleError(error) }
    finally { select.disabled = false }
    return
  }
  if (!select.dataset.assign) return
  select.disabled = true
  try { await api(`/api/requests/${encodeURIComponent(select.dataset.assign)}`, 'PATCH', { volunteerId: select.value }); select.blur(); await sync(); notice('Assignment updated. The people involved have been notified.') }
  catch (error) { select.value = db.requests.find((r) => r.id === select.dataset.assign)?.volunteerId || ''; handleError(error) }
  finally { select.disabled = false }
})
app.addEventListener('input', (event) => {
  const input = event.target as HTMLInputElement
  if (input.id === 'staff-search') { staffSearch = input.value; renderStaff() }
  // An edited request is a new request, not a retry of the last one.
  if (input.form?.id === 'request-form') delete input.form.dataset.requestId
})
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void sync() })
window.addEventListener('online', () => { void sync() })
window.addEventListener('hashchange', () => { if (location.hash === '#notifications' && login && !document.querySelector('dialog[open]')) showNotifications() })
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (event) => {
  if (event.data?.type !== 'acpc-open-notifications') return
  history.replaceState(null, '', '/#notifications')
  if (login && !document.querySelector('dialog[open]')) { void sync(); showNotifications() }
})
const saved = savedLogin()
if (saved) void openDashboard(saved)
else reset()
