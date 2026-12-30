import * as THREE from 'three'

/* 3D 特效预演引擎（用于导演台预演仙侠/武戏/奇幻特效的位置、范围、运动轨迹与时间节奏）
   - 彩色预览：半透明发光材质方便查看效果
   - 白模预览：自动切换为纯浅灰白模几何与清晰结构线，导出白模视频/参考图不含彩色，供视频模型理解体积运动 */

export const D3_FX_TYPES = [
  { key: 'swordQi', label: '月牙剑气斩', sub: '巨大弧刃气浪向前疾飞', icon: '☾', color: '#7cc8ff', dur: 1.8 },
  { key: 'swordRain', label: '万剑齐发阵', sub: '36 把飞剑悬浮齐射而下', icon: '⚔', color: '#9bb8ff', dur: 3.2 },
  { key: 'shockwave', label: '冲击波气浪', sub: '多层地面气环向外爆扩', icon: '◎', color: '#ffd27a', dur: 1.6 },
  { key: 'explosion', label: '爆炸碎石团', sub: '火球膨胀与碎石飞溅', icon: '✸', color: '#ff8a4c', dur: 2.4 },
  { key: 'tornado', label: '龙卷风暴柱', sub: '螺旋风环与碎石卷升', icon: '🌀', color: '#9ef0d0', dur: 5.0 },
  { key: 'lightning', label: '九天落雷', sub: '高空主雷劈击与分叉电光', icon: '⚡', color: '#b79cff', dur: 1.5 },
  { key: 'shield', label: '护体罡气罩', sub: '球形护罩包裹角色周身', icon: '◯', color: '#6ce5ff', dur: 4.0 },
  { key: 'beam', label: '真气光柱轰击', sub: '前方高能光柱持续冲击', icon: '━', color: '#ffcf70', dur: 2.4 },
]
const FX_BY_KEY = Object.fromEntries(D3_FX_TYPES.map(x => [x.key, x]))

function seededRand(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

function makeSwordMesh(colorMat) {
  const g = new THREE.Group()
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.78, 0.018), colorMat)
  blade.position.y = 0.36
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 4), colorMat)
  tip.position.y = 0.83; tip.rotation.y = Math.PI / 4; tip.scale.set(1.45, 1, 0.4)
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.035, 0.05), colorMat)
  guard.position.y = -0.04
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8), colorMat)
  grip.position.y = -0.15
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), colorMat)
  pommel.position.y = -0.26
  g.add(blade, tip, guard, grip, pommel)
  g.userData.isSwordUnit = true
  return g
}

function makeLightningGroup(seed, height, spread, colorMat) {
  const g = new THREE.Group()
  const rnd = seededRand(seed)
  const mkBolt = (x0, z0, x1, z1, topY, botY, radius) => {
    const pts = []
    const segs = 9
    for (let i = 0; i <= segs; i++) {
      const u = i / segs
      const jitter = (i === 0 || i === segs) ? 0 : (rnd() - 0.5) * spread
      const jitterZ = (i === 0 || i === segs) ? 0 : (rnd() - 0.5) * spread
      pts.push(new THREE.Vector3(x0 + (x1 - x0) * u + jitter, topY + (botY - topY) * u, z0 + (z1 - z0) * u + jitterZ))
    }
    const curve = new THREE.CatmullRomCurve3(pts)
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, radius, 6, false), colorMat)
    g.add(tube)
  }
  mkBolt((rnd() - 0.5) * 3, (rnd() - 0.5) * 3, 0, 0, height, 0.05, 0.085)
  for (let b = 0; b < 4; b++) {
    const sx = (rnd() - 0.5) * 2.4, sz = (rnd() - 0.5) * 2.4
    mkBolt(sx * 0.6, sz * 0.6, sx * 2.4, sz * 2.4, height * 0.62, height * (0.15 + rnd() * 0.2), 0.035)
  }
  return g
}

