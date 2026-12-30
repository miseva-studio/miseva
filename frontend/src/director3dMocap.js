import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/* CC0 通用动作库（Quaternius Universal Animation Library）真动捕重定向至 MakeHuman 真人骨架
   已在离线 Node 端按 T-pose 世界旋转增量法烘焙 + 骨盆位移缩放，30fps 采样，共 18 个高难与影视实用动作 */

export const D3_MOCAP_CLIPS = [
  { key: 'mocap_roll', src: 'Roll', label: '前翻滚', sub: '真动捕 · 前滚翻起身', en: 'performing a full forward somersault roll', loop: false, dur: 1.46 },
  { key: 'mocap_sword', src: 'Sword_Attack', label: '挥剑斩击', sub: '真动捕 · 剑术挥砍连招', en: 'swinging a sword in a fast martial arts slash', loop: false, dur: 1.5 },
  { key: 'mocap_sword_idle', src: 'Sword_Idle', label: '持剑戒备', sub: '真动捕 · 持剑对峙架势', en: 'holding a sword in a ready combat stance', loop: true, dur: 1.67 },
  { key: 'mocap_jab', src: 'Punch_Jab', label: '刺拳直击', sub: '真动捕 · 前手快速刺拳', en: 'throwing a fast lead jab punch', loop: false, dur: 0.83 },
  { key: 'mocap_cross', src: 'Punch_Cross', label: '后手重拳', sub: '真动捕 · 拧腰后手直拳', en: 'throwing a powerful rear cross punch', loop: false, dur: 1.0 },
  { key: 'mocap_pistol', src: 'Pistol_Shoot', label: '持枪射击', sub: '真动捕 · 手枪开火后坐', en: 'aiming and firing a handgun with recoil', loop: false, dur: 0.62 },
  { key: 'mocap_aim', src: 'Pistol_Idle_Loop', label: '持枪瞄准', sub: '真动捕 · 双手持枪瞄准', en: 'aiming a handgun steadily with both hands', loop: true, dur: 1.67 },
  { key: 'mocap_spell', src: 'Spell_Simple_Shoot', label: '法术轰击', sub: '真动捕 · 推掌释放能量', en: 'casting and blasting a powerful spell forward with hands', loop: false, dur: 0.5 },
  { key: 'mocap_spell_idle', src: 'Spell_Simple_Idle_Loop', label: '法术蓄力', sub: '真动捕 · 聚气凝神蓄力', en: 'channeling and charging magical energy with both hands', loop: true, dur: 2.08 },
  { key: 'mocap_death', src: 'Death01', label: '受击倒地', sub: '真动捕 · 中弹倒地全程', en: 'collapsing to the ground after a heavy hit', loop: false, dur: 2.37, holdEnd: true },
  { key: 'mocap_hit', src: 'Hit_Chest', label: '胸腹受击', sub: '真动捕 · 被打后仰吃痛', en: 'recoiling backward from an impact to the chest', loop: false, dur: 0.33 },
  { key: 'mocap_jump', src: 'Jump_Start', label: '起跳腾空', sub: '真动捕 · 蹬地起跳跃起', en: 'jumping high into the air', loop: false, dur: 1.33 },
  { key: 'mocap_land', src: 'Jump_Land', label: '落地缓冲', sub: '真动捕 · 武侠屈膝落地', en: 'landing from a jump and crouching to absorb impact', loop: false, dur: 1.25, holdEnd: true },
  { key: 'mocap_sprint', src: 'Sprint_Loop', label: '全速冲刺', sub: '真动捕 · 疾速冲刺奔跑', en: 'sprinting at full speed', loop: true, dur: 0.67 },
  { key: 'mocap_sneak', src: 'Crouch_Fwd_Loop', label: '潜行疾行', sub: '真动捕 · 猫腰潜行前进', en: 'sneaking forward in a low crouched stance', loop: true, dur: 2.0 },
  { key: 'mocap_talk', src: 'Idle_Talking_Loop', label: '说话比划', sub: '真动捕 · 自然对白手势', en: 'talking expressively with natural hand gestures', loop: true, dur: 2.92 },
  { key: 'mocap_dance', src: 'Dance_Loop', label: '动捕舞蹈', sub: '真动捕 · 流畅全身律动', en: 'dancing energetically', loop: true, dur: 1.0 },
  { key: 'mocap_push', src: 'Push_Loop', label: '推掌发力', sub: '真动捕 · 持续双掌推击', en: 'pushing forward forcefully with both palms', loop: true, dur: 2.67 },
]

export const D3_MOCAP_MAP = {}
D3_MOCAP_CLIPS.forEach(c => { D3_MOCAP_MAP[c.key] = { zh: c.label, en: c.en, loop: c.loop, dur: c.dur, sub: c.sub, holdEnd: !!c.holdEnd } })
const MOCAP_KEY_SET = new Set(D3_MOCAP_CLIPS.map(c => c.key))
const MOCAP_BY_KEY = Object.fromEntries(D3_MOCAP_CLIPS.map(c => [c.key, c]))

export const isMocapAnim = (key) => MOCAP_KEY_SET.has(key)

let _packPromise = null
let _loadedMocapClips = null
export function ensureMocapPack() {
  if (_packPromise) return _packPromise
  _packPromise = new Promise((resolve) => {
    const loader = new GLTFLoader()
    loader.load('/models/mocap_pack.glb', (gltf) => {
      const byName = {}
      ;(gltf.animations || []).forEach(c => { byName[c.name] = c })
      _loadedMocapClips = byName
      resolve(byName)
    }, undefined, (err) => {
      console.warn('[mocap] failed to load pack', err)
      resolve({})
    })
  })
  return _packPromise
}

