import './intro-skip.css'
import './intro-responsive.css'

type Role = 'admin' | 'volunteer' | 'usher'

// Recovered from the approved December 7–8 version and matched to the reference video.
export function mountIntro(app: HTMLDivElement, onSelect: (role: Role) => void) {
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
  </main>
`


  const intro = app.querySelector<HTMLElement>('.intro')!
  const stage = app.querySelector<HTMLElement>('.stage')!
  const preview = app.querySelector<HTMLElement>('.login-preview')!
  const roles = app.querySelector<HTMLElement>('.roles')!
  const originalRoles = roles.innerHTML
  // The music is fetched only when the intro plays, so later visits do not download it.
  const audio = new Audio()
  audio.volume = 0.72
  let disposed = false
  let finished = false
  let silenced = false
  let skipKey = ''
  let timer: ReturnType<typeof setTimeout>
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  // The full intro plays once per device; later visits open straight to the roles.
  const introKey = 'acpc-intro-seen'
  let seen = false
  try { seen = localStorage.getItem(introKey) === 'yes' } catch { /* Play the intro. */ }
  const finish = () => {
    if (disposed) return
    clearTimeout(timer)
    finished = true
    try { localStorage.setItem(introKey, 'yes') } catch { /* Shown again next time. */ }
    stage.classList.add('finished')
    preview.classList.add('persisted')
    preview.inert = false
  }
  const playVisual = () => {
    clearTimeout(timer)
    finished = false
    preview.inert = true
    preview.classList.remove('persisted')
    stage.classList.remove('finished')
    intro.classList.remove('played')
    void intro.offsetWidth
    intro.classList.add('played')
    timer = setTimeout(finish, 6100)
  }
  const playAudio = () => {
    audio.preload = 'auto'
    audio.src = '/assets/intro.mp3'
    audio.play().then(() => {
      if (disposed || silenced) audio.pause()
    }).catch(() => {
      // Autoplay may be blocked. User interaction skips the intro instead.
    })
  }
  const stopAudio = () => {
    silenced = true
    audio.pause()
  }
  const skip = () => {
    stopAudio()
    intro.classList.add('skipped')
    roles.classList.add('roles-restored')
    finish()
  }
  const onClick = (event: MouseEvent) => {
    if (disposed) return
    stopAudio()
    if (finished) return
    // Consume the skip click so it cannot also activate a newly revealed role.
    event.preventDefault()
    event.stopImmediatePropagation()
    skip()
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    stopAudio()
    if (finished && !skipKey) return
    event.preventDefault()
    event.stopImmediatePropagation()
    skipKey = event.key
    skip()
    roles.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key !== skipKey) return
    event.preventDefault()
    event.stopImmediatePropagation()
    skipKey = ''
  }
  const onPlay = () => {
    // A pending play request must not restart the theme after a skip.
    if (disposed || silenced) audio.pause()
  }
  const removeListeners = () => {
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('keyup', onKeyUp, true)
    audio.removeEventListener('play', onPlay)
  }
  const onRole = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-role]')
    if (!button || !finished) return
    audio.pause()
    onSelect(button.dataset.role as Role)
  }
  const showRoles = () => {
    roles.innerHTML = originalRoles
    roles.classList.add('roles-restored')
    roles.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }
  intro.addEventListener('click', onRole)
  document.addEventListener('click', onClick, true)
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('keyup', onKeyUp, true)
  audio.addEventListener('play', onPlay)
  // Without the intro the role buttons must not wait for its delayed entrance: show the skipped screen at once.
  if (reduced || seen) skip()
  else {
    playVisual()
    playAudio()
  }
  return {
    showRoles,
    destroy() { disposed = true; clearTimeout(timer); removeListeners(); stopAudio(); audio.removeAttribute('src'); audio.load(); intro.removeEventListener('click', onRole) },
  }
}