/* 构建某类特效的一组基础 mesh（带 userData.fxPart 标签供逐帧求值） */
function buildFxItem(ev) {
  const spec = FX_BY_KEY[ev.type] || D3_FX_TYPES[0]
  const root = new THREE.Group()
  const colMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.color), emissive: new THREE.Color(spec.color), emissiveIntensity: 0.85, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.88 })
  const colSoft = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.color), emissive: new THREE.Color(spec.color), emissiveIntensity: 0.6, roughness: 0.5, transparent: true, opacity: 0.52 })
  const colSolid = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.color), emissive: new THREE.Color(spec.color), emissiveIntensity: 0.45, roughness: 0.4, metalness: 0.25 })
  const clayMat = new THREE.MeshStandardMaterial({ color: 0xc4c4c4, roughness: 0.88, metalness: 0.02 })
  const clayLineMat = new THREE.LineBasicMaterial({ color: 0x666666, transparent: true, opacity: 0.7 })
  const track = (m, kind) => { m.userData._colMat = m.material; m.userData._kind = kind || 'solid'; return m }

  if (ev.type === 'swordQi') {
    // 经典竖立弯月斩击波：环面在局部 XY 平面（横向展开），上半圆拱形凸面朝上、刃口前推
    const outer = track(new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.055, 10, 56, Math.PI), colMat), 'glow')
    outer.scale.set(0.82, 0.40, 0.65)
    const inner = track(new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.035, 8, 48, Math.PI), colSolid), 'solid')
    inner.scale.set(0.8, 0.38, 0.6)
    inner.position.y = 0.08
    outer.rotation.z = -0.22; inner.rotation.z = -0.22
    const carrier = new THREE.Group()
    carrier.add(outer, inner)
    const wrap = new THREE.Group(); wrap.add(carrier)
    wrap.userData.fxRole = 'wave'
    root.add(wrap)
  } else if (ev.type === 'swordRain') {
    const swords = new THREE.Group()
    for (let i = 0; i < 36; i++) {
      const sw = makeSwordMesh(i % 2 ? colSolid : colMat)
      sw.traverse(c => { if (c.isMesh) track(c, i % 2 ? 'solid' : 'glow') })
      sw.userData.idx = i
      swords.add(sw)
    }
    swords.userData.fxRole = 'swords'
    root.add(swords)
  } else if (ev.type === 'shockwave') {
    for (let i = 0; i < 5; i++) {
      const ring = track(new THREE.Mesh(new THREE.RingGeometry(0.86, 1.0, 64), i % 2 ? colSolid : colSoft), 'glow')
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.05 + i * 0.02
      ring.userData.fxRole = 'ring'
      ring.userData.idx = i
      root.add(ring)
    }
  } else if (ev.type === 'explosion') {
    const core = track(new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), colMat), 'glow')
    core.userData.fxRole = 'core'; root.add(core)
    const rocks = new THREE.Group()
    const rnd = seededRand(77)
    for (let i = 0; i < 26; i++) {
      const r = track(new THREE.Mesh(new THREE.DodecahedronGeometry(0.16 + rnd() * 0.22, 0), colSolid), 'solid')
      r.userData.dir = new THREE.Vector3(rnd() - 0.5, rnd() * 0.85 + 0.05, rnd() - 0.5).normalize()
      r.userData.sp = 3.2 + rnd() * 6
      r.userData.idx = i
      rocks.add(r)
    }
    rocks.userData.fxRole = 'rocks'
    root.add(rocks)
  } else if (ev.type === 'tornado') {
    const rings = new THREE.Group()
    for (let i = 0; i < 22; i++) {
      const rad = 0.4 + (i / 22) * 1.55
      const ring = track(new THREE.Mesh(new THREE.TorusGeometry(rad, 0.048, 8, 36), colSoft), 'glow')
      ring.rotation.x = Math.PI / 2
      ring.position.y = 0.2 + i * 0.34
      ring.userData.idx = i
      ring.userData.baseR = rad
      rings.add(ring)
    }
    rings.userData.fxRole = 'rings'
    root.add(rings)
    const debris = new THREE.Group()
    const rnd = seededRand(123)
    for (let i = 0; i < 28; i++) {
      const d = track(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.2), colSolid), 'solid')
      d.userData.h = rnd() * 5.6; d.userData.ang = rnd() * Math.PI * 2; d.userData.rad = 0.8 + rnd() * 2.2
      debris.add(d)
    }
    debris.userData.fxRole = 'debris'
    root.add(debris)
  } else if (ev.type === 'lightning') {
    const holder = new THREE.Group()
    holder.userData.fxRole = 'bolts'
    root.add(holder)
    const ring = track(new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.07, 8, 40), colSolid), 'solid')
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.06
    ring.userData.fxRole = 'groundRing'
    root.add(ring)
  } else if (ev.type === 'shield') {
    const shell = track(new THREE.Mesh(new THREE.SphereGeometry(1.55, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.58), colMat), 'shieldShell')
    shell.position.y = -0.1
    shell.userData.fxRole = 'shell'
    root.add(shell)
    const wireGeo = new THREE.WireframeGeometry(new THREE.SphereGeometry(1.56, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58))
    const wire = new THREE.LineSegments(wireGeo, clayLineMat)
    wire.position.y = -0.1
    wire.userData.fxRole = 'wire'
    root.add(wire)
  } else if (ev.type === 'beam') {
    const holder = new THREE.Group() // 容器不旋转不缩放，只负责放置；圆柱在内部旋转水平朝 +Z
    const core = track(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 16, 20), colMat), 'glow')
    core.rotation.x = Math.PI / 2; core.position.z = 8
    const halo = track(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.38, 16, 20), colSoft), 'glow')
    halo.rotation.x = Math.PI / 2; halo.position.z = 8
    halo.userData.isHalo = true
    holder.add(core, halo)
    holder.userData.fxRole = 'beamBody'
    root.add(holder)
    const rings = new THREE.Group()
    for (let i = 0; i < 15; i++) {
      const r = track(new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.032, 8, 32), colSolid), 'solid')
      r.rotation.y = 0
      r.userData.idx = i
      rings.add(r)
    }
    rings.userData.fxRole = 'beamRings'
    root.add(rings)
  }

  root.userData.evType = ev.type
  root.userData.clayMats = { clayMat, clayLineMat }
  root.traverse(o => {
    if (o.isMesh && !o.userData._colMat) o.userData._colMat = o.material
    if (o.isMesh) o.castShadow = false
  })
  return root
}

