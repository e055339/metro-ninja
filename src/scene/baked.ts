import * as THREE from 'three'

/** Brightest value a baked light picture can hold, times pi because three expects irradiance. */
export const LIGHT_RANGE = 2.6 * Math.PI

/** Shared by every baked surface: dims the lamps and turns the air red. */
export const lamps = { value: new THREE.Color(1, 1, 1) }

/** The box a surface's reflections are bent to fit, and where in it their picture was taken. */
export interface Room {
  min: THREE.Vector3
  max: THREE.Vector3
  probe: THREE.Vector3
}

const vec = (v: THREE.Vector3) => `vec3(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`

/**
 * Lights a surface from the baked picture only. The live lamps then just supply the shadows people throw,
 * and reflections are bent to fit the room so its ceiling lights run along the floor.
 */
export function baked(m: THREE.MeshStandardMaterial, room: Room, shadowDepth = 0.55) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLamp = lamps
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoomPos;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 roomPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          roomPos = instanceMatrix * roomPos;
        #endif
        vRoomPos = (modelMatrix * roomPos).xyz;`)
    const reflections = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
      /reflectVec = transformDirectionByInverseViewMatrix\( reflectVec, viewMatrix \);/,
      `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
       vec3 far = max((${vec(room.max)} - vRoomPos) / reflectVec, (${vec(room.min)} - vRoomPos) / reflectVec);
       reflectVec = normalize(vRoomPos + reflectVec * max(0.0, min(min(far.x, far.y), far.z)) - ${vec(room.probe)});`,
    )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoomPos;\nuniform vec3 uLamp;')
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
  // The patch above reads the same for every surface; only this tells their programs apart.
  m.customProgramCacheKey = () => `${vec(room.probe)} ${shadowDepth}`
  return m
}

export async function loadLight(url: string): Promise<THREE.Texture> {
  const light = await new THREE.TextureLoader().loadAsync(url)
  light.flipY = false
  light.colorSpace = THREE.SRGBColorSpace
  light.channel = 1
  light.anisotropy = 4
  return light
}

/** Pictures drawn on canvas are upside down for a model's own texture coordinates. */
export function unflip(kit: Record<string, THREE.Material>) {
  for (const m of Object.values(kit)) {
    const { map } = m as THREE.MeshStandardMaterial
    if (map) map.flipY = false
  }
}

/** Takes a room's own picture and hangs it on everything in it. Two passes, so steel shows what the first pass lit. */
export function photograph(renderer: THREE.WebGLRenderer, group: THREE.Group, probe: THREE.Vector3): THREE.Texture {
  const scene = new THREE.Scene()
  scene.add(group)
  const target = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: true })
  const camera = new THREE.CubeCamera(0.05, 30, target)
  camera.position.copy(probe)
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
