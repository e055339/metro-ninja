import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { FONT, canvasTexture } from './textures'

const matte = (color: number, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness })

function shadowed(o: THREE.Object3D) {
  o.traverse((m) => {
    m.castShadow = m.receiveShadow = true
  })
  return o
}

/** A clip nobody else asked to watch. */
function screen() {
  const t = canvasTexture(128, 256, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 256)
    sky.addColorStop(0, '#ff5f8f')
    sky.addColorStop(0.55, '#ffb35c')
    sky.addColorStop(1, '#3b2a6b')
    g.fillStyle = sky
    g.fillRect(0, 0, 128, 256)
    g.fillStyle = '#2a1b3d'
    g.beginPath()
    g.arc(64, 120, 26, 0, Math.PI * 2)
    g.fill()
    g.fillRect(34, 146, 60, 70)
    g.fillStyle = '#fff'
    g.font = `900 26px ${FONT}`
    g.textAlign = 'center'
    g.fillText('哈哈哈哈', 64, 44)
    g.font = `700 13px ${FONT}`
    g.fillText('不看會後悔', 64, 238)
    for (let i = 0; i < 4; i++) {
      g.beginPath()
      g.arc(114, 110 + i * 28, 7, 0, Math.PI * 2)
      g.fill()
    }
  })
  return new THREE.MeshBasicMaterial({ map: t, toneMapped: false })
}

let phoneParts: { body: THREE.Mesh; face: THREE.Mesh } | null = null

/** Long side along y, screen toward +z. */
export function phone() {
  phoneParts ??= {
    body: new THREE.Mesh(new RoundedBoxGeometry(0.074, 0.154, 0.009, 3, 0.004), matte(0x15171a, 0.25)),
    face: new THREE.Mesh(new THREE.PlaneGeometry(0.067, 0.146), screen()),
  }
  const out = new THREE.Group()
  const face = phoneParts.face.clone()
  face.position.z = 0.0048
  out.add(phoneParts.body.clone(), face)
  return shadowed(out)
}

/** A greasy paper bag of fried chicken, open at the top. */
export function snackBag() {
  const paper = canvasTexture(256, 256, (g) => {
    g.fillStyle = '#efe6d2'
    g.fillRect(0, 0, 256, 256)
    g.fillStyle = '#c8322b'
    for (let x = 0; x < 256; x += 32) g.fillRect(x, 0, 12, 256)
    g.fillStyle = '#efe6d2'
    g.fillRect(56, 60, 144, 118)
    g.fillStyle = '#c8322b'
    g.font = `900 46px ${FONT}`
    g.textAlign = 'center'
    g.fillText('鹽酥', 128, 112)
    g.fillText('雞', 128, 162)
    for (const [x, y, r] of [[40, 210, 26], [210, 226, 20], [150, 240, 16]]) {
      const oil = g.createRadialGradient(x, y, 0, x, y, r)
      oil.addColorStop(0, 'rgba(150,110,50,0.45)')
      oil.addColorStop(1, 'rgba(150,110,50,0)')
      g.fillStyle = oil
      g.fillRect(x - r, y - r, r * 2, r * 2)
    }
  })
  const side = new THREE.CylinderGeometry(0.058, 0.042, 0.13, 20, 5, true)
  const p = side.attributes.position
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i))
    const up = p.getY(i) / 0.13 + 0.5
    const crease = 1 + Math.sin(a * 5 + up * 3) * 0.05 + Math.sin(a * 11) * 0.035 * up
    p.setXYZ(i, p.getX(i) * crease * 1.15, p.getY(i) + (up > 0.95 ? Math.sin(a * 7) * 0.007 : 0), p.getZ(i) * crease * 0.82)
  }
  side.computeVertexNormals()
  const bag = new THREE.Mesh(side, new THREE.MeshStandardMaterial({ map: paper, roughness: 0.8, side: THREE.DoubleSide }))
  const out = new THREE.Group()
  out.add(bag)
  for (let i = 0; i < 7; i++) {
    const n = nugget(0.017 + (i % 3) * 0.003)
    const a = i * 2.4
    n.position.set(Math.cos(a) * 0.03, 0.046 + (i % 2) * 0.012, Math.sin(a) * 0.022)
    n.rotation.set(i, i * 2, 0)
    out.add(n)
  }
  return shadowed(out)
}

const crust = matte(0xa8622a, 0.75)

function nugget(size: number) {
  const g = new THREE.IcosahedronGeometry(size, 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.16 * Math.sin(p.getX(i) * 260) * Math.sin(p.getY(i) * 310 + 1) + 0.1 * Math.sin(p.getZ(i) * 420)
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k)
  }
  g.computeVertexNormals()
  return new THREE.Mesh(g, crust)
}

/** A bamboo pick along +y with one piece on its tip; children[1] is the piece. */
export function skewer() {
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.15, 6), matte(0xd9b77a))
  stick.position.y = 0.05
  const bite = nugget(0.019)
  bite.position.y = 0.118
  const out = new THREE.Group()
  out.add(stick, bite)
  return shadowed(out)
}
