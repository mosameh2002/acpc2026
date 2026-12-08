import './style.css'

const app = document.querySelector<HTMLDivElement>('#app')!

app.innerHTML = `
  <main class="intro" aria-label="ACPC introduction">
    <div class="cinema-backdrop" aria-hidden="true">
      <span class="orb orb-blue"></span><span class="orb orb-red"></span><span class="orb orb-gold"></span>
      <span class="scan-grid"></span>
      <div class="balloons">
        ${Array.from({ length: 32 }, (_, index) => `<i class="balloon balloon-${index % 4}" style="--i:${index};--left:${(index * 31 + 3) % 96}%"></i>`).join('')}
      </div>
    </div>
    <div class="particles" aria-hidden="true">
      ${Array.from({ length: 26 }, (_, index) => `<i style="--i:${index}"></i>`).join('')}
    </div>
    <div class="stage" aria-hidden="true">
      <div class="flare flare-left"></div><div class="flare flare-right"></div>
      <div class="ring ring-one"></div><div class="ring ring-two"></div>
      <div class="logo-wrap"><img class="logo" src="/assets/acpc-logo.png" alt="ACPC" /></div>
      <div class="title-wrap"><div class="title-line"></div><h1>AFRICA <span>&amp;</span> ARAB</h1><p>Collegiate Programming Championship</p></div>
    </div>
    <section class="login-preview">
      <img src="/assets/acpc-logo.png" alt="ACPC" />
      <h2>Movement Control</h2>
      <div class="edition-year">2026</div>
      <p>Choose your workspace</p>
      <div class="roles">
        <button data-role="admin">Admin</button>
        <button data-role="volunteer">MC Volunteer</button>
        <button data-role="usher">Usher</button>
      </div>
    </section>
    <button class="sound-toggle" type="button" aria-label="Enable intro sound">♪</button>
  </main>
`

type Role = 'admin' | 'volunteer' | 'usher'
type Gender = 'Male' | 'Female'
type RequestStatus = 'pending' | 'assigned' | 'picked_up' | 'done' | 'cancelled'
type Person = { id: string; name: string; passcode: string; gender: Gender; role: Role; available: boolean }
type MoveRequest = { id: string; team: string; gender: Gender; need: 'Smoking' | 'Bathroom' | 'Prayer' | 'Wudhu'; personCount: number; status: RequestStatus; volunteerId?: string; createdAt: string; assignedAt?: string; pickedAt?: string; doneAt?: string; events: Array<{ type: string; at: string; by: string }> }

const storageKey = 'acpc-movement-v1'
const stored = JSON.parse(localStorage.getItem(storageKey) || 'null')
const db: { people: Person[]; requests: MoveRequest[]; emergency: boolean } = stored || {
  people: [
    { id: 'a1', name: 'Admin', passcode: '1234', gender: 'Male', role: 'admin', available: true },
    { id: 'u1', name: 'Usher 1', passcode: '1111', gender: 'Male', role: 'usher', available: true },
    { id: 'v1', name: 'MC 1', passcode: '2222', gender: 'Male', role: 'volunteer', available: true },
    { id: 'v2', name: 'MC 2', passcode: '3333', gender: 'Female', role: 'volunteer', available: true }
  ],
  requests: [],
  emergency: false
}

const save = () => localStorage.setItem(storageKey, JSON.stringify(db))
const stamp = () => new Date().toLocaleString('en-GB', { hour12: false })
const uid = () => crypto.randomUUID()
let session: Person | null = null

const intro = document.querySelector<HTMLElement>('.intro')!
const audio = new Audio('/assets/intro.mp3')
const soundToggle = document.querySelector<HTMLButtonElement>('.sound-toggle')!
audio.volume = 0.72
intro.classList.add('played')
audio.play().catch(() => {})

soundToggle.addEventListener('click', () => {
  if (audio.paused) audio.play().catch(() => {}); else audio.pause()
  soundToggle.classList.toggle('active', !audio.paused)
})

const modal = (title: string, body: string, confirmText = 'Continue', onConfirm?: () => void) => {
  const old = document.querySelector('.app-modal'); old?.remove()
  document.body.insertAdjacentHTML('beforeend', `<div class="app-modal"><div class="modal-card"><h2>${title}</h2><div>${body}</div><button class="modal-confirm">${confirmText}</button></div></div>`)
  document.querySelector('.app-modal')?.addEventListener('click', (event) => { if (event.target === event.currentTarget) document.querySelector('.app-modal')?.remove() })
  document.querySelector('.modal-confirm')?.addEventListener('click', () => { onConfirm?.(); document.querySelector('.app-modal')?.remove() })
}

