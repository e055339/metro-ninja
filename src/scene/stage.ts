import * as THREE from 'three'
import { CAR, PLATFORM } from './layout'

const AMBIENT = 0.8
const KEY = 0.9

// AgX alone is a little grey for a room this white: add back contrast and colour.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    color = AgXToneMapping( color );
    color = pow( color, vec3( 1.3, 1.33, 1.36 ) ) * vec3( 1.1, 1.085, 1.075 );
    return clamp( mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 1.22 ), 0.0, 1.0 );
  }`,
)

/** Renderer and the live lamps. The car carries its own baked light; these are for whoever is in it. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.03, 40)
  private readonly key = new THREE.DirectionalLight(0xfff6e8, KEY)
  private readonly rage = new THREE.PointLight(0xff2a12, 0, 9, 1.4)
  private pixelRatio: number
  private slow = 0
  private samples = 0

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.toneMapping = THREE.CustomToneMapping
    this.renderer.toneMappingExposure = 1.42
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
    this.renderer.setPixelRatio(this.pixelRatio)
    this.scene.background = new THREE.Color(0x07090c)

    this.key.position.set(0.9, 6, 0.8)
    this.key.castShadow = true
    this.key.shadow.mapSize.set(2048, 1024)
    const c = this.key.shadow.camera
    c.left = -CAR.halfLength
    c.right = CAR.halfLength
    c.top = 2.2
    c.bottom = -2.2
    c.near = 1
    c.far = 8
    c.up.set(1, 0, 0)
    this.key.shadow.bias = -0.0006
    this.key.shadow.normalBias = 0.02
    this.key.shadow.radius = 4
    this.rage.position.set(0, 1.9, 0)
    this.scene.add(this.key, this.key.target, this.rage)
    this.scene.environmentIntensity = AMBIENT
    this.scene.add(this.camera)
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** level dims the car lights, rage tints them red. */
  setMood(level: number, rage: number) {
    this.key.intensity = KEY * level
    this.scene.environmentIntensity = AMBIENT * level
    this.rage.intensity = rage * 14
  }

  /** Lets people throw shadows on the platform too, or only inside the car, where they stay sharper. */
  setOutdoors(on: boolean) {
    const c = this.key.shadow.camera
    c.top = on ? PLATFORM.back + 0.3 : 2.2
    c.updateProjectionMatrix()
  }

  render(frameSeconds: number) {
    this.renderer.render(this.scene, this.camera)
    this.tuneQuality(frameSeconds)
  }

  /** Steps resolution, then shadows, down when frames stay slow. */
  private tuneQuality(frameSeconds: number) {
    if (frameSeconds > 0.2) return
    this.samples++
    // Phones saving power hold a steady 30 a second; that is not a reason to blur the picture.
    if (frameSeconds > 1 / 26) this.slow++
    if (this.samples < 90) return
    if (this.slow > 45) {
      if (this.pixelRatio > 1) {
        this.pixelRatio = Math.max(1, this.pixelRatio - 0.35)
        this.renderer.setPixelRatio(this.pixelRatio)
      } else if (this.key.castShadow) {
        this.key.castShadow = false
      }
    }
    this.samples = 0
    this.slow = 0
  }
}
