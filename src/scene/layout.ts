/** Car dimensions in metres. x runs across the car, y up, z along it. */
export const CAR = {
  halfWidth: 1.45,
  halfLength: 8,
  height: 2.2,
  doors: [-5.2, 0, 5.2],
  doorHalf: 0.7,
  doorHeight: 1.92,
  /** How thick the wall is in the doorway. */
  wall: 0.1,
  windowBottom: 0.86,
  windowTop: 1.72,
  seatDepth: 0.5,
  seatHeight: 0.45,
  poleRadius: 0.019,
  /** Height of the wrist of someone holding a strap. */
  strapWrist: 1.585,
} as const

/** The station platform as the car sees it once stopped. Its floor is level with the car's. */
export const PLATFORM = { back: 6.2, height: 2.95, from: -11, to: 19 } as const

/** Metres of tunnel a second at full speed. */
export const CRUISE = 17

export interface Span {
  from: number
  to: number
  seats: number
}

export const BENCHES: Span[] = [
  { from: -7.9, to: -6.08, seats: 4 },
  { from: -4.36, to: -0.84, seats: 7 },
  { from: 0.84, to: 4.36, seats: 7 },
  { from: 6.08, to: 7.9, seats: 4 },
]

export interface Pole {
  x: number
  z: number
}

export const POLES: Pole[] = [
  ...[-5.2, -1.95, 1.95, 5.2].map((z) => ({ x: 0, z })),
  ...[-1, 1].flatMap((side) =>
    [-6.0, -4.42, -0.78, 0.78, 4.42, 6.0].map((z) => ({ x: side * 0.93, z })),
  ),
]

export interface Box {
  min: readonly [number, number, number]
  max: readonly [number, number, number]
}

/** Seat blocks that bodies land on and slide off. */
export const SEAT_BOXES: Box[] = [-1, 1].flatMap((side) =>
  BENCHES.map((b): Box => {
    const wall = side * CAR.halfWidth
    const edge = wall - side * CAR.seatDepth
    return {
      min: [Math.min(wall, edge), 0, b.from],
      max: [Math.max(wall, edge), CAR.seatHeight, b.to],
    }
  }),
)

export const seatZ = (bench: number, seat: number) => {
  const b = BENCHES[bench]
  return b.from + ((seat + 0.5) * (b.to - b.from)) / b.seats
}

export const nearestDoor = (z: number) =>
  CAR.doors.reduce((best, d) => (Math.abs(z - d) < Math.abs(z - best) ? d : best))

export function isWindow(y: number, z: number): boolean {
  if (y < CAR.windowBottom - 0.1 || y > CAR.windowTop + 0.1) return false
  return Math.abs(z) < CAR.halfLength - 0.2
}
