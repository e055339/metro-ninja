import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { CAR } from './layout'
import {
  LedSign, brushedTexture, doorBandTexture, floorTexture, posterSheet, priorityTexture, routeTexture, stickerTexture,
} from './textures'

const { halfWidth: W, halfLength: L, height: H } = CAR
const PROBE = new THREE.Vector3(0, 1.2, 0)
/** Brightest value the baked light picture can hold, times pi because three expects irradiance. */
const LIGHT_RANGE = 2.6 * Math.PI

const tunnelShader = {
  vertexShader: `
    varying vec2 vPos;
    void main() {
      vPos = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vPos;
    uniform float uOffset;
    uniform float uBlur;
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    void main() {
      float x = vPos.x + uOffset;
      float y = vPos.y;
      vec3 col = mix(vec3(0.004, 0.005, 0.007), vec3(0.012, 0.014, 0.018), smoothstep(-1.2, 1.0, y));
      float rib = smoothstep(0.92, 1.0, sin(x * 5.0) * 0.5 + 0.5);
      col += vec3(0.010, 0.011, 0.013) * rib * (1.0 - uBlur * 0.8);
      for (int i = 0; i < 4; i++) {
        float cy = 0.28 + float(i) * 0.09 + sin(x * 0.7 + float(i)) * 0.012;
        col += vec3(0.02, 0.022, 0.026) * smoothstep(0.014, 0.0, abs(y - cy));
      }
      float cell = 7.0;
      float dx = (fract(x / cell) - 0.5) * cell;
      float width = 0.1 + uBlur * 0.9;
      float lamp = exp(-pow(dx / width, 2.0)) * smoothstep(0.075, 0.02, abs(y - 0.55));
      float glow = exp(-pow(dx / (width + 0.8), 2.0)) * exp(-pow((y - 0.55) / 0.45, 2.0));
      vec3 warm = mix(vec3(1.0, 0.93, 0.78), vec3(0.75, 0.9, 1.0), step(0.6, hash(floor(x / cell))));
      col += warm * (lamp * 1.6 + glow * 0.12);
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
}

/** Shared by every surface of the car: dims the lamps and turns the air red. */
const mood = { uLamp: { value: new THREE.Color(1, 1, 1) } }

/**
 * Lights a surface from the baked picture only. The live lamps then just supply the shadows people throw,
 * and reflections are bent to fit the inside of the car so the ceiling lights run along the floor.
 */
function baked(m: THREE.MeshStandardMaterial, shadowDepth = 0.55) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLamp = mood.uLamp
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 carPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          carPos = instanceMatrix * carPos;
        #endif
        vCarPos = (modelMatrix * carPos).xyz;`)
    const box = (v: THREE.Vector3) => `vec3(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`
    const reflections = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
      /reflectVec = transformDirectionByInverseViewMatrix\( reflectVec, viewMatrix \);/,
      `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
       vec3 far = max((${box(new THREE.Vector3(W, H, L))} - vCarPos) / reflectVec, (${box(new THREE.Vector3(-W, 0, -L))} - vCarPos) / reflectVec);
       reflectVec = normalize(vCarPos + reflectVec * max(0.0, min(min(far.x, far.y), far.z)) - ${box(PROBE)});`,
    )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCarPos;\nuniform vec3 uLamp;')
      .replace('#include <envmap_physical_pars_fragment>', reflections)
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('#include <lights_fragment_maps>', `
        reflectedLight.directDiffuse *= 0.0;
        reflectedLight.directSpecular *= 0.0;
        irradiance = vec3(0.0);
        #include <lights_fragment_maps>
        float open = mix(${(1 - shadowDepth).toFixed(3)}, 1.0, getShadowMask());
        #ifdef USE_LIGHTMAP
          irradiance = lightMapIrradiance * open * uLamp;
          float lit = clamp(dot(lightMapTexel.rgb, vec3(0.6)) * 2.2, 0.0, 1.0);
          radiance *= mix(0.35, 1.0, lit) * mix(0.8, 1.0, open);
        #endif
        radiance *= uLamp;`)
  }
  return m
}

export interface Car {
  group: THREE.Group
  led: LedSign
  /** What the inside of the car looks like from its middle, for lighting people. */
  probe: THREE.Texture
  /** speed runs from 0 (stopped) to 1 (cruising). */
  update(dt: number, speed: number, sway: number): void
  setLights(level: number, rage: number): void
}

