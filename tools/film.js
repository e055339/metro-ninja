// Debug only, for the dev page: drives the game by hand and lays out frames side by side.
window.hold = true
const HEAD = 3
import('/src/offenders.ts').then((m) => (window.placesFor = m.placesFor))
game.pause = () => {}
game.asked = true

/** Starts a ride with the given six, or whoever turns up. */
window.board = (seat = 'stand', ids) => {
  document.querySelector('#film')?.remove()
  document.querySelector(`[data-seat='${seat}']`)?.click()
  game.seat = seat
  game.ride()
  if (ids) {
    game.seatEveryone(ids)
    game.patience.offenders.forEach((o, i) => (o.id = ids[i]))
  }
}

/** Turns the head straight to someone. */
window.lookAt = (id) => {
  const v = rig.position.clone()
  game.everyone[id].person.jointAt(HEAD, v)
  rig.yaw += rig.angleTo(v)
  rig.pitch = Math.atan2(v.y - 0.12 - rig.position.y, Math.hypot(v.x - rig.position.x, v.z - rig.position.z))
}

window.run = (seconds, each) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    each?.()
    stage.camera.updateMatrixWorld()
    game.update(1 / 60)
  }
}

/** Rides on until the fight. stare: whether everyone gets written down. */
window.toBrawl = (stare = true) => {
  let n = 0
  while (game.phase !== 'brawl' && n++ < 6000) {
    const p = game.patience
    const id = stare && game.phase === 'ride' && p.offenders.find((o) => o.acting && !p.ledger.has(o.id))?.id
    if (id) lookAt(id)
    game.update(1 / 60)
  }
  return n / 60
}

/** Rides, fights nobody and pulls in, with this many of the six already beaten. */
window.toArrive = (beaten = 6, seat = 'stand', ids) => {
  board(seat, ids)
  toBrawl(false)
  run(1)
  const b = game.fight.brawl
  b.fighters.forEach((f, i) => (f.handled = i < beaten))
  b.time = b.tuning.seconds - 0.01
  run(0.02)
  return game.phase
}

window.film = (steps, cols, before = () => {}) => {
  const src = stage.renderer.domElement
  const w = Math.floor(innerWidth / cols)
  const h = Math.floor((w * src.height) / src.width)
  document.querySelector('#film')?.remove()
  const out = document.createElement('canvas')
  out.id = 'film'
  out.width = w * cols * 2
  out.height = h * Math.ceil(steps.length / cols) * 2
  out.style.cssText = `position:fixed;left:0;top:0;z-index:99;width:${w * cols}px`
  document.body.append(out)
  const g = out.getContext('2d')
  g.scale(2, 2)
  const log = []
  steps.forEach((s, i) => {
    before(i)
    run(s)
    stage.render(0.01)
    g.drawImage(src, (i % cols) * w, Math.floor(i / cols) * h, w, h)
    const b = game.fight?.brawl
    const label = game.phase === 'brawl' && b ? `${b.time.toFixed(1)} c${b.combo} hp${b.fighters.map((f) => Math.round(f.hp))}` : game.sendOff ? `${game.sendOff.a.stage} ${game.sendOff.a.clock.toFixed(2)}` : game.phase
    g.fillStyle = '#fff'
    g.font = '10px sans-serif'
    g.fillText(label, (i % cols) * w + 4, Math.floor(i / cols) * h + 11)
    log.push(label)
  })
  return log.join(' | ')
}

/** Everyone given, seen from the front or wherever turn says, in one sheet. */
window.portraits = (ids, cols, { turn = 0.5, far = 1.5, up = 1.05, acting = true, wait = 0.9, tall = 1.2 } = {}) => {
  const src = stage.renderer.domElement
  const cam = stage.camera
  const w = Math.floor(innerWidth / cols)
  const h = Math.floor(w * tall)
  document.querySelector('#film')?.remove()
  const out = document.createElement('canvas')
  out.id = 'film'
  out.width = w * cols * 2
  out.height = h * Math.ceil(ids.length / cols) * 2
  out.style.cssText = `position:fixed;left:0;top:0;z-index:99;width:${w * cols}px`
  document.body.append(out)
  const g = out.getContext('2d')
  const places = placesFor(() => 0.9)
  const fists = cam.children[0]
  ids.forEach((id, i) => {
    const o = game.everyone[id]
    for (const other of Object.values(game.everyone)) other.show(false)
    o.sitDown(places[id], Math.random)
    o.act(acting)
    o.person.settle()
    for (let t = 0; t < wait; t += 1 / 60) {
      o.update(1 / 60, null)
      o.carry(1 / 60)
    }
    const a = o.person.yaw + (o.person.mirrored ? -turn : turn)
    cam.position.set(o.person.x + Math.sin(a) * far, up + 0.15, o.person.z + Math.cos(a) * far)
    cam.lookAt(o.person.x, up - 0.1, o.person.z)
    fists.visible = false
    stage.render(0.01)
    const cut = Math.min(src.width, src.height / tall)
    g.drawImage(src, (src.width - cut) / 2, 0, cut, src.height, (i % cols) * w * 2, Math.floor(i / cols) * h * 2, w * 2, h * 2)
  })
}

/** Milliseconds per frame, waiting for the graphics card each time. */
window.cost = (frames = 60) => {
  const gl = stage.renderer.getContext()
  const px = new Uint8Array(4)
  let logic = 0
  const all = performance.now()
  for (let i = 0; i < frames; i++) {
    const at = performance.now()
    game.update(1 / 60)
    logic += performance.now() - at
    stage.render(0.001)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
  }
  const { calls, triangles } = stage.renderer.info.render
  return { frame: +((performance.now() - all) / frames).toFixed(1), logic: +(logic / frames).toFixed(2), calls, triangles, size: [stage.renderer.domElement.width, stage.renderer.domElement.height] }
}
