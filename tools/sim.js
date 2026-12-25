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
