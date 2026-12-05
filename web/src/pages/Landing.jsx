import { Camera, EyeOff, Hand, Layers, MoonStar, Undo2, ArrowRight, Sparkles, Cpu } from 'lucide-react'
import GithubIcon from '../components/GithubIcon.jsx'
import Logo from '../components/Logo.jsx'
import HeroDemo from '../components/HeroDemo.jsx'
import HandGlyph from '../components/HandGlyph.jsx'
import BeforeAfter from '../components/BeforeAfter.jsx'
import { REPO_URL, AUTHOR } from '../config.js'

const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-lamp px-5 py-3 text-[15px] font-semibold text-night transition hover:bg-[#ffc56b]'
const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-line px-5 py-3 text-[15px] font-medium text-chalk transition hover:border-mute hover:bg-raised'

function Nav() {
  const link = 'hidden rounded-lg px-3 py-2 text-sm text-mute transition hover:text-chalk md:inline-block'
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-night/80 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <a href="#/" aria-label="Airink home"><Logo /></a>
        <nav className="flex items-center gap-1" aria-label="Main">
          <a className={link} href="#how">How it works</a>
          <a className={link} href="#gestures">Gestures</a>
          <a className={link} href="#lowlight">Low light</a>
          <a className={link} href="#tech">Under the hood</a>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="ml-1 hidden rounded-lg p-2 text-mute transition hover:text-chalk sm:block" aria-label="Source code on GitHub">
            <GithubIcon size={20} />
          </a>
          <a href="#/studio" className="ml-2 inline-flex items-center rounded-lg bg-lamp px-4 py-2 text-sm font-semibold text-night transition hover:bg-[#ffc56b]">Open studio</a>
        </nav>
      </div>
    </header>
  )
}

function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-14 pb-20 lg:grid-cols-[1fr_1.05fr] lg:pt-24 lg:pb-28">
      <div>
        <h1 className="font-display text-[2.6rem] leading-[1.02] font-bold sm:text-6xl lg:text-[4.25rem]">
          Draw in the air with your index finger.
        </h1>
        <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-mute">
          Airink turns your webcam into a drawing surface. Pick colours with a pinch, erase with three fingers, and test it in a dim room. Nothing to install: open the page and allow the camera. A Python server finds your hand and draws the line.
        </p>
        <div className="mt-9 flex flex-wrap gap-3">
          <a href="#/studio" className={btnPrimary}>Open the studio <ArrowRight size={18} /></a>
          <a href="#how" className={btnGhost}>See how it works</a>
        </div>
        <p className="mt-6 flex items-center gap-2 text-sm text-mute">
          <EyeOff size={16} className="text-ion" /> Python (OpenCV and MediaPipe) does the tracking. No account, nothing saved.
        </p>
      </div>
      <HeroDemo />
    </section>
  )
}

const FEATURES = [
  { icon: Hand, title: 'Your finger is the pen', text: 'Raise your index finger and draw. Lower it to lift the pen. Ink is smoothed, so shaky hands still make clean lines.' },
  { icon: Layers, title: 'Five gestures, no buttons', text: 'Draw, pause, erase, change brush size and pick a colour, all with hand shapes. Buttons are there too if you prefer them.' },
  { icon: MoonStar, title: 'Built for dim rooms', text: 'Airink can brighten a dark picture before it looks for your hand. The low-light lab measures on your own camera whether that helps, and picks the best setting.' },
  { icon: EyeOff, title: 'Nothing is kept', text: 'Camera pictures go to the Python server, are processed in memory and thrown away. Every visitor gets a private board, and nothing is saved or shared.' },
  { icon: Undo2, title: 'Undo, clear and save', text: 'Take back a stroke, clear the board or save your drawing as a PNG. No camera? Draw with the mouse; the Python server draws that too.' },
  { icon: Cpu, title: 'Real Python behind it', text: 'The same OpenCV and MediaPipe code as the desktop app runs on the server. The website is just the camera and the canvas.' },
]