function applyFxMaterialMode(root, clayOn) {
  if (root.userData._appliedClay === clayOn) return
  root.userData._appliedClay = clayOn
  const { clayMat } = root.userData.clayMats
  root.traverse(o => {
    if (o.isMesh) {
      if (clayOn) o.material = clayMat
      else if (o.userData._colMat) o.material = o.userData._colMat
    }
    if (o.isLineSegments) o.visible = true
  })
}

/* 每帧根据时间 tSec（秒）确定性更新所有特效状态 */
export function updateD3Fx(fxRoot, fxEvents, tSec, opts = {}) {
  if (!fxRoot) return
  const list = Array.isArray(fxEvents) ? fxEvents : []
  const cache = fxRoot.userData._fxCache || (fxRoot.userData._fxCache = new Map())
  const alive = new Set()
  const getCharPos = opts.getCharPos || (() => null)
  const getCharRot = opts.getCharRot || (() => 0)
  const clayOn = !!opts.clayOn
  const V = new THREE.Vector3()

  list.forEach(ev => {
    if (!ev || !ev.type) return
    const spec = FX_BY_KEY[ev.type] || D3_FX_TYPES[0]
    const dur = Math.max(0.2, Number(ev.duration) || spec.dur)
    const localT = (Number(tSec) || 0) - (Number(ev.start) || 0)
    if (localT < 0 || localT > dur) return
    alive.add(ev.id)
    let item = cache.get(ev.id)
    if (!item || item.userData.evType !== ev.type) {
      if (item && item.parent) item.parent.remove(item)
      item = buildFxItem(ev)
      cache.set(ev.id, item)
      fxRoot.add(item)
    }
    item.visible = true
    applyFxMaterialMode(item, clayOn)

    // 基准位置与朝向
    let bx = Number(ev.pos?.[0]) || 0, by = Number(ev.pos?.[1]) || 0, bz = Number(ev.pos?.[2]) || 0
    let yaw = ((Number(ev.rotY) || 0) * Math.PI) / 180
    if (ev.bindCharId) {
      const cp = getCharPos(ev.bindCharId)
      if (cp) {
        bx += cp[0]; by += cp[1]; bz += cp[2]
        if (ev.followRot !== false) yaw += (getCharRot(ev.bindCharId) || 0) * Math.PI / 180
      }
    }
    const sMul = Math.max(0.2, Number(ev.scale) || 1)
    item.position.set(bx, by, bz)
    item.rotation.set(0, yaw, 0)
    item.scale.setScalar(sMul)

    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))

    item.traverse(o => {
      if (o.userData.fxRole === 'wave') {
        // 前 0.25s 凝气成形，随后向前高速飞出
        const grow = Math.min(1, localT / 0.25)
        const flyT = Math.max(0, localT - 0.18)
        const dist = flyT * flyT * 1.8 + flyT * 4.2
        o.position.set(0, 1.28, 0.65 + dist)
        o.rotation.y = -yaw // 抵消父节点水平旋转，使弯月刀光宽面正对前方观众镜头
        o.scale.setScalar(Math.max(0.01, grow) * (localT > dur - 0.35 ? Math.max(0.05, (dur - localT) / 0.35) : 1))
      } else if (o.userData.fxRole === 'swords') {
        const chargeT = dur * 0.34
        o.children.forEach(sw => {
          const i = sw.userData.idx
          const col = i % 12, row = Math.floor(i / 12)
          // 局部坐标：在角色前方上空排成 12 列 × 3 排悬剑阵列，剑尖朝前下方
          const bx = (col - 5.5) * 0.44
          const by = 2.35 + row * 0.4 + Math.sin(localT * 4 + i * 0.7) * 0.05
          const bz = 1.3 + row * 0.32
          sw.rotation.set(Math.PI * 0.84, 0, 0)
          if (localT < chargeT) {
            sw.visible = true
            sw.position.set(bx, by, bz)
          } else {
            const launchDelay = col * 0.035 + row * 0.09
            const st = localT - chargeT - launchDelay
            if (st < 0) {
              sw.visible = true
              sw.position.set(bx, by, bz)
            } else {
              const fly = st * st * 20 + st * 10
              sw.position.set(bx, by - fly * 0.52, bz + fly)
              sw.visible = (by - fly * 0.52) > -0.2
            }
          }
        })
      } else if (o.userData.fxRole === 'ring') {
        const t = localT - o.userData.idx * 0.11
        if (t < 0) { o.visible = false; return }
        o.visible = t < dur - 0.15
        const r = 0.35 + t * 6.8
        o.scale.set(r, r, 1)
      } else if (o.userData.fxRole === 'core') {
        const r = localT < 0.35 ? 0.4 + (localT / 0.35) * 1.9 : 2.3 + (localT - 0.35) * 0.9
        const fade = localT > dur * 0.45 ? Math.max(0.01, 1 - (localT - dur * 0.45) / (dur * 0.55)) : 1
        o.scale.setScalar(r * fade)
        o.rotation.set(localT * 2.1, localT * 1.7, localT * 1.2)
      } else if (o.userData.fxRole === 'rocks') {
        o.children.forEach(rk => {
          const t = localT
          const sp = rk.userData.sp, d = rk.userData.dir
          rk.position.set(d.x * sp * t, Math.max(0.08, 0.5 + d.y * sp * t - 4.9 * t * t), d.z * sp * t)
          rk.rotation.set(t * 5 + rk.userData.idx, t * 3.4, t * 2.2)
          rk.visible = t < 1.6
        })
      } else if (o.userData.fxRole === 'rings') {
        o.children.forEach(r => {
          const i = r.userData.idx
          const s = localT * (4.5 - i * 0.08) + i * 1.7
          r.scale.setScalar(1.38)
          r.rotation.z = s * 0.15
          r.position.x = Math.sin(s + i) * 0.1
          r.position.z = Math.cos(s + i) * 0.1
        })
        o.rotation.y = localT * 2.4
      } else if (o.userData.fxRole === 'debris') {
        o.children.forEach(d => {
          const ang = d.userData.ang + localT * 3.6
          const rad = d.userData.rad + Math.sin(localT * 2 + d.userData.h) * 0.25
          const y = ((d.userData.h + localT * 2.2) % 5.8) + 0.2
          d.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad)
          d.rotation.set(ang * 2, ang, localT * 4)
        })
      } else if (o.userData.fxRole === 'bolts') {
        // 闪电每 1/20 秒切换一次确定性折线路径，制造高频跳动电弧
        const tick = Math.floor(localT * 20)
        const flickerOn = (tick % 3) !== 1
        o.visible = flickerOn && (localT < dur - 0.2 || tick % 2 === 0)
        const sig = tick + '_' + (clayOn ? 'c' : 'k')
        if (o.userData._boltSig !== sig) {
          o.userData._boltSig = sig
          o.clear()
          const next = makeLightningGroup(tick * 97 + 13, 18, 1.7, o.userData._colBoltMat || (o.userData._colBoltMat = new THREE.MeshStandardMaterial({ color: 0xb79cff, emissive: 0xb79cff, emissiveIntensity: 1.4 })))
          next.traverse(m => { if (m.isMesh) m.userData._colMat = m.material })
          while (next.children.length) o.add(next.children[0])
        }
        o.traverse(m => { if (m.isMesh) m.material = clayOn ? fxRoot.userData._fxCache.get(ev.id).userData.clayMats.clayMat : (m.userData._colMat || m.material) })
      } else if (o.userData.fxRole === 'groundRing') {
        const r = 0.6 + Math.min(3.2, localT * 5)
        o.scale.set(r, r, 1)
      } else if (o.userData.fxRole === 'shell') {
        if (!clayOn && o.material) { o.material.opacity = 0.16 + Math.sin(localT * 5) * 0.05; o.material.depthWrite = false }
        const pulse = 1 + Math.sin(localT * 4) * 0.025
        o.scale.setScalar(pulse)
      } else if (o.userData.fxRole === 'beamBody') {
        const grow = Math.min(1, localT / 0.18)
        const shrink = localT > dur - 0.3 ? Math.max(0.02, (dur - localT) / 0.3) : 1
        const sy = grow * shrink
        o.position.y = 1.25
        o.children.forEach(m => {
          // 圆柱局部 Y 轴为长度方向：先沿局部 Y 缩放长度，再随 rotation.x 水平射向 +Z，position.z 同步保证起点在手掌处
          const rad = 1 + Math.sin(localT * 26 + (m.userData.isHalo ? 1 : 0)) * 0.1
          m.scale.set(rad, sy, rad)
          m.position.z = 8 * sy
        })
      } else if (o.userData.fxRole === 'beamRings') {
        o.children.forEach(r => {
          const z = ((r.userData.idx * 1.6 + localT * 22) % 16) + 0.5
          r.position.set(0, 1.25, z)
        })
      }
    })

    // 让光束、月牙等朝向正确使用 yaw 偏移的修正（wave 的子 carrier 沿局部 +Z 飞出，前面用了世界 forward 向量）
    item.traverse(o => {

    })
  })

  // 清理已结束或删除的特效缓存
  Array.from(cache.keys()).forEach(id => {
    if (!alive.has(id)) {
      const it = cache.get(id)
      if (it && it.parent) it.parent.remove(it)
      cache.delete(id)
    }
  })
}