function materials(light: THREE.Texture) {
  const brushed = brushedTexture()
  brushed.repeat.set(1.6, 1.6)
  const floorMap = floorTexture()
  floorMap.repeat.set(1.1, 1.1)
  const linear = (r: number, g: number, b: number) => new THREE.Color(r, g, b)
  const lit = (options: THREE.MeshStandardMaterialParameters, depth?: number) =>
    baked(new THREE.MeshStandardMaterial({ lightMap: light, lightMapIntensity: LIGHT_RANGE, ...options }), depth)
  const print = (map: THREE.Texture, roughness = 0.4) => lit({ map, roughness })
  return {
    cream: lit({ color: linear(0.74, 0.715, 0.63), roughness: 0.38 }),
    ceiling: lit({ color: linear(0.8, 0.79, 0.74), roughness: 0.55 }),
    floor: lit({ map: floorMap, roughness: 0.17 }, 0.68),
    seat: lit({ color: linear(0.045, 0.4, 0.42), roughness: 0.24 }),
    priority: lit({ color: linear(0.012, 0.035, 0.17), roughness: 0.24 }),
    steel: lit({ color: linear(0.6, 0.6, 0.59), map: brushed, metalness: 0.72, roughness: 0.34 }),
    stripe: lit({ color: linear(0.1, 0.22, 0.32), roughness: 0.45 }),
    dark: lit({ color: linear(0.025, 0.027, 0.03), roughness: 0.55 }),
    red: lit({ color: linear(0.55, 0.03, 0.025), roughness: 0.3 }),
    poster: print(posterSheet(), 0.3),
    route: print(routeTexture()),
    sticker: lit({ map: stickerTexture(), roughness: 0.4, alphaTest: 0.5 }),
    band: print(doorBandTexture()),
    reserved: print(priorityTexture()),
    chrome: baked(new THREE.MeshStandardMaterial({ color: linear(0.78, 0.78, 0.77), metalness: 1, roughness: 0.13 })),
    glass: baked(new THREE.MeshStandardMaterial({
      color: 0x8c979c, metalness: 0.9, roughness: 0.03, transparent: true, opacity: 0.3, depthWrite: false,
    })),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    strap: baked(new THREE.MeshStandardMaterial({ color: linear(0.2, 0.2, 0.2), roughness: 0.6 })),
    handle: baked(new THREE.MeshStandardMaterial({ color: linear(0.82, 0.82, 0.8), roughness: 0.32 })),
  }
}

const LAMP = new THREE.Color(1.0, 0.975, 0.92).multiplyScalar(3.2)
/** As bright as when the light was baked, so reflections match; drawn that way they would only clip. */
const LAMP_TRUE = new THREE.Color(1.0, 0.97, 0.9).multiplyScalar(9)

export async function loadCar(renderer: THREE.WebGLRenderer): Promise<Car> {
  const base = `${import.meta.env.BASE_URL}car/`
  const [model, light] = await Promise.all([
    new GLTFLoader().loadAsync(`${base}car.glb`),
    new THREE.TextureLoader().loadAsync(`${base}light.webp`),
  ])
  light.flipY = false
  light.colorSpace = THREE.SRGBColorSpace
  light.channel = 1
  light.anisotropy = 4
  const kit = materials(light)
  for (const m of Object.values(kit)) {
    const map = (m as THREE.MeshStandardMaterial).map
    if (map) map.flipY = false
  }
  const group = new THREE.Group()
  const strapParts: THREE.Mesh[] = []
  const meshes: THREE.Mesh[] = []
  model.scene.updateMatrixWorld(true)
  model.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh)
  })
  for (const mesh of meshes) {
    const name = (mesh.material as THREE.Material).name as keyof typeof kit
    mesh.material = kit[name]
    mesh.receiveShadow = name !== 'lamp'
    mesh.castShadow = false
    if (name === 'strap' || name === 'handle') strapParts.push(mesh)
    else group.add(mesh)
    if (name === 'glass') mesh.renderOrder = 2
  }
  kit.lamp.color.copy(LAMP_TRUE)

  const swing = addStraps(group, strapParts)
  const led = new LedSign()
  addLeds(group, led)

  const tunnel = new THREE.ShaderMaterial({
    ...tunnelShader,
    side: THREE.DoubleSide,
    uniforms: { uOffset: { value: 0 }, uBlur: { value: 1 } },
  })
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(26, 3.4), tunnel)
    wall.rotation.y = -side * Math.PI / 2
    if (side < 0) wall.scale.x = -1
    wall.position.set(side * 2.5, 1.2, 0)
    group.add(wall)
  }

  const probe = photograph(renderer, group)
  kit.lamp.color.copy(LAMP)
  for (const m of Object.values(kit)) {
    if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) (m as THREE.MeshStandardMaterial).envMap = probe
  }

  return {
    group,
    led,
    probe,
    update(dt, speed, sway) {
      tunnel.uniforms.uOffset.value = (tunnel.uniforms.uOffset.value + dt * speed * 17) % 7000
      tunnel.uniforms.uBlur.value = speed
      swing(dt, sway)
      led.update(dt)
    },
    setLights(level, rage) {
      mood.uLamp.value.setRGB(level + rage * 0.35, level * (1 - rage * 0.45), level * (1 - rage * 0.55))
      kit.lamp.color.copy(LAMP).multiply(mood.uLamp.value)
    },
  }
}

