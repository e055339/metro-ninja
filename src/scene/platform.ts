import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { LIGHT_RANGE, type Room, baked, loadLight, photograph, unflip } from './baked'
import { PLATFORM } from './layout'
import { NamePlate, floorTexture, posterSheet, tactileTexture } from './textures'

const ROOM: Room = {
  min: new THREE.Vector3(1.6, 0, -40),
  max: new THREE.Vector3(PLATFORM.back, PLATFORM.height, 40),
  probe: new THREE.Vector3(3.6, 1.3, 0),
}
const LAMP = new THREE.Color(1.0, 0.985, 0.95).multiplyScalar(3.4)
/** As bright as when the light was baked, so reflections match. */
const LAMP_TRUE = new THREE.Color(1.0, 0.97, 0.9).multiplyScalar(17)

export interface Platform {
  group: THREE.Group
  /** Puts this station's name on every plate. */
  setName(station: string): void
}

function materials(light: THREE.Texture, plate: THREE.Texture) {
  const terrazzo = floorTexture(true)
  terrazzo.repeat.set(1 / 1.2, 1 / 1.2)
  const studs = tactileTexture()
  studs.repeat.set(1 / 0.3, 1 / 0.3)
  const lit = (options: THREE.MeshStandardMaterialParameters, depth?: number) =>
    baked(new THREE.MeshStandardMaterial({ lightMap: light, lightMapIntensity: LIGHT_RANGE, ...options }), ROOM, depth)
  const colour = (r: number, g: number, b: number) => new THREE.Color(r, g, b)
  return {
    wall: lit({ color: colour(0.7, 0.71, 0.68), roughness: 0.3 }),
    ceiling: lit({ color: colour(0.62, 0.63, 0.62), roughness: 0.7 }),
    tiles: lit({ map: terrazzo, color: colour(0.78, 0.78, 0.76), roughness: 0.2 }, 0.68),
    nosing: lit({ color: colour(0.55, 0.55, 0.52), roughness: 0.6 }, 0.68),
    tactile: lit({ map: studs, roughness: 0.6 }, 0.68),
    blue: lit({ color: colour(0.012, 0.1, 0.4), roughness: 0.35 }),
    steel: lit({ color: colour(0.6, 0.6, 0.59), metalness: 0.72, roughness: 0.32 }),
    dark: lit({ color: colour(0.025, 0.027, 0.03), roughness: 0.6 }),
    red: lit({ color: colour(0.55, 0.03, 0.025), roughness: 0.35 }),
    poster: lit({ map: posterSheet(), roughness: 0.25 }),
    name: lit({ map: plate, roughness: 0.3 }),
    lamp: new THREE.MeshBasicMaterial({ color: LAMP_TRUE }),
  }
}

export async function loadPlatform(renderer: THREE.WebGLRenderer): Promise<Platform> {
  const base = `${import.meta.env.BASE_URL}platform/`
  const [model, light] = await Promise.all([
    new GLTFLoader().loadAsync(`${base}platform.glb`),
    loadLight(`${base}light.webp`),
  ])
  const plate = new NamePlate()
  const kit = materials(light, plate.texture)
  unflip(kit)
  const group = new THREE.Group()
  const meshes: THREE.Mesh[] = []
  model.scene.updateMatrixWorld(true)
  model.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh) })
  for (const mesh of meshes) {
    mesh.material = kit[(mesh.material as THREE.Material).name as keyof typeof kit]
    mesh.receiveShadow = true
    // On show for a few seconds only, and all of it has to be ready the moment the train pulls in.
    mesh.frustumCulled = false
    group.add(mesh)
  }
  photograph(renderer, group, ROOM.probe)
  kit.lamp.color.copy(LAMP)
  return { group, setName: (station) => plate.set(station) }
}