function Features() {
  return (
    <section className="border-y border-line bg-panel/60">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-[0.8fr_1.4fr]">
        <div>
          <h2 className="font-display text-3xl font-bold sm:text-4xl">A drawing board that needs only a webcam</h2>
          <p className="mt-4 max-w-sm text-mute">Built for quick sketches, teaching on a screen share, and anyone who wants to try computer vision without setting anything up.</p>
        </div>
        <ul className="grid gap-x-10 sm:grid-cols-2">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4 border-t border-line py-6">
              <Icon size={22} className="mt-0.5 shrink-0 text-lamp" aria-hidden="true" />
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-mute">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

const STEPS = [
  { title: 'Allow the camera', text: 'The browser asks once. Pictures are sent to the Python server and thrown away after use.' },
  { title: 'Find the hand', text: 'MediaPipe, running in Python, places 21 points on your hand: the wrist, every knuckle and each fingertip.' },
  { title: 'Read the gesture', text: 'Simple geometry in Python decides which fingers are up and whether thumb and index are pinched.' },
  { title: 'Ink appears', text: 'OpenCV paints the smoothed fingertip path onto the board and the page shows it over the live camera, mirrored so left feels like left.' },
]

function How() {
  return (
    <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-24">
      <h2 className="font-display max-w-xl text-3xl font-bold sm:text-4xl">From camera frame to ink in four steps</h2>
      <ol className="mt-12 grid gap-8 md:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-full border border-lamp/60 font-display text-sm font-bold text-lamp">{i + 1}</span>
              {i < STEPS.length - 1 && <span className="hidden h-px flex-1 bg-line md:block" aria-hidden="true" />}
            </div>
            <h3 className="mt-5 font-semibold">{s.title}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-mute">{s.text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

const GESTURE_LIST = [
  { name: 'draw', title: 'Draw', text: 'Index finger up, others folded.' },
  { name: 'pause', title: 'Pause', text: 'Index and middle finger up. Moves the cursor without ink.' },
  { name: 'erase', title: 'Erase', text: 'Three fingers up. Sweep over the ink to wipe it.' },
  { name: 'resize', title: 'Brush size', text: 'Open hand. Spread thumb and little finger wider for a thicker brush.' },
  { name: 'select', title: 'Pick a colour', text: 'Pinch thumb and index while pointing at the colour bar.' },
]

function Gestures() {
  return (
    <section id="gestures" className="scroll-mt-20 border-y border-line bg-panel/60">
      <div className="mx-auto max-w-6xl px-5 py-24">
        <h2 className="font-display max-w-2xl text-3xl font-bold sm:text-4xl">Five hand shapes are all you need</h2>
        <p className="mt-4 max-w-xl text-mute">The rules look at finger positions relative to your hand size, so they work whether you sit close to the camera or far away.</p>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {GESTURE_LIST.map((g) => (
            <li key={g.name} className="rounded-2xl border border-line bg-night p-5">
              <HandGlyph name={g.name} className="mx-auto h-36" />
              <h3 className="mt-4 font-semibold">{g.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-mute">{g.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function LowLight() {
  return (
    <section id="lowlight" className="mx-auto grid max-w-6xl scroll-mt-20 items-center gap-12 px-5 py-24 lg:grid-cols-[0.9fr_1.1fr]">
      <div>
        <h2 className="font-display text-3xl font-bold sm:text-4xl">Dim room? Measure what actually helps</h2>
        <p className="mt-5 max-w-md leading-relaxed text-mute">
          A dark webcam picture is full of grain. Brightening it can help the hand tracker, but it also makes the grain louder, so it does not always help. Airink brightens a dark picture with OpenCV (a light blur, a brightness curve and local contrast) before it looks for your hand, and you can switch it off.
        </p>
        <p className="mt-4 max-w-md leading-relaxed text-mute">
          The low-light lab records a few seconds from your camera, darkens those frames in steps, and counts how often a hand is still found with each setting, then recommends one. The numbers are yours, measured on your own camera by the Python server.
        </p>
        <a href="#/studio?tab=lab" className={`${btnGhost} mt-8`}>Run the low-light lab <ArrowRight size={18} /></a>
      </div>
      <BeforeAfter />
    </section>
  )
}
const TECH = [
  ['MediaPipe Hands (Python)', 'Google’s open-source hand-landmark model, run by the Python server (mediapipe 0.10.21).'],
  ['FastAPI and OpenCV', 'The Python server receives camera pictures, brightens dark ones, finds the hand, draws the lines and sends back the drawing.'],
  ['React and Vite', 'The page only shows the live camera with the Python drawing on top, at 640 by 480.'],
  ['Rule-based gestures', 'Finger geometry decides the gesture. A small trained neural network is available in the desktop version.'],
  ['Tested logic', 'Gesture rules, the drawing and the server are covered by Python unit tests; the page has its own small tests.'],
]

function Tech() {
  return (
    <section id="tech" className="scroll-mt-20 border-t border-line bg-panel/60">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 py-24 lg:grid-cols-[0.8fr_1.4fr]">
        <div>
          <h2 className="font-display text-3xl font-bold sm:text-4xl">Under the hood</h2>
          <p className="mt-4 max-w-sm text-mute">Open source. The same ideas also run as a desktop app with OpenCV and as a Python project you can train yourself.</p>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className={`${btnGhost} mt-8`}><GithubIcon size={18} /> View the code</a>
        </div>
        <dl>
          {TECH.map(([k, v]) => (
            <div key={k} className="grid gap-1 border-t border-line py-5 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt className="font-semibold">{k}</dt>
              <dd className="text-[15px] leading-relaxed text-mute">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

function Closing() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-24 text-center">
      <Sparkles className="mx-auto text-lamp" aria-hidden="true" />
      <h2 className="font-display mx-auto mt-5 max-w-2xl text-3xl font-bold sm:text-5xl">Your hand is ready when you are</h2>
      <p className="mx-auto mt-4 max-w-md text-mute">It takes one click to allow the camera and a few seconds to load the model on first use.</p>
      <a href="#/studio" className={`${btnPrimary} mt-8`}><Camera size={18} /> Open the studio</a>
    </section>
  )
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-5 py-8 text-sm text-mute sm:flex-row sm:items-center">
        <Logo className="text-base" />
        <p>Built by <a className="text-chalk underline decoration-line underline-offset-4 hover:decoration-mute" href={AUTHOR.url} target="_blank" rel="noreferrer">{AUTHOR.name}</a>. Hand tracking by MediaPipe, running in Python. Pictures are processed in memory and not saved.</p>
      </div>
    </footer>
  )
}

export default function Landing() {
  return (
    <div className="min-h-screen">
      <a href="#how" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-lamp focus:px-3 focus:py-2 focus:text-night">Skip to content</a>
      <Nav />
      <main>
        <Hero />
        <Features />
        <How />
        <Gestures />
        <LowLight />
        <Tech />
        <Closing />
      </main>
      <Footer />
    </div>
  )
}