/** Takes the car's own picture from its middle. Two passes, so steel shows what the first pass lit. */
function photograph(renderer: THREE.WebGLRenderer, group: THREE.Group): THREE.Texture {
  const scene = new THREE.Scene()
  scene.add(group)
  const target = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: true })
  const camera = new THREE.CubeCamera(0.05, 30, target)
  camera.position.copy(PROBE)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const tone = renderer.toneMapping
  renderer.toneMapping = THREE.NoToneMapping
  let shot: THREE.WebGLRenderTarget | null = null
  for (let pass = 0; pass < 2; pass++) {
    camera.update(renderer, scene)
    const next = pmrem.fromCubemap(target.texture)
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
      if (m?.isMeshStandardMaterial) m.envMap = next.texture
    })
    shot?.dispose()
    shot = next
  }
  renderer.toneMapping = tone
  target.dispose()
  pmrem.dispose()
  return shot!.texture
}

function addLeds(group: THREE.Group, led: LedSign) {
  const material = new THREE.MeshBasicMaterial({ map: led.texture })
  material.color.setScalar(1.5)
  const lean = Math.atan2(0.065, 0.263)
  const y = 2.122
  for (const side of [-1, 1]) {
    for (const dz of CAR.doors) {
      const holder = new THREE.Group()
      holder.position.set(side * (W - 0.15 - Math.tan(lean) * (y - 1.922) - 0.006), y, dz)
      holder.rotation.y = -side * Math.PI / 2
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.03, 0.096), material)
      sign.rotation.x = lean
      holder.add(sign)
      group.add(holder)
    }
  }
}

function addStraps(group: THREE.Group, parts: THREE.Mesh[]) {
  const spots: [number, number][] = []
  for (const side of [-1, 1])
    for (let z = -7.35; z <= 7.4; z += 0.3) {
      const nearDrop = Math.abs(((z + 7.7 + 0.75) % 1.5) - 0.75) < 0.1
      if (!nearDrop) spots.push([side * 0.72, z])
    }
  const swinging = parts.map((p) => {
    const mesh = new THREE.InstancedMesh(p.geometry, p.material, spots.length)
    mesh.frustumCulled = false
    group.add(mesh)
    return mesh
  })
  const o = new THREE.Object3D()
  let time = 0
  const pose = (dt: number, sway: number) => {
    time += dt
    spots.forEach(([x, z], i) => {
      o.position.set(x, 1.94, z)
      const phase = i * 0.7
      o.rotation.set(
        Math.sin(time * 1.9 + phase) * 0.05 * (0.4 + Math.abs(sway)),
        0,
        Math.sin(time * 1.3 + phase * 0.3) * 0.1 * (0.5 + Math.abs(sway) * 2),
      )
      o.updateMatrix()
      for (const m of swinging) m.setMatrixAt(i, o.matrix)
    })
    for (const m of swinging) m.instanceMatrix.needsUpdate = true
  }
  pose(0, 0)
  return pose
}
