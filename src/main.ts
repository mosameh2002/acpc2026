import './style.css'

const app = document.querySelector<HTMLDivElement>('#app')!

app.innerHTML = `
  <main class="intro" aria-label="ACPC introduction">
    <div class="cinema-backdrop" aria-hidden="true">
      <div class="balloons">
        ${Array.from({ length: 32 }, (_, index) => `<i class="balloon balloon-${index % 4}" style="--i:${index}"></i>`).join('')}
      </div>
    </div>
    <div class="stage" aria-hidden="true">
      <div class="flare flare-left"></div>
      <div class="flare flare-right"></div>
      <div class="ring ring-one"></div>
      <div class="ring ring-two"></div>
      <img class="logo" src="/assets/acpc-logo.png" alt="ACPC Africa & Arab Collegiate Programming Championship" />
      <div class="title-wrap">
        <div class="title-line"></div>
        <h1>AFRICA <span>&amp;</span> ARAB</h1>
        <p>Collegiate Programming Championship</p>
      </div>
    </div>

    <section class="login-preview">
      <img src="/assets/acpc-logo.png" alt="ACPC" />
      <div class="edition-year">2026</div>
      <h2>Movement Control</h2>
      <p>Choose your workspace</p>
      <div class="roles">
        <button>Admin</button>
        <button>MC Volunteer</button>
        <button>Usher</button>
      </div>
    </section>

    <button class="sound-toggle" type="button" aria-label="Enable intro sound">♪</button>
  </main>
`

const intro = document.querySelector<HTMLElement>('.intro')!
const soundToggle = document.querySelector<HTMLButtonElement>('.sound-toggle')!
const audio = new Audio('/assets/intro.mp3')
audio.volume = 0.72

let audioStarted = false

const playIntro = () => {
  intro.classList.remove('played')
  void intro.offsetWidth
  intro.classList.add('played')

  if (audioStarted) {
    audio.pause()
    audio.currentTime = 0
  }

  audio.play().then(() => {
    audioStarted = true
  }).catch(() => {})
}

soundToggle.addEventListener('click', () => {
  if (audio.paused) {
    audio.play().then(() => { audioStarted = true }).catch(() => {})
  } else {
    audio.pause()
  }
})

playIntro()

window.addEventListener('load', () => {
  soundToggle.classList.toggle('active', !audio.paused)
})
