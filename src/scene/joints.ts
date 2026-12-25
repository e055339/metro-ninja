/** Joint order shared by poses, physics and skeleton. The figure faces +z, so its left is +x. */
export const J = {
  pelvis: 0, belly: 1, chest: 2, head: 3,
  shL: 4, shR: 5, elL: 6, elR: 7, haL: 8, haR: 9,
  hipL: 10, hipR: 11, knL: 12, knR: 13, foL: 14, foR: 15,
} as const
export type Joint = keyof typeof J
export const JOINTS = 16

type P3 = [number, number, number]

/** Where each joint sits on one person's body as modelled: arms held out, feet on y = 0. */
export type Build = Float32Array

/** An average adult, for anything that has no model of its own. */
const AVERAGE: Record<Joint, P3> = {
  pelvis: [0, 0.848, -0.004],
  belly: [0, 0.994, -0.028],
  chest: [0, 1.259, 0.003],
  head: [0, 1.535, 0.035],
  shL: [0.167, 1.259, 0.003],
  shR: [-0.167, 1.259, 0.003],
  elL: [0.318, 1.093, 0.009],
  elR: [-0.318, 1.093, 0.009],
  haL: [0.431, 0.986, 0.168],
  haR: [-0.431, 0.986, 0.168],
  hipL: [0.105, 0.831, -0.014],
  hipR: [-0.105, 0.831, -0.014],
  knL: [0.141, 0.48, 0.016],
  knR: [-0.141, 0.48, 0.016],
  foL: [0.168, 0.084, -0.002],
  foR: [-0.168, 0.084, -0.002],
}

export function averageBuild(): Build {
  const out = new Float32Array(JOINTS * 3)
  for (const [name, p] of Object.entries(AVERAGE) as [Joint, P3][]) out.set(p, J[name] * 3)
  return out
}