/* 将 clip 的轨道预解析为直接可寻址的骨骼插值列表（脱离 AnimationMixer 状态机，保证逐帧精确与幂等） */
const _clipTrackCache = new WeakMap()
function getPreparedTracks(clip) {
  if (_clipTrackCache.has(clip)) return _clipTrackCache.get(clip)
  const list = []
  ;(clip.tracks || []).forEach(tr => {
    const dot = tr.name.lastIndexOf('.')
    if (dot < 0) return
    const nodeName = tr.name.slice(0, dot)
    const prop = tr.name.slice(dot + 1)
    if (prop !== 'quaternion' && prop !== 'position') return
    list.push({ nodeName, prop, times: tr.times, values: tr.values, stride: prop === 'quaternion' ? 4 : 3, quat: prop === 'quaternion' })
  })
  _clipTrackCache.set(clip, list)
  return list
}
const _qA = new THREE.Quaternion(), _qB = new THREE.Quaternion(), _qOut = new THREE.Quaternion()
function evalPreparedTracks(nodeByName, prepared, localT, dur) {
  const t = Math.max(0, Math.min(dur - 0.0005, localT))
  for (let i = 0; i < prepared.length; i++) {
    const pt = prepared[i]
    const node = nodeByName[pt.nodeName]
    if (!node) continue
    const times = pt.times, vals = pt.values, st = pt.stride, n = times.length
    if (!n) continue
    let k = 0
    if (t >= times[n - 1]) { k = n - 1 } else {
      let lo = 0, hi = n - 1
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid }
      k = lo
    }
    const next = Math.min(n - 1, k + 1)
    const span = Math.max(1e-6, times[next] - times[k])
    const alpha = next === k ? 0 : Math.max(0, Math.min(1, (t - times[k]) / span))
    if (pt.quat) {
      const o0 = k * 4, o1 = next * 4
      _qA.set(vals[o0], vals[o0 + 1], vals[o0 + 2], vals[o0 + 3])
      _qB.set(vals[o1], vals[o1 + 1], vals[o1 + 2], vals[o1 + 3])
      if (alpha <= 0.0001) _qOut.copy(_qA)
      else if (alpha >= 0.9999) _qOut.copy(_qB)
      else _qOut.copy(_qA).slerp(_qB, alpha)
      node.quaternion.copy(_qOut)
    } else {
      const o0 = k * 3, o1 = next * 3
      node.position.set(
        vals[o0] + (vals[o1] - vals[o0]) * alpha,
        vals[o0 + 1] + (vals[o1 + 1] - vals[o0 + 1]) * alpha,
        vals[o0 + 2] + (vals[o1 + 2] - vals[o0 + 2]) * alpha
      )
    }
  }
}

/* 驱动真人骨架播放指定动捕动作：直接对重定向后的四元数/位置轨道做确定性采样写入 */
export function applyMocapPose(rig, animKey, localT, onAfterPose) {
  const meta = MOCAP_BY_KEY[animKey]
  if (!rig || !meta || !rig.innerRoot) return
  if (rig.restList) {
    for (let i = 0; i < rig.restList.length; i++) {
      const [b, q, p] = rig.restList[i]
      b.quaternion.copy(q)
      b.position.copy(p)
    }
  }
  rig.innerRoot.position.y = rig.baseInnerY
  rig.innerRoot.rotation.set(0, 0, 0)

  const clips = rig._mocapClipsCache || _loadedMocapClips
  if (!clips) return
  const clip = clips[animKey]
  if (!clip) return
  if (!rig._mocapNodeMap || rig._mocapNodeMapRoot !== rig.innerRoot) {
    const map = {}
    rig.innerRoot.traverse(n => { if (n.name && !map[n.name]) map[n.name] = n })
    // 若根节点本身含骨架名或 root 未在子级，补充根自身
    if (rig.innerRoot.name && !map[rig.innerRoot.name]) map[rig.innerRoot.name] = rig.innerRoot
    rig._mocapNodeMap = map
    rig._mocapNodeMapRoot = rig.innerRoot
  }
  const prepared = getPreparedTracks(clip)
  const dur = clip.duration || meta.dur || 1
  evalPreparedTracks(rig._mocapNodeMap, prepared, Number(localT) || 0, dur)
  if (onAfterPose) { try { onAfterPose(rig) } catch (e) {} }
}

/* 统一计算某时刻动捕播放相位：
   - 时间轴播放（传了 fromKeyStart 的已播放秒数）时：循环动作按模循环，非循环动作播完定格
   - 自由预览（普通导演视角）时：非循环动作播完停 0.8 秒再重播，方便反复观察 */
export function resolveMocapLocalT(animKey, phaseSec, isTimelineDriven, segDur) {
  const meta = MOCAP_BY_KEY[animKey]
  if (!meta) return 0
  const dur = meta.dur || 1
  const s = Math.max(0, Number(phaseSec) || 0)
  if (isTimelineDriven) {
    if (meta.loop) return s % dur
    if (meta.holdEnd) return Math.min(s, dur - 0.001)
    // 一次性动作在该关键帧区间内拉伸播放：刚好在区间内完整做完，避免定格僵住
    const interval = Number(segDur) || 0
    if (interval > 0.05 && interval < 15) {
      const rate = Math.max(0.22, Math.min(1.4, dur / interval))
      return Math.min(dur - 0.001, s * rate)
    }
    return Math.min(s, dur - 0.001)
  }
  if (meta.loop) return s % dur
  return s % (dur + 0.8)
}