const passcodeLogin = (role: Role) => {
  const names: Record<Role, string> = { admin: 'Admin', volunteer: 'MC Volunteer', usher: 'Usher' }
  const roles = document.querySelector<HTMLElement>('.roles')!
  roles.innerHTML = `
    <div class="inline-login">
      <div class="inline-login-title">${names[role]} Login</div>
      <input id="passcode" class="passcode-input inline-passcode" type="password" inputmode="numeric" maxlength="8" placeholder="Enter passcode" autocomplete="off" />
      <div class="inline-login-actions"><button type="button" id="cancel-login" class="inline-secondary">Back</button><button type="button" id="submit-login" class="inline-primary">Login</button></div>
      <div id="login-error" class="login-error"></div>
    </div>`

  const submit = document.querySelector<HTMLButtonElement>('#submit-login')!
  const cancel = document.querySelector<HTMLButtonElement>('#cancel-login')!
  const input = document.querySelector<HTMLInputElement>('#passcode')!
  const error = document.querySelector<HTMLElement>('#login-error')!
  input.focus()

  cancel.addEventListener('click', () => {
    roles.innerHTML = `<button data-role="admin">Admin</button><button data-role="volunteer">MC Volunteer</button><button data-role="usher">Usher</button>`
    roles.classList.add('roles-restored')
    document.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((button) => button.addEventListener('click', () => passcodeLogin(button.dataset.role as Role)))
  })

  const login = async () => {
    const value = input.value.trim()
    if (!value) { error.textContent = 'Please enter your passcode'; input.focus(); return }

    let person = db.people.find((item) => item.role === role && item.passcode === value)
    try {
      const response = await fetch(`${API_BASE}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, passcode: value }) })
      if (response.ok) person = (await response.json()).person
    } catch {}

    if (!person) { error.textContent = 'Incorrect passcode'; input.select(); return }
    session = person
    renderApp()
  }

  submit.addEventListener('click', login)
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') login() })
}

document.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((button) => {
  button.addEventListener('click', () => passcodeLogin(button.dataset.role as Role))
})

const instructionPopup = (role: Role) => {
  const key = `instructions-read-${role}-${session?.id}`
  if (localStorage.getItem(key)) return
  const content = role === 'usher'
    ? '<ol><li>Enter team number.</li><li>Select gender and request type.</li><li>Submit and wait for assignment.</li></ol>'
    : role === 'volunteer'
      ? '<ol><li>Review your assigned request.</li><li>Pick up the person/team.</li><li>Press Done after return.</li></ol>'
      : '<ol><li>Monitor live requests.</li><li>Add or manage staff.</li><li>Reassign and control emergency alerts.</li></ol>'
  modal(`${role === 'usher' ? 'Usher' : role === 'volunteer' ? 'MC Volunteer' : 'Admin'} instructions`, content, 'I understand', () => localStorage.setItem(key, 'true'))
}

const shell = (title: string, content: string, role: Role) => `
  <main class="dashboard-shell">
    <aside class="sidebar"><div class="brand"><img src="/assets/acpc-logo.png" alt="ACPC" /><span>ACPC 2026</span></div>
      <nav><button class="nav-active">${title}</button></nav>
      <button class="logout-button">Logout</button>
    </aside>
    <section class="dashboard-main"><header class="dashboard-header"><div><small>${role.toUpperCase()}</small><h1>${title}</h1></div><span class="live-dot">Live</span></header>${content}</section>
  </main>`

const renderApp = () => {
  if (!session) return
  if (session.role === 'admin') renderAdmin()
  if (session.role === 'usher') renderUsher()
  if (session.role === 'volunteer') renderVolunteer()
  if (session.role !== 'admin') instructionPopup(session.role)
  document.querySelector('.logout-button')?.addEventListener('click', () => { session = null; location.reload() })
}

const renderUsher = () => {
  app.innerHTML = shell('Create request', `
    <div class="usher-layout">
      <form id="request-form" class="panel request-form">
        <div class="section-heading"><span>New entry</span><h2>New movement request</h2></div>
        <div class="usher-form-grid">
          <label><span>Team number</span><input name="team" required inputmode="numeric" placeholder="Enter team number" /></label>
          <label><span>Gender</span><select name="gender"><option>Male</option><option>Female</option></select></label>
          <label><span>Request type</span><select name="need"><option>Smoking</option><option>Bathroom</option><option>Prayer</option><option>Wudhu</option></select></label>
          <button class="primary-button" type="submit">Create request</button>
        </div>
      </form>
      <section class="panel recent-panel">
        <div class="section-heading"><span>Live activity</span><h2>My recent requests</h2></div>
        <div class="request-list" id="recent-requests"></div>
      </section>
    </div>`, 'usher')

  const renderRecent = () => {
    const el = document.querySelector('#recent-requests')!
    el.innerHTML = db.requests.slice().reverse().map((request) => {
      const volunteer = db.people.find((person) => person.id === request.volunteerId)
      return `<article class="request-row">
        <div class="request-team"><span>Team</span><b>${request.team}</b></div>
        <div class="request-details"><span>${request.gender}</span><strong>${request.need}</strong></div>
        <div class="request-state"><small>${new Date(request.createdAt).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}</small><span class="status-badge status-${request.status}">${request.status.replace('_',' ')}</span>${volunteer ? `<span class="assigned-name">Assigned: ${volunteer.name}</span>` : ''}</div>
      </article>`
    }).join('') || '<p class="empty-state">No requests yet</p>'
  }
  renderRecent()

  document.querySelector('#request-form')?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = event.currentTarget as HTMLFormElement
    const data = new FormData(form)
    const body = { team: String(data.get('team')), gender: data.get('gender'), need: data.get('need'), createdBy: session!.name }
    const request = await apiPost('/api/requests', body)
    await syncFromBackend()
    form.reset()
    renderUsher()
    if (request) {
      modal('Request created', `<p>Team ${request.team} · ${request.need}</p>${request.volunteerId ? `<p>Assigned successfully</p>` : '<p>Waiting for an available volunteer</p>'}`)
    }
  })
}

const renderVolunteer = () => {
  const mine = db.requests.filter((request) => request.volunteerId === session?.id && !['done', 'cancelled'].includes(request.status))
  app.innerHTML = shell('My tasks', `<div class="task-grid">${mine.map((request) => `<article class="task-card ${request.status === 'picked_up' ? 'picked' : ''}"><div class="task-top"><span>${request.need}</span><b>Team ${request.team}</b></div><div class="task-meta"><span>${request.gender}</span><small>Created ${request.createdAt}</small></div><button class="task-action ${request.status === 'picked_up' ? 'done' : ''}" data-id="${request.id}">${request.status === 'picked_up' ? 'Done' : 'Pick up'}</button></article>`).join('') || '<div class="panel empty-state wide">No active tasks</div>'}</div>`, 'volunteer')

  document.querySelectorAll<HTMLButtonElement>('.task-action').forEach((button) => button.addEventListener('click', async () => {
    const request = db.requests.find((item) => item.id === button.dataset.id)
    if (!request) return
    const status = request.status === 'assigned' ? 'picked_up' : 'done'
    await apiPatch(`/api/requests/${request.id}`, { status, by: session!.name })
    await syncFromBackend()
    renderVolunteer()
  }))
}

const renderAdmin = () => {
  const active = db.requests.filter((request) => !['done', 'cancelled'].includes(request.status)).length
  app.innerHTML = shell('Control Dashboard', `
    <div class="stats-grid"><article class="stat"><span>Active requests</span><strong>${active}</strong></article><article class="stat"><span>Volunteers</span><strong>${db.people.filter((person) => person.role === 'volunteer').length}</strong></article><article class="stat"><span>Completed</span><strong>${db.requests.filter((request) => request.status === 'done').length}</strong></article></div>
    <div class="admin-layout"><div class="panel live-requests"><div class="panel-title"><h2>Live requests</h2><button id="emergency-button" class="emergency-button">${db.emergency ? 'Stop emergency' : 'Emergency alert'}</button></div><div id="admin-request-list"></div></div>
    <div class="panel staff-panel"><div class="panel-title"><h2>Team management</h2><div class="staff-actions"><button id="bulk-add-person" class="small-button bulk-button">Bulk Add</button><button id="add-person" class="small-button">+ Add</button></div></div><div id="staff-list"></div></div></div>`, 'admin')

  const renderRequests = () => {
    const el = document.querySelector('#admin-request-list')!
    el.innerHTML = db.requests.slice().reverse().map((request) => {
      return `<article class="admin-request"><div><b>Team ${request.team}</b><span>${request.gender} · ${request.need}</span><small>${request.createdAt}</small></div><select data-request="${request.id}" class="assign-select"><option value="">Unassigned</option>${db.people.filter((person) => person.role === 'volunteer').map((person) => `<option value="${person.id}" ${person.id === request.volunteerId ? 'selected' : ''}>${person.name}</option>`).join('')}</select><button class="cancel-request" data-cancel="${request.id}">Cancel</button></article>`
    }).join('') || '<p class="empty-state">No requests</p>'
    el.querySelectorAll<HTMLSelectElement>('.assign-select').forEach((select) => select.addEventListener('change', () => {
      const request = db.requests.find((item) => item.id === select.dataset.request)
      if (!request) return
      request.volunteerId = select.value || undefined
      request.status = select.value ? 'assigned' : 'pending'
      request.assignedAt = select.value ? stamp() : undefined
      request.events.push({ type: select.value ? 'Reassigned manually' : 'Assignment removed', at: stamp(), by: session!.name })
      save(); renderAdmin()
    }))
    el.querySelectorAll<HTMLButtonElement>('.cancel-request').forEach((button) => button.addEventListener('click', () => {
      const request = db.requests.find((item) => item.id === button.dataset.cancel)
      if (!request) return
      request.status = 'cancelled'; request.events.push({ type: 'Request cancelled', at: stamp(), by: session!.name }); save(); renderAdmin()
    }))
  }

  const renderStaff = () => {
    document.querySelector('#staff-list')!.innerHTML = db.people.filter((person) => person.role !== 'admin').map((person) => `<article class="staff-row"><div><b>${person.name}</b><span>${person.role} · ${person.gender}</span></div><div><code>${person.passcode}</code><button data-delete="${person.id}">Delete</button></div></article>`).join('')
    document.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach((button) => button.addEventListener('click', () => {
      const person = db.people.find((item) => item.id === button.dataset.delete)
      if (!person) return
      modal('Delete team member?', `<p>${person.name} will be removed.</p>`, 'Delete', () => {
        db.people = db.people.filter((item) => item.id !== person.id)
        save()
        renderAdmin()
      })
    }))
  }

  renderRequests(); renderStaff()

  document.querySelector('#add-person')?.addEventListener('click', () => modal('Add team member', `<input id="person-name" class="passcode-input" placeholder="Name" /><select id="person-role" class="passcode-input"><option value="volunteer">MC Volunteer</option><option value="usher">Usher</option></select><select id="person-gender" class="passcode-input"><option>Male</option><option>Female</option></select><input id="person-code" class="passcode-input" placeholder="Passcode" inputmode="numeric" />`, 'Add', () => {
    const name = (document.querySelector('#person-name') as HTMLInputElement).value.trim()
    const role = (document.querySelector('#person-role') as HTMLSelectElement).value as Role
    const gender = (document.querySelector('#person-gender') as HTMLSelectElement).value as Gender
    const passcode = (document.querySelector('#person-code') as HTMLInputElement).value.trim()
    if (!name || !passcode) return
    db.people.push({ id: uid(), name, role, gender, passcode, available: true }); save(); renderAdmin()
  }))

  document.querySelector('#bulk-add-person')?.addEventListener('click', () => modal('Bulk add MC volunteers', `<p>Paste one volunteer per line:</p><div class="csv-format">Name,Gender,Passcode</div><textarea id="bulk-volunteers" class="passcode-input bulk-textarea" rows="9" placeholder="Ahmed Hassan,Male,2231&#10;Sara Ahmed,Female,2232"></textarea>`, 'Add volunteers', async () => {
    const text = (document.querySelector('#bulk-volunteers') as HTMLTextAreaElement).value.trim()
    if (!text) return

    const people = text.split('\n').map((line) => line.split(',').map((value) => value.trim())).filter((row) => row.length >= 3).map(([name, gender, passcode]) => ({
      name,
      gender: gender === 'Female' ? 'Female' : 'Male',
      passcode
    }))

    const result = await apiPost('/api/people/bulk', { people })
    await syncFromBackend()
    renderAdmin()

    if (result) {
      modal('Bulk import complete', `<p><b>${result.added.length}</b> volunteers added</p>${result.rejected.length ? `<p>${result.rejected.length} rows rejected due to missing data or duplicate passcodes.</p>` : ''}`)
    }
  }))

  document.querySelector('#emergency-button')?.addEventListener('click', () => {
    db.emergency = !db.emergency; save(); renderAdmin()
  })
}

const API_BASE = 'http://localhost:3001'

const syncFromBackend = async () => {
  try {
    const response = await fetch(`${API_BASE}/api/state`)
    if (!response.ok) return
    const remote = await response.json()
    db.people = remote.people
    db.requests = remote.requests
    db.emergency = remote.emergency
    save()
  } catch {}
}

const apiPost = async (path: string, body: unknown) => {
  try {
    const response = await fetch(`${API_BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!response.ok) throw new Error('Network response was not ok')
    return await response.json()
  } catch (error) {
    console.error('Error in apiPost:', error)
  }
}

const apiPatch = async (path: string, body: unknown) => {
  try {
    const response = await fetch(`${API_BASE}${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!response.ok) throw new Error('Network response was not ok')
    return await response.json()
  } catch (error) {
    console.error('Error in apiPatch:', error)
  }
}

setTimeout(() => {
  document.querySelector('.login-preview')?.classList.add('persisted')
  document.querySelector('.stage')?.classList.add('finished')
}, 6100)

renderApp()
