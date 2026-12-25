// Debug only, for the dev page after film.js: plays whole rounds at a steady tapping rate and reports how they went.
window.sim = (seat, stare, rate, kicks) => {
  board(seat)
  const ride = toBrawl(stare)
  let t = 0, next = 0, kick = 0.6, cleared = null, switches = 0, last = null, broken = false, slowest = 0
  const ko = []
  const f = game.fight
  while (game.phase === 'brawl' && t < 40) {
    if (t >= next) { game.w.input.punches++; next += 1 / rate }
    if (kicks && t >= kick) { game.w.input.kicks++; kick += 1.6 }
    const at = performance.now()
    game.update(1 / 60)
    slowest = Math.max(slowest, performance.now() - at)
    t += 1 / 60
    const b = f.brawl
    const down = b.fighters.filter((x) => x.hp === 0).length
    if (down > ko.length && cleared === null) {
      ko.push(+b.time.toFixed(1))
      if (down === 6) cleared = ko.at(-1)
    }
    if (f.target !== last) { switches++; last = f.target }
    for (const o of game.cast) {
      const p = o.person
      if (![p.x, p.z, p.yaw].every(Number.isFinite) || Math.abs(p.x) > 1.6 || Math.abs(p.z) > 8) broken = true
    }
  }
  const b = f.brawl
  return [seat, stare ? 'marked' : 'unmarked', `${rate}/s${kicks ? '+kick' : ''}`, `ride ${ride.toFixed(0)}s`, `ko ${ko}`, `clear ${cleared}`, `handled ${b.fighters.filter((x) => x.handled).length}`, `turns ${switches}`, `score ${Math.round(b.score)}`, `slowest ${slowest.toFixed(1)}ms`, broken ? 'BROKEN' : 'ok'].join('  ')
}

/** Whole arrivals after a short random scuffle: who ended up on the wrong side of the doors, and how long it took. */
window.simArrive = (rounds = 8) => {
  const report = []
  for (let r = 0; r < rounds; r++) {
    board(r % 2 ? 'sit' : 'stand')
    toBrawl(false)
    const scuffle = 0.2 + Math.random() * 6
    for (let t = 0, n = 0; t < scuffle; t += 1 / 60) {
      if (t > n) { game.w.input.punches++; game.w.input.kicks += n % 1 < 0.2 ? 1 : 0; n += 0.15 }
      game.update(1 / 60)
    }
    const b = game.fight.brawl
    const beaten = r % 7
    b.fighters.forEach((f, i) => (f.handled = i < beaten))
    b.time = b.tuning.seconds - 0.001
    game.update(1 / 60)
    const wait = Math.random() * 7
    let t = 0, slowest = 0, there = null, bad = ''
    const x = {}
    while (game.phase === 'arrive' && t < 30) {
      if (r % 3 && t > wait) game.w.input.punches++
      const s = game.sendOff
      const all = [...s.stuck, ...s.free]
      if (there === null && s.stuck.every((k) => k.there)) there = +t.toFixed(1)
      for (const { o } of all) {
        x[o.id] = o.person.x
        if (![o.person.x, o.person.y, o.person.z].every(Number.isFinite)) bad = 'NaN'
      }
      const at = performance.now()
      game.update(1 / 60)
      slowest = Math.max(slowest, performance.now() - at)
      t += 1 / 60
    }
    const inside = Object.entries(x).filter(([, v]) => v < 1.55).map(([id, v]) => `${id}@${v.toFixed(2)}`)
    report.push(`beaten ${beaten} press ${r % 3 ? wait.toFixed(1) : 'none'} in place ${there} took ${t.toFixed(1)}s slowest ${slowest.toFixed(1)}ms ${game.phase} ${bad} ${inside.length ? `INSIDE ${inside}` : 'ok'}`)
  }
  return report
}

/** Milliseconds per drawn frame over a whole arrival, waiting for the graphics card each time. Works in a background tab. */
window.costArrive = () => {
  const gl = stage.renderer.getContext()
  const px = new Uint8Array(4)
  const frames = []
  while (game.phase === 'arrive') {
    const at = performance.now()
    game.update(1 / 60)
    stage.render(0.001)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    frames.push([+(performance.now() - at).toFixed(1), game.sendOff?.a.stage ?? 'result'])
  }
  const sorted = frames.map((f) => f[0]).sort((a, b) => a - b)
  return { frames: frames.length, median: sorted[sorted.length >> 1], p95: sorted[Math.floor(sorted.length * 0.95)], worst: frames.map((f, i) => [...f, i]).sort((a, b) => b[0] - a[0]).slice(0, 4) }
}
