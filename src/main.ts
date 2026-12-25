import './style.css'
import * as THREE from 'three'
import { Sound } from './audio'
import { BYSTANDERS, looseSlipper } from './cast'
import { Game } from './game'
import { Hud } from './hud'
import { Input } from './input'
import { OFFENDERS } from './offenders'
import { Rig } from './rig'
import { loadCar } from './scene/car'
import { Fists } from './scene/fists'
import { Fx } from './scene/fx'
import { loadPerson } from './scene/models'
import { Person } from './scene/person'
import { Stage } from './scene/stage'

const LONGEST_STEP = 0.05

async function start(canvas: HTMLCanvasElement, hud: Hud, sound: Sound, onGame: (game: Game) => void) {
  const stage = new Stage(canvas)
  let asked = 1
  THREE.DefaultLoadingManager.onProgress = (_url, done, total) => {
    asked = Math.max(asked, total)
    hud.loading(done / asked)
  }
  hud.loading(0)
  const names = [...Object.keys(OFFENDERS), ...Object.keys(BYSTANDERS)]
  const [car, player, ...models] = await Promise.all([loadCar(stage.renderer), loadPerson('player'), ...names.map(loadPerson)])
  THREE.DefaultLoadingManager.onProgress = () => {}

  stage.scene.environment = car.probe
  stage.scene.add(car.group)
  const people = Object.fromEntries(models.map((m, i) => [names[i], new Person(m)]))
  for (const p of Object.values(people)) stage.scene.add(p.group)
  const rig = new Rig(stage.camera, matchMedia('(prefers-reduced-motion: reduce)').matches)
  const fists = new Fists(player, looseSlipper(people.uncle.group, 'slipper-r'))
  stage.camera.add(fists.group)
  const fx = new Fx(stage.renderer)
  stage.scene.add(fx.group)

  const game = new Game({ stage, car, rig, input: new Input(canvas), hud, sound, fx, fists, people })
  onGame(game)

  const fit = () => {
    rig.fit(innerWidth / innerHeight)
    stage.resize(innerWidth, innerHeight)
  }
  addEventListener('resize', fit)
  fit()
  // Everything the fight and the platform need is drawn once now, so neither the first punch nor the last stop stutters.
  fists.group.visible = true
  car.setStation(0)
  await stage.renderer.compileAsync(stage.scene, stage.camera)
  stage.render(0)
  fists.group.visible = false
  car.setStation(null)
  stage.render(0)

  let last = performance.now()
  const frame = (now: number) => {
    requestAnimationFrame(frame)
    const real = (now - last) / 1000
    last = now
    if (import.meta.env.DEV && (window as { hold?: boolean }).hold) return
    game.update(Math.min(LONGEST_STEP, real))
    stage.render(real)
  }
  requestAnimationFrame(frame)
  if (import.meta.env.DEV) {
    Object.assign(window, {
      game, stage, rig, people,
      advance(seconds: number, step = 1 / 60) {
        for (let t = 0; t < seconds; t += step) game.update(step)
        stage.render(step)
      },
    })
  }
}

const sound = new Sound()
let game: Game | null = null
const hud = new Hud(document.getElementById('hud')!, () => game?.toggleSound())
start(document.getElementById('game') as HTMLCanvasElement, hud, sound, (g) => { game = g }).catch((error: unknown) => {
  console.error(error)
  hud.failed()
})
