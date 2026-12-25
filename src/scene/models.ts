import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const loader = new GLTFLoader()

/** Lets light bleed a little past the edge of shadow, red, the way skin does. */
function fleshy(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        float wrap = dot(normal, directionalLights[0].direction);
        float bleed = smoothstep(-0.45, 0.1, wrap) * (1.0 - smoothstep(0.1, 0.55, wrap));
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.26, 0.07, 0.03) * bleed * directionalLights[0].color * 0.32;
      #endif`,
    )
  }
}

function dress(mesh: THREE.Mesh) {
  const m = mesh.material as THREE.MeshStandardMaterial
  mesh.castShadow = true
  mesh.receiveShadow = true
  if (m.map) m.map.anisotropy = 4
  m.metalness = 0
  const kind = m.name.replace(/^Human\./, '')
  if (kind === 'body') {
    m.transparent = false
    m.depthWrite = true
    m.side = THREE.FrontSide
    m.roughness = 0.56
    m.bumpMap = m.map
    m.bumpScale = 1.2
    fleshy(m)
  } else if (/eyebrow|eyelash/.test(kind)) {
    m.transparent = true
    m.depthWrite = false
    m.roughness = 0.9
    mesh.castShadow = false
  } else if (/^(short|bob|long|pony|braid|afro)/.test(kind)) {
    m.transparent = false
    m.alphaTest = 0.42
    m.alphaToCoverage = true
    m.depthWrite = true
    m.side = THREE.DoubleSide
    m.roughness = 0.62
  } else if (/poly/.test(kind)) {
    m.transparent = false
    m.alphaTest = 0.5
    m.depthWrite = true
    m.roughness = 0.12
    mesh.castShadow = false
  } else if (/teeth/.test(kind)) {
    m.transparent = false
    m.depthWrite = true
    m.roughness = 0.35
    mesh.castShadow = false
  } else {
    m.transparent = false
    m.alphaTest = m.name.startsWith('Human.') ? 0.5 : 0
    m.depthWrite = true
  }
}

export async function loadPerson(name: string): Promise<THREE.Group> {
  const { scene } = await loader.loadAsync(`${import.meta.env.BASE_URL}people/${name}.glb`)
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) dress(o as THREE.Mesh)
  })
  return scene
}
