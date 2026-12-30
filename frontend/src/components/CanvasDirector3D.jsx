import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { D3_EXTRA_ACTIONS, D3_STATIC_POSES, D3_ALL_ANIM_CHOICES, D3_EXTRA_ANIM_EN_MAP, applyExtraPose } from '../director3dExtraPoses.js'
import '../director3dEasy.css'
import { D3_MOVE_INFO, D3_MOVE_KEYS, D3_CHAR_ANIM_MAP, d3GetTl, d3EvalCharPose, d3ComputeMovePose, d3DescribeSegmentActions } from '../director3dTimeline.js'
import { D3_MOCAP_CLIPS, D3_MOCAP_MAP, isMocapAnim, ensureMocapPack, applyMocapPose, resolveMocapLocalT } from '../director3dMocap.js'
import { D3_FX_TYPES, updateD3Fx } from '../director3dEffects.js'

export const D3_ENV_PRESETS = {
  studio: { label: '影棚', bg: '#171717', ground: '#242424', key: '#ffffff', keyI: 3.4, keyAz: -34, keyEl: 51, fill: '#ffffff', fillI: 2.1, rim: '#ffffff', rimI: 1.1 },
  day: { label: '日景', bg: '#9cc5ef', ground: '#6c8a5a', key: '#fff3dd', keyI: 4.2, keyAz: 40, keyEl: 62, fill: '#dbe9ff', fillI: 1.6, rim: '#ffffff', rimI: 0.8 },
  night: { label: '夜景', bg: '#060913', ground: '#0e1322', key: '#9db8ff', keyI: 2.6, keyAz: -48, keyEl: 38, fill: '#3d4a7a', fillI: 1.2, rim: '#ff9d5c', rimI: 2.0 },
  black: { label: '纯黑', bg: '#000000', ground: '#0b0b0b', key: '#ffffff', keyI: 3.0, keyAz: -30, keyEl: 50, fill: '#ffffff', fillI: 1.2, rim: '#ffffff', rimI: 0.8 },
}

export const D3_STORY_TEMPLATES = [
  { key: 'martial', name: '武戏对打', sub: '拳脚交锋 · 推镜环绕', cat: 'fight', icon: '⚔', isNew: false },
  { key: 'ringBoxing', name: '拳台格斗 KO', sub: '刺拳重拳组合 · 击倒制胜', cat: 'fight', icon: '🥊', isNew: true },
  { key: 'westernDuel', name: '荒野拔枪决斗', sub: '屏息对峙 · 瞬间拔枪', cat: 'fight', icon: '🤠', isNew: true },
  { key: 'hordeFight', name: '孤身破重围', sub: '一人战多人 · 连环震退', cat: 'fight', icon: '🔥', isNew: true },
  { key: 'bambooFight', name: '松林剑影', sub: '轻功跃起 · 穿林交锋', cat: 'fight', icon: '🌲', isNew: false },
  { key: 'rooftop', name: '天台决战', sub: '夜景冷暖光 · 宿命对决', cat: 'fight', icon: '🌃', isNew: false },
  { key: 'streetChase', name: '街头追逐', sub: '夜街狂奔 · 跟拍俯拍', cat: 'chase', icon: '🏃', isNew: false },
  { key: 'gunBattle', name: '枪战突围掩护', sub: '掩体射击 · 翻滚换位', cat: 'chase', icon: '🔫', isNew: true },
  { key: 'cliffJump', name: '峡谷飞跃逃生', sub: '全力冲刺 · 高空腾跃', cat: 'chase', icon: '🏔', isNew: true },
  { key: 'stealthNight', name: '暗夜潜行刺杀', sub: '猫腰潜行 · 突袭得手', cat: 'chase', icon: '🗡', isNew: true },
  { key: 'skyFlight', name: '飞天入地 · 御空', sub: '悬浮升空 · 拉升环绕', cat: 'xianxia', icon: '🕊', isNew: false },
  { key: 'swordFlight', name: '御剑飞行破空', sub: '云端御剑 · 剑气穿峰', cat: 'xianxia', icon: '☄', isNew: true },
  { key: 'leapFall', name: '高台信仰之跃', sub: '天台冲刺 · 跃下缓落', cat: 'urban', icon: '🪂', isNew: true },
  { key: 'innStory', name: '客栈江湖', sub: '中式茶桌 · 暖光夜话', cat: 'story', icon: '🏮', isNew: false },
  { key: 'reunionRun', name: '久别重逢奔向你', sub: '奔赴相拥 · 手势诉情', cat: 'story', icon: '💞', isNew: true },
  { key: 'danceStage', name: '霓虹舞台独舞', sub: '动捕热舞 · 节奏光环', cat: 'story', icon: '💃', isNew: true },
  { key: 'solo', name: '单人质感人像', sub: '经典机位 · 特写/中景', cat: 'story', icon: '◎', isNew: false },
  { key: 'duo', name: '双人对话', sub: '经典机位 · 过肩反打', cat: 'story', icon: '◎', isNew: false },
  { key: 'confront', name: '夜戏冲突对峙', sub: '经典机位 · 冷暖低机位', cat: 'story', icon: '◎', isNew: false },
  { key: 'chase', name: '林间追逐动作', sub: '经典机位 · 奔跑跟拍', cat: 'story', icon: '◎', isNew: false },
  { key: 'fxSwordQi', name: '剑气纵横大片', sub: '真动捕+剑气 · 万剑齐发', cat: 'fx', icon: '☾', isNew: false },
  { key: 'fxBlastRun', name: '爆裂突围大片', sub: '翻滚+爆破 · 冲击雷电', cat: 'fx', icon: '✸', isNew: false },
  { key: 'fxStormGod', name: '风暴法相大片', sub: '浮空施法 · 光柱雷暴', cat: 'fx', icon: '⚡', isNew: false },
]
export const D3_TPL_CATS = [
  { key: 'all', label: '全部场景' },
  { key: 'fight', label: '🔥 打斗对决' },
  { key: 'chase', label: '🏃 追逐潜行' },
  { key: 'xianxia', label: '🕊 仙侠奇幻' },
  { key: 'urban', label: '🏙 现代特技' },
  { key: 'story', label: '🏮 剧情情感' },
  { key: 'fx', label: '✦ 特效大片' },
]

export function defaultD3Scene() {
  const p = D3_ENV_PRESETS.studio
  return {
    env: 'studio', bg: p.bg, ground: p.ground, showGround: true, groundOpacity: 50, exposure: 1.05, showGrid: true,
    key: { color: p.key, intensity: p.keyI, az: p.keyAz, el: p.keyEl, castShadow: true },
    fill: { color: p.fill, intensity: p.fillI },
    rim: { color: p.rim, intensity: p.rimI },
    cameras: [{ id: 'c1', name: '机位 1', pos: [5.2, 2.6, 6.2], target: [0, 1.1, 0], fov: 35 }],
    objects: [],
    stylePrompt: '',
    activeCam: 'c1',
  }
}

const PROP_MODELS = [
  ['teaTable', '中式茶桌'], ['armchairCn', '太师椅'], ['cabinetCn', '中式立柜'], ['lantern', '古风灯笼'], ['bench', '长条凳'], ['pot', '青花瓷罐'],
  ['table', '实木桌'], ['chair', '木椅'], ['sofa', '布艺沙发'], ['bed', '雕花床'], ['bookshelf', '木书架'], ['door', '古堡大门'],
  ['tree', '松树'], ['rock', '天然岩石'], ['deadTree', '倒木树干'], ['statue', '石刻雕像'], ['pillar', '石材圆柱'],
  ['car', '轿跑汽车'], ['lamp', '街道路灯'], ['building', '城市楼宇'], ['fence', '青石砖围墙'], ['chainFence', '铁网围栏'], ['gate', '铁艺大门'],
  ['box', '实木箱'], ['barrel', '橡木酒桶'], ['barrier', '混凝土路障'], ['sphere', '球体占位'],
]
const PROP_GROUPS = [
  ['古风中式', ['teaTable', 'armchairCn', 'cabinetCn', 'lantern', 'bench', 'pot']],
  ['家具室内', ['table', 'chair', 'sofa', 'bed', 'bookshelf', 'door']],
  ['自然园林', ['tree', 'rock', 'deadTree', 'statue', 'pillar']],
  ['城市街景', ['car', 'lamp', 'building', 'fence', 'chainFence', 'gate']],
  ['箱桶杂物', ['box', 'barrel', 'barrier', 'sphere']],
]
const PROP_GLB_MAP = {}
PROP_MODELS.forEach(([k]) => { if (k !== 'sphere') PROP_GLB_MAP[k] = { url: '/models/props/' + k + '.glb', thumb: '/models/props/thumb_' + k + '.jpg' } })
Object.assign(D3_CHAR_ANIM_MAP, D3_EXTRA_ANIM_EN_MAP, D3_MOCAP_MAP)
const CHAR_ANIMS = [...D3_ALL_ANIM_CHOICES, ...D3_MOCAP_CLIPS.map(x => [x.key, x.label])]
const D3_ACTION_CARD_LIST = [
  ...CHAR_ANIMS.filter(([k]) => !D3_STATIC_POSES.some(x => x.key === k)).map(([key, label]) => ({ key, label, kind: 'action', thumb: '/models/anim_thumbs/' + key + '.jpg', sub: (D3_EXTRA_ACTIONS.find(x => x.key === key) || D3_MOCAP_CLIPS.find(x => x.key === key) || {}).sub || '经典角色动作' })),
].sort((a, b) => (isMocapAnim(b.key) ? 1 : 0) - (isMocapAnim(a.key) ? 1 : 0))
const D3_POSE_CARD_LIST = D3_STATIC_POSES.map(x => ({ ...x, kind: 'pose', thumb: '/models/anim_thumbs/' + x.key + '.jpg' }))

/* ---------------- CC0 真人带骨骼角色库（MakeHuman 163 骨骼、真实五官皮肤与服装，面朝 +Z、米单位） ---------------- */
const HUMAN_MODEL_PRESETS = [
  { key: 'm_suit', label: '西装男主', sub: '沉稳正装 · 男主', gender: 'm', url: '/models/real/m_suit.glb', thumb: '/models/real/thumb_m_suit.png', color: '#6c8cff' },
  { key: 'f_wine', label: '红衣女主', sub: '长发红衫 · 女主', gender: 'f', url: '/models/real/f_wine.glb', thumb: '/models/real/thumb_f_wine.png', color: '#ff6b7a' },
  { key: 'm_jacket', label: '夹克男主', sub: '休闲外套 · 硬朗', gender: 'm', url: '/models/real/m_jacket.glb', thumb: '/models/real/thumb_m_jacket.png', color: '#4fd1a5' },
  { key: 'f_commute', label: '通勤女主', sub: '知性短发 · 半裙', gender: 'f', url: '/models/real/f_commute.glb', thumb: '/models/real/thumb_f_commute.png', color: '#f5b84c' },
  { key: 'm_shirt', label: '衬衫男主', sub: '条纹衬衫 · 青年', gender: 'm', url: '/models/real/m_shirt.glb', thumb: '/models/real/thumb_m_shirt.png', color: '#b57cff' },
  { key: 'f_white_pony', label: '马尾女主', sub: '清爽马尾 · 白T', gender: 'f', url: '/models/real/f_white_pony.glb', thumb: '/models/real/thumb_f_white_pony.png', color: '#d9dde8' },
]
const HUMAN_FEMALE_PRESETS = HUMAN_MODEL_PRESETS.filter(p => p.gender === 'f')
const humanPresetByKey = (k) => HUMAN_MODEL_PRESETS.find(p => p.key === k) || null
const humanPresetByUrl = (u) => HUMAN_MODEL_PRESETS.find(p => p.url === u) || null
function hashSeed(str) {
  let h = 0
  const s = String(str || '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return (h % 628) / 100
}

function createHumanRig(root, oid) {
  const byName = {}
  root.traverse(o => { if (o.isBone) { byName[o.name] = o; byName[o.name.replace(/\./g, '')] = o } })
  // 兼容按 'wrist.L' 带点后缀查询（Three GLTFLoader 清洗了原名中的点）
  ;['L', 'R'].forEach(sd => {
    const alias = (short, full) => { if (!byName[full] && byName[short]) byName[full] = byName[short] }
    alias('upperarm01' + sd, 'upperarm01.' + sd)
    alias('upperarm02' + sd, 'upperarm02.' + sd)
    alias('lowerarm01' + sd, 'lowerarm01.' + sd)
    alias('lowerarm02' + sd, 'lowerarm02.' + sd)
    alias('wrist' + sd, 'wrist.' + sd)
    alias('shoulder01' + sd, 'shoulder01.' + sd)
    alias('upperleg01' + sd, 'upperleg01.' + sd)
    alias('upperleg02' + sd, 'upperleg02.' + sd)
    alias('lowerleg01' + sd, 'lowerleg01.' + sd)
    alias('lowerleg02' + sd, 'lowerleg02.' + sd)
    for (let f = 1; f <= 5; f++) for (let g = 1; g <= 3; g++) alias('finger' + f + '-' + g + sd, 'finger' + f + '-' + g + '.' + sd)
  })
  const restList = []
  Object.keys(byName).forEach(n => {
    const b = byName[n]
    restList.push([b, b.quaternion.clone(), b.position.clone()])
  })
  return { byName, restList, rootBone: byName.root || null, innerRoot: root || null, baseInnerY: Number((root && root.position) ? root.position.y : 0) || 0, seed: hashSeed(oid) }
}

function rotHumanWorld(b, wx, wy, wz, deg) {
  if (!b || !deg) return
  b.parent.updateWorldMatrix(true, false)
  const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
  const ax = new THREE.Vector3(wx, wy, wz).normalize().applyQuaternion(pq).normalize()
  b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(ax, deg * Math.PI / 180))
}

/* 真人骨骼 6 种动作实时程序驱动：每帧先恢复 rest 姿态再叠加世界轴增量旋转，永不漂移 */
const _curlQ = typeof THREE !== 'undefined' ? new THREE.Quaternion() : null
const _xAxisV = typeof THREE !== 'undefined' ? new THREE.Vector3(1, 0, 0) : null
const _zAxisV = typeof THREE !== 'undefined' ? new THREE.Vector3(0, 0, 1) : null
function charLocalPos(o, inner) {
  return inner.worldToLocal(o.getWorldPosition(new THREE.Vector3()))
}
/* 在角色自身局部空间（inner 坐标系）对骨骼做世界轴式左乘旋转：人物转身多少度动作方向都不会跑偏 */
function rotHumanChar(b, wx, wy, wz, deg, inner) {
  if (!b || !deg || !inner) return
  inner.updateWorldMatrix(true, false)
  b.parent.updateWorldMatrix(true, false)
  const iq = inner.getWorldQuaternion(new THREE.Quaternion())
  const qChar = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(wx, wy, wz).normalize(), deg * Math.PI / 180)
  const qWorld = iq.clone().multiply(qChar).multiply(iq.clone().invert())
  const pq = b.parent.getWorldQuaternion(new THREE.Quaternion())
  b.quaternion.premultiply(pq.clone().invert().multiply(qWorld).multiply(pq))
}
/* 让 refStart->refEnd 骨骼连线方向精确对齐角色局部目标向量 */
function aimHumanSeg(bJoint, refStart, refEnd, tx, ty, tz, inner) {
  if (!bJoint || !refStart || !refEnd || !inner) return
  bJoint.updateWorldMatrix(true, true)
  const cur = charLocalPos(refEnd, inner).sub(charLocalPos(refStart, inner)).normalize()
  const tgt = new THREE.Vector3(tx, ty, tz).normalize()
  if (cur.lengthSq() < 1e-6 || tgt.lengthSq() < 1e-6) return
  const qChar = new THREE.Quaternion().setFromUnitVectors(cur, tgt)
  const iq = inner.getWorldQuaternion(new THREE.Quaternion())
  const qWorld = iq.clone().multiply(qChar).multiply(iq.clone().invert())
  bJoint.parent.updateWorldMatrix(true, false)
  const pq = bJoint.parent.getWorldQuaternion(new THREE.Quaternion())
  bJoint.quaternion.premultiply(pq.clone().invert().multiply(qWorld).multiply(pq))
}
/* 手指内卷：局部 -X 负角为向手心内卷（已用指尖到掌心距离缩短验证），配局部 Z 微内收并拢，不张开不勾爪 */
function curlHumanFingersNatural(bn, grip, adductOn) {
  // grip 0=自然放松微曲, 1=紧握拳
  const curlDegs = (f) => {
    if (f === 1) return [12 + grip * 38, 15 + grip * 32, 8 + grip * 22]
    return [14 + grip * 52, 19 + grip * 56, 10 + grip * 30]
  }
  for (let f = 1; f <= 5; f++) {
    for (const side of ['L', 'R']) {
      const degs = curlDegs(f)
      for (let seg = 1; seg <= 3; seg++) {
        const b = bn['finger' + f + '-' + seg + '.' + side] || bn['finger' + f + '-' + seg + side]
        if (!b) continue
        const deg = degs[seg - 1]
        if (deg) b.quaternion.multiply(_curlQ.setFromAxisAngle(_xAxisV, -deg * Math.PI / 180))
      }
      // 四指微并拢（小角度内收），拇指不参与内收保持自然张开
      if (adductOn && f !== 1 && f !== 3) {
        const b1 = bn['finger' + f + '-1.' + side]
        if (b1) {
          const sgn = side === 'L' ? 1 : -1
          const dirZ = (f === 2 ? sgn : -sgn) * (f === 5 ? 4.5 : 3.0)
          b1.quaternion.multiply(_curlQ.setFromAxisAngle(_zAxisV, dirZ * Math.PI / 180))
        }
      }
    }
  }
}
function aimNaturalArm(rig, side, palmTarget, upperTarget, lowerTarget, handTarget, rollDeg, grip) {
  const bn = rig.byName, inner = rig.innerRoot
  const sgn = side === 'L' ? 1 : -1
  const ub = bn['upperarm01.' + side], lb = bn['lowerarm01.' + side], wb = bn['wrist.' + side]
  if (!ub || !lb || !wb || !inner) return
  aimHumanSeg(ub, ub, lb, upperTarget[0], upperTarget[1], upperTarget[2], inner)
  aimHumanSeg(lb, lb, wb, lowerTarget[0], lowerTarget[1], lowerTarget[2], inner)
  if (handTarget) aimHumanSeg(wb, wb, bn['finger3-1.' + side] || wb, handTarget[0], handTarget[1], handTarget[2], inner)
  // 绕前臂骨轴转手腕调整掌心朝向（rollDeg 直接给固定已标定值或动态值）
  inner.updateWorldMatrix(true, true)
  const el = charLocalPos(lb, inner), wr = charLocalPos(wb, inner)
  const fa = wr.clone().sub(el).normalize()
  if (rollDeg) {
    const qChar = new THREE.Quaternion().setFromAxisAngle(fa, rollDeg * Math.PI / 180)
    const iq = inner.getWorldQuaternion(new THREE.Quaternion())
    const qWorld = iq.clone().multiply(qChar).multiply(iq.clone().invert())
    wb.parent.updateWorldMatrix(true, false)
    const pq = wb.parent.getWorldQuaternion(new THREE.Quaternion())
    wb.quaternion.premultiply(pq.clone().invert().multiply(qWorld).multiply(pq))
  }
}
function animateHumanRig(rig, anim, t) {
  if (!rig || !rig.restList || !rig.innerRoot) return
  for (let i = 0; i < rig.restList.length; i++) {
    const [b, q, p] = rig.restList[i]
    b.quaternion.copy(q)
    b.position.copy(p)
  }
  rig.innerRoot.position.y = rig.baseInnerY
  rig.innerRoot.rotation.set(0, 0, 0)
  const bn = rig.byName
  const inner = rig.innerRoot
  const rootB = rig.rootBone
  const tt = t + (rig.seed || 0)
  // 角色局部轴旋转助手（转身后动作依然朝人物自己的正前方）
  const R = (name, wx, wy, wz, deg) => { const b = bn[name]; if (b) rotHumanChar(b, wx, wy, wz, deg, inner) }
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
  // 标准自然垂臂（腕在髋侧约0.225m，掌心朝大腿内侧，手指自然微曲朝下）
  const NAT_UPPER_L = [0.09, -1, -0.02], NAT_LOWER_L = [0.05, -1, 0.08], NAT_HAND = [0.02, -1, 0.05]

  if (anim === 'idle') {
    aimNaturalArm(rig, 'L', null, NAT_UPPER_L, NAT_LOWER_L, NAT_HAND, 20, 0)
    aimNaturalArm(rig, 'R', null, [-NAT_UPPER_L[0], NAT_UPPER_L[1], NAT_UPPER_L[2]], [-NAT_LOWER_L[0], NAT_LOWER_L[1], NAT_LOWER_L[2]], [-NAT_HAND[0], NAT_HAND[1], NAT_HAND[2]], -20, 0)
    curlHumanFingersNatural(bn, 0.05, true)
    if (rootB) rootB.position.y += Math.sin(tt * 2.3) * 0.003
    R('spine02', 1, 0, 0, 1.0 + Math.sin(tt * 2.3) * 0.8)
    R('head', 0, 1, 0, Math.sin(tt * 0.65) * 5)
    R('neck01', 0, 1, 0, Math.sin(tt * 0.5 + 1) * 2)
    R('spine01', 0, 0, 1, Math.sin(tt * 1.15) * 1.0)
    R('upperarm01L', 1, 0, 0, Math.sin(tt * 1.5) * 1.5)
    R('upperarm01R', 1, 0, 0, -Math.sin(tt * 1.5) * 1.5)
  } else if (anim === 'walk') {
    aimNaturalArm(rig, 'L', null, NAT_UPPER_L, NAT_LOWER_L, NAT_HAND, 20, 0)
    aimNaturalArm(rig, 'R', null, [-NAT_UPPER_L[0], NAT_UPPER_L[1], NAT_UPPER_L[2]], [-NAT_LOWER_L[0], NAT_LOWER_L[1], NAT_LOWER_L[2]], [-NAT_HAND[0], NAT_HAND[1], NAT_HAND[2]], -20, 0)
    curlHumanFingersNatural(bn, 0.08, true)
    const w = t * 4.8 + (rig.seed || 0)
    const s = Math.sin(w), c = Math.cos(w)
    if (rootB) rootB.position.y += Math.abs(c) * 0.024 - 0.012
    R('upperleg01L', 1, 0, 0, -s * 30)
    R('upperleg01R', 1, 0, 0, s * 30)
    R('lowerleg01L', 1, 0, 0, Math.max(0, c) * 38 + 5)
    R('lowerleg01R', 1, 0, 0, Math.max(0, -c) * 38 + 5)
    R('upperarm01L', 1, 0, 0, -s * 23)
    R('upperarm01R', 1, 0, 0, s * 23)
    R('lowerarm01L', 1, 0, 0, -12 - Math.max(0, -s) * 14)
    R('lowerarm01R', 1, 0, 0, -12 - Math.max(0, s) * 14)
    R('spine02', 0, 1, 0, -s * 3)
    R('spine01', 1, 0, 0, 3)
  } else if (anim === 'run') {
    const runUpperL = [0.14, -1, 0.05], runLowerL = [0.02, -0.35, 0.92]
    aimNaturalArm(rig, 'L', null, runUpperL, runLowerL, [0, -0.15, 1], 15, 0.8)
    aimNaturalArm(rig, 'R', null, [-runUpperL[0], runUpperL[1], runUpperL[2]], [-runLowerL[0], runLowerL[1], runLowerL[2]], [0, -0.15, 1], -15, 0.8)
    curlHumanFingersNatural(bn, 0.78, true)
    const w = t * 8.8 + (rig.seed || 0)
    const s = Math.sin(w), c = Math.cos(w)
    if (rootB) rootB.position.y += Math.abs(c) * 0.06 - 0.045
    R('spine01', 1, 0, 0, 14)
    R('upperleg01L', 1, 0, 0, -s * 44 - 8)
    R('upperleg01R', 1, 0, 0, s * 44 - 8)
    R('lowerleg01L', 1, 0, 0, Math.max(0, c) * 80 + 14)
    R('lowerleg01R', 1, 0, 0, Math.max(0, -c) * 80 + 14)
    R('upperarm01L', 1, 0, 0, -s * 32)
    R('upperarm01R', 1, 0, 0, s * 32)
  } else if (anim === 'wave') {
    aimNaturalArm(rig, 'L', null, NAT_UPPER_L, NAT_LOWER_L, NAT_HAND, 20, 0)
    aimNaturalArm(rig, 'R', null, [-0.78, 0.6, 0.12], [-0.42, 0.88, 0.18], [-0.25, 0.95, 0.12], 10, 0)
    curlHumanFingersNatural(bn, 0.0, false)
    const wv = Math.sin(t * 7.5 + (rig.seed || 0))
    R('lowerarm01R', 0, 0, 1, wv * 18)
    R('wristR', 0, 0, 1, wv * 14)
    R('head', 0, 0, 1, 7)
  } else if (anim === 'arms') {
    aimNaturalArm(rig, 'L', null, [0.55, 0.8, 0.08], [0.32, 0.94, 0.05], [0.2, 0.98, 0.04], 20, 0)
    aimNaturalArm(rig, 'R', null, [-0.55, 0.8, 0.08], [-0.32, 0.94, 0.05], [-0.2, 0.98, 0.04], -20, 0)
    curlHumanFingersNatural(bn, 0.04, false)
    R('head', 1, 0, 0, -8)
  } else if (anim === 'sit') {
    if (rootB) { rootB.position.y -= 0.43; rootB.position.z -= 0.02 }
    R('upperleg01L', 1, 0, 0, -86)
    R('upperleg01R', 1, 0, 0, -86)
    R('lowerleg01L', 1, 0, 0, 86)
    R('lowerleg01R', 1, 0, 0, 86)
    aimNaturalArm(rig, 'L', null, [0.12, -0.92, 0.3], [0.02, -0.38, 0.92], [0, -0.25, 0.96], 35, 0.2)
    aimNaturalArm(rig, 'R', null, [-0.12, -0.92, 0.3], [-0.02, -0.38, 0.92], [0, -0.25, 0.96], -35, 0.2)
    curlHumanFingersNatural(bn, 0.18, true)
    R('spine01', 1, 0, 0, 4)
    R('head', 0, 1, 0, Math.sin(tt * 0.8) * 4)
  } else if (anim === 'punch') {
    const w = t * 6.8 + (rig.seed || 0)
    const pl = Math.max(0, Math.sin(w)), pr = Math.max(0, -Math.sin(w))
    // pl/pr 为 0 时收拳护颌（前臂斜向上护住下巴），为 1 时直线冲出（与肩同高冲正前方）
    const uL = lerp3([0.3, -0.86, 0.38], [0.08, 0.08, 0.99], pl)
    const lL = lerp3([-0.18, 0.58, 0.78], [-0.05, 0.04, 0.99], pl)
    const uR = lerp3([-0.3, -0.86, 0.38], [-0.08, 0.08, 0.99], pr)
    const lR = lerp3([0.18, 0.58, 0.78], [0.05, 0.04, 0.99], pr)
    aimNaturalArm(rig, 'L', null, uL, lL, lL, 35, 1)
    aimNaturalArm(rig, 'R', null, uR, lR, lR, -35, 1)
    curlHumanFingersNatural(bn, 0.98, true)
    R('spine01', 1, 0, 0, 6)
    R('spine02', 0, 1, 0, pl * 14 - pr * 14)
    R('upperleg01L', 1, 0, 0, -16); R('upperleg01R', 1, 0, 0, 10)
    R('lowerleg01L', 1, 0, 0, 18); R('lowerleg01R', 1, 0, 0, 14)
    R('head', 1, 0, 0, -4)
  } else if (anim === 'kick') {
    aimNaturalArm(rig, 'L', null, [0.72, -0.62, 0.18], [0.65, -0.25, 0.72], [0.4, -0.2, 0.88], 15, 0.6)
    aimNaturalArm(rig, 'R', null, [-0.28, -0.85, 0.38], [0.18, 0.55, 0.78], [0.1, 0.45, 0.88], -25, 0.6)
    curlHumanFingersNatural(bn, 0.62, true)
    const w = t * 5.2 + (rig.seed || 0)
    const k = Math.max(0, Math.sin(w))
    R('spine01', 1, 0, 0, -6 - k * 9)
    R('spine02', 0, 1, 0, -k * 12)
    R('upperleg01R', 1, 0, 0, -(12 + k * 100))
    R('lowerleg01R', 1, 0, 0, (1 - k) * 58)
    R('upperleg01L', 1, 0, 0, -6)
    R('head', 1, 0, 0, 8)
  } else if (anim === 'fly') {
    aimNaturalArm(rig, 'R', null, [-0.04, 0.18, 0.98], [-0.02, 0.12, 0.99], [0, 0.08, 1], -20, 0.15)
    aimNaturalArm(rig, 'L', null, [0.52, -0.75, -0.35], [0.58, -0.65, -0.45], [0.45, -0.6, -0.5], 20, 0.2)
    curlHumanFingersNatural(bn, 0.16, true)
    if (rig.innerRoot) rig.innerRoot.position.y = rig.baseInnerY + 0.78 + Math.sin(tt * 1.7) * 0.11
    R('root', 1, 0, 0, 20)
    R('spine01', 1, 0, 0, 6)
    R('head', 1, 0, 0, -24)
    R('upperleg01L', 1, 0, 0, 16)
    R('upperleg01R', 1, 0, 0, 24)
    R('lowerleg01L', 1, 0, 0, 24)
    R('lowerleg01R', 1, 0, 0, 32)
  } else if (anim === 'jump') {
    const ph = ((t * 1.25 + (rig.seed || 0)) % 1 + 1) % 1
    const air = Math.sin(ph * Math.PI)
    aimNaturalArm(rig, 'L', null, [0.32 + air * 0.3, -0.85 + air * 1.65, 0.12], [0.28 + air * 0.22, -0.6 + air * 1.5, 0.2], [0.2, 0.9, 0.2], 20, 0.3)
    aimNaturalArm(rig, 'R', null, [-(0.32 + air * 0.3), -0.85 + air * 1.65, 0.12], [-(0.28 + air * 0.22), -0.6 + air * 1.5, 0.2], [-0.2, 0.9, 0.2], -20, 0.3)
    curlHumanFingersNatural(bn, 0.22 + air * 0.2, false)
    if (rig.innerRoot) rig.innerRoot.position.y = rig.baseInnerY + air * 0.9
    R('upperleg01L', 1, 0, 0, -22 - air * 34)
    R('upperleg01R', 1, 0, 0, -22 - air * 34)
    R('lowerleg01L', 1, 0, 0, 18 + air * 64)
    R('lowerleg01R', 1, 0, 0, 18 + air * 64)
    R('spine01', 1, 0, 0, -air * 8)
  } else if (applyExtraPose(rig, anim, t, { aimNaturalArm, curlHumanFingersNatural, R, lerp3, rootB, inner })) { }
  else {
    aimNaturalArm(rig, 'L', null, NAT_UPPER_L, NAT_LOWER_L, NAT_HAND, 20, 0)
    aimNaturalArm(rig, 'R', null, [-NAT_UPPER_L[0], NAT_UPPER_L[1], NAT_UPPER_L[2]], [-NAT_LOWER_L[0], NAT_LOWER_L[1], NAT_LOWER_L[2]], [-NAT_HAND[0], NAT_HAND[1], NAT_HAND[2]], -20, 0)
    curlHumanFingersNatural(bn, 0.05, true)
  }

}
function makeCharacter(color) {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#8f9bb3'), roughness: .72, metalness: .05 })
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color('#d8b89a'), roughness: .82 })
  const add = (geo, m, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = true; g.add(me); return me }
  const torso = add(new THREE.CapsuleGeometry(0.22, 0.52, 6, 14), mat, 0, 1.06, 0)
  const head = add(new THREE.SphereGeometry(0.17, 20, 16), skin, 0, 1.63, 0)
  const legL = add(new THREE.CapsuleGeometry(0.09, 0.52, 4, 10), mat, -0.11, 0.37, 0)
  const legR = add(new THREE.CapsuleGeometry(0.09, 0.52, 4, 10), mat, 0.11, 0.37, 0)
  const armL = add(new THREE.CapsuleGeometry(0.07, 0.48, 4, 10), mat, -0.31, 1.05, 0); armL.rotation.z = 0.12
  const armR = add(new THREE.CapsuleGeometry(0.07, 0.48, 4, 10), mat, 0.31, 1.05, 0); armR.rotation.z = -0.12
  const parts = [torso, head, legL, legR, armL, armR].map(m => ({ m, y: m.position.y, rz: m.rotation.z }))
  g.userData.rig = { armL, armR, legL, legR, torso, head, parts }
  return g
}

function makeProp(model, color) {
  const g = new THREE.Group()
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#9aa4b2'), roughness: .8, metalness: .04 })
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const me = new THREE.Mesh(geo, mat || m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; g.add(me); return me }
  if (model === 'sphere') add(new THREE.SphereGeometry(0.55, 28, 20), m, 0, 0.55)
  else if (model === 'pillar') add(new THREE.CylinderGeometry(0.35, 0.4, 1.7, 24), m, 0, 0.85)
  else if (model === 'tree') {
    add(new THREE.CylinderGeometry(0.09, 0.13, 1.25, 10), new THREE.MeshStandardMaterial({ color: '#6b4a2f', roughness: .9 }), 0, 0.62)
    add(new THREE.ConeGeometry(0.72, 1.55, 16), new THREE.MeshStandardMaterial({ color: '#2f7d4d', roughness: .85 }), 0, 1.85)
    add(new THREE.ConeGeometry(0.5, 1.1, 16), new THREE.MeshStandardMaterial({ color: '#3a945c', roughness: .85 }), 0, 2.65)
  } else if (model === 'table') {
    add(new THREE.BoxGeometry(1.6, 0.08, 0.9), m, 0, 0.76)
    ;[[-0.7, -0.36], [0.7, -0.36], [-0.7, 0.36], [0.7, 0.36]].forEach(([x, z]) => add(new THREE.BoxGeometry(0.08, 0.74, 0.08), m, x, 0.37, z))
  } else if (model === 'chair') {
    add(new THREE.BoxGeometry(0.56, 0.06, 0.56), m, 0, 0.46)
    add(new THREE.BoxGeometry(0.56, 0.62, 0.06), m, 0, 0.8, -0.25)
    ;[[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]].forEach(([x, z]) => add(new THREE.BoxGeometry(0.05, 0.44, 0.05), m, x, 0.22, z))
  } else if (model === 'sofa') {
    const fab = new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#6f7a92'), roughness: .92 })
    add(new THREE.BoxGeometry(1.9, 0.42, 0.86), fab, 0, 0.25)
    add(new THREE.BoxGeometry(1.9, 0.56, 0.2), fab, 0, 0.72, -0.33)
    add(new THREE.BoxGeometry(0.2, 0.5, 0.86), fab, -0.85, 0.52, 0)
    add(new THREE.BoxGeometry(0.2, 0.5, 0.86), fab, 0.85, 0.52, 0)
  } else if (model === 'bed') {
    add(new THREE.BoxGeometry(1.66, 0.3, 2.1), m, 0, 0.2)
    add(new THREE.BoxGeometry(1.56, 0.22, 1.98), new THREE.MeshStandardMaterial({ color: '#e8e4dc', roughness: .95 }), 0, 0.48)
    add(new THREE.BoxGeometry(1.2, 0.16, 0.42), new THREE.MeshStandardMaterial({ color: '#f6f4ef', roughness: .95 }), 0, 0.66, -0.72)
    add(new THREE.BoxGeometry(1.66, 0.7, 0.08), m, 0, 0.35, -1.06)
  } else if (model === 'door') {
    add(new THREE.BoxGeometry(0.14, 2.3, 0.2), m, -0.62, 1.15, 0)
    add(new THREE.BoxGeometry(0.14, 2.3, 0.2), m, 0.62, 1.15, 0)
    add(new THREE.BoxGeometry(1.38, 0.14, 0.2), m, 0, 2.23, 0)
    add(new THREE.BoxGeometry(1.06, 2.12, 0.07), new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#8a6a4a'), roughness: .8 }), 0, 1.06, 0)
  } else if (model === 'rock') {
    const r = add(new THREE.DodecahedronGeometry(0.72, 0), new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#7a756c'), roughness: .95, flatShading: true }), 0, 0.46)
    r.rotation.set(0.3, 0.6, 0.15); r.scale.set(1.15, 0.82, 0.98)
  } else if (model === 'fence') {
    add(new THREE.BoxGeometry(2.4, 1.1, 0.16), m, 0, 0.55)
  } else if (model === 'car') {
    const body = new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#3b6ea8'), roughness: .42, metalness: .35 })
    const dark = new THREE.MeshStandardMaterial({ color: '#17181c', roughness: .9 })
    const glass = new THREE.MeshStandardMaterial({ color: '#a9c4dd', roughness: .18, metalness: .5 })
    add(new THREE.BoxGeometry(1.8, 0.52, 4), body, 0, 0.62)
    add(new THREE.BoxGeometry(1.58, 0.5, 2.1), glass, 0, 1.1, -0.1)
    add(new THREE.BoxGeometry(1.64, 0.12, 2.2), body, 0, 1.38, -0.1)
    ;[[-0.95, 1.3], [0.95, 1.3], [-0.95, -1.3], [0.95, -1.3]].forEach(([x, z]) => { const w = add(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 20), dark, x, 0.32, z); w.rotation.z = Math.PI / 2 })
  } else if (model === 'lamp') {
    const metal = new THREE.MeshStandardMaterial({ color: '#3a3f4b', roughness: .55, metalness: .6 })
    add(new THREE.CylinderGeometry(0.07, 0.1, 3.8, 12), metal, 0, 1.9)
    add(new THREE.BoxGeometry(0.9, 0.07, 0.07), metal, 0.4, 3.72)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), new THREE.MeshStandardMaterial({ color: '#fff3cc', emissive: '#ffd58a', emissiveIntensity: 2.4, roughness: .4 }))
    bulb.position.set(0.82, 3.62, 0); g.add(bulb)
  } else if (model === 'building') {
    const wall = new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#3a4152'), roughness: .85 })
    add(new THREE.BoxGeometry(2.8, 4.4, 2.4), wall, 0, 2.2)
    add(new THREE.BoxGeometry(3.0, 0.18, 2.6), wall, 0, 4.45)
    const win = new THREE.MeshStandardMaterial({ color: '#ffe6a3', emissive: '#ffcc66', emissiveIntensity: 1.3, roughness: .5 })
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) add(new THREE.BoxGeometry(0.62, 0.72, 0.06), win, -0.62 + c * 1.24, 0.95 + r * 1.2, 1.22)
  } else add(new THREE.BoxGeometry(1, 1, 1), m, 0, 0.5)
  return g
}

/* 即梦式 3D 导演台：Three.js 3D 空间里摆角色/道具/机位、调灯光环境与景别，输出镜头画面到画布 */
/* ---------------- 3D 导演台：新手友好几何预设与镜头提示词计算（纯前端本地计算） ---------------- */
const D3_RAD = Math.PI / 180
export function computeD3FrameRect(W, H, aspect) {
  const r = aspect === '9:16' ? 9 / 16 : aspect === '1:1' ? 1 : 16 / 9
  const availW = Math.max(80, W - 64)
  const availH = Math.max(80, H - 196)
  let fw = availW, fh = fw / r
  if (fh > availH) { fh = availH; fw = fh * r }
  const x = (W - fw) / 2
  const y = 74 + (availH - fh) / 2
  return { x, y, w: fw, h: fh }
}
const D3_FOV_MM = (fov) => Math.max(12, Math.min(200, Math.round(12 / Math.tan((Number(fov) || 35) * D3_RAD / 2))))

const D3_SHOT_SIZES = [
  ['cu', '特写', '脸和肩部', 0.68, 1.46],
  ['mcu', '近景', '胸部以上', 1.05, 1.36],
  ['ms', '中景', '腰部以上', 1.75, 1.08],
  ['fs', '全景', '完整全身', 2.45, 0.88],
  ['ws', '远景', '带环境', 5.2, 1.05],
  ['ews', '大远景', '大环境', 11, 1.35],
]
const D3_ANGLE_PRESETS = [
  ['front', '正面', '最常规自然'],
  ['quarter', '3/4侧前', '最显立体电影感'],
  ['side', '侧面90°', '适合行走对峙'],
  ['ots', '过肩拍', '对话戏神器'],
  ['over', '俯拍', '显渺小/交代空间'],
  ['low', '仰拍', '显气场压迫感'],
  ['back34', '背侧3/4', '背影走向氛围'],
]
const D3_LENS_PRESETS = [
  ['wide', '广角冲击', 58, '空间感强，带视觉冲击'],
  ['std', '标准自然', 38, '接近人眼，最自然百搭'],
  ['film', '电影人像', 27, '经典 50mm 胶片感，背景略虚化'],
  ['tele', '长焦压缩', 16, '经典 85mm 人像，背景压缩干净'],
]
const D3_LIGHT_STYLES = [
  ['natural', '明亮自然', '通透干净、阴影柔和', { keyColor: '#fff5e8', keyI: 3.6, keyAz: -35, keyEl: 52, fillI: 2.2, rimI: 1.0, rimColor: '#ffffff', exp: 1.08 }],
  ['cinemaWarm', '电影暖调', '暖橙主光、电影质感', { keyColor: '#ffd29a', keyI: 3.8, keyAz: -48, keyEl: 38, fillI: 1.1, rimI: 1.8, rimColor: '#ff9d5c', exp: 1.06 }],
  ['coldNight', '冷峻夜戏', '冷蓝夜色、神秘紧张', { keyColor: '#9db8ff', keyI: 2.8, keyAz: -48, keyEl: 42, fillI: 0.9, rimI: 2.6, rimColor: '#ff9d5c', exp: 0.96 }],
  ['backlit', '逆光轮廓', '强烈发丝光/剪影感', { keyColor: '#ffe0b5', keyI: 1.4, keyAz: -165, keyEl: 35, fillI: 0.7, rimI: 4.5, rimColor: '#ffe7b0', exp: 1.0 }],
  ['soft', '柔光唯美', '低反差奶油肌柔光', { keyColor: '#ffffff', keyI: 2.6, keyAz: -25, keyEl: 48, fillI: 2.8, rimI: 1.6, rimColor: '#f3e8ff', exp: 1.12 }],
  ['drama', '戏剧硬光', '强对比、悬疑压迫感', { keyColor: '#f3f5ff', keyI: 5.0, keyAz: -65, keyEl: 32, fillI: 0.35, rimI: 1.4, rimColor: '#7ea2ff', exp: 0.98 }],
]
const D3_CHAR_COLORS = [
  ['#6c8cff', '主角蓝'], ['#ff6b7a', '对手红'], ['#f5b84c', '暖金'], ['#4fd1a5', '青绿'], ['#b57cff', '紫'], ['#d9dde8', '素白'],
]

function d3PickSubject(sc, subjectId) {
  const objs = sc.objects || []
  return objs.find(o => o.id === subjectId) || objs.find(o => o.kind === 'character') || objs.find(o => o.kind !== 'prop') || objs[0] || null
}

/* 按景别+角度精确计算相机 pos/target（以主角位置与朝向为基准，无需手动调 XYZ） */
function d3ComputeCameraPose(sc, baseCam, { sizeKey, angleKey, subjectId }) {
  const subj = d3PickSubject(sc, subjectId)
  const p = (subj && subj.pos) || [0, 0, 0]
  const scale = Number(subj?.scale) || 1
  const rotDeg = Number(subj?.rotY) || 0
  const sz = D3_SHOT_SIZES.find(x => x[0] === sizeKey) || D3_SHOT_SIZES[2]
  const fov = Number(baseCam?.fov) || 35
  const frameH = sz[3] * scale
  const dist = Math.max(0.65, frameH / (2 * Math.tan(fov * D3_RAD / 2)))
  let aimY = sz[4] * scale
  const rr = (rotDeg + ({ front: 0, quarter: -32, side: -85, over: -25, low: -18, back34: 145 }[angleKey] ?? 0)) * D3_RAD
  if (angleKey === 'ots') {
    const others = (sc.objects || []).filter(o => o.id !== subj?.id && (o.kind === 'character' || o.kind === 'model'))
    if (others.length && subj) {
      others.sort((a, b) => Math.hypot(a.pos[0] - p[0], a.pos[2] - p[2]) - Math.hypot(b.pos[0] - p[0], b.pos[2] - p[2]))
      const o = others[0]
      const ox = Number(o.pos?.[0]) || 0, oz = Number(o.pos?.[2]) || 0
      const dx = p[0] - ox, dz = p[2] - oz
      const dOS = Math.max(0.5, Math.hypot(dx, dz))
      const ux = dx / dOS, uz = dz / dOS
      const rx = -uz, rz = ux
      return { pos: [+(ox - ux * 0.78 + rx * 0.46).toFixed(2), 1.48 * (scale > 1.1 ? scale : 1), +(oz - uz * 0.78 + rz * 0.46).toFixed(2)], target: [+p[0].toFixed(2), +aimY.toFixed(2), +p[2].toFixed(2)], fov }
    }
    // 只有一个角色时回退 3/4 侧前
    const hdist = Math.max(0.9, dist * Math.cos(32 * D3_RAD))
    const ang = (rotDeg - 32) * D3_RAD
    return { pos: [+(p[0] + Math.sin(ang) * dist).toFixed(2), +(aimY + 0.12).toFixed(2), +(p[2] + Math.cos(ang) * dist).toFixed(2)], target: [+p[0].toFixed(2), +aimY.toFixed(2), +p[2].toFixed(2)], fov }
  }
  let camY = aimY + 0.12
  let hdist = dist
  if (angleKey === 'over') { camY = Math.max(3.8, aimY + 3.2); hdist = Math.max(1.6, dist * 0.92); aimY = 1.0 * scale }
  else if (angleKey === 'low') { camY = 0.42; hdist = Math.max(0.8, dist * 0.82); aimY = Math.max(aimY, 1.45 * scale) }
  const ang = (angleKey === 'back34' ? (rotDeg + 145) : rr / D3_RAD) * D3_RAD
  return { pos: [+(p[0] + Math.sin(ang) * hdist).toFixed(2), +camY.toFixed(2), +(p[2] + Math.cos(ang) * hdist).toFixed(2)], target: [+p[0].toFixed(2), +aimY.toFixed(2), +p[2].toFixed(2)], fov }
}

/* 分析机位画面：景别、焦段、机位角度、角色屏幕位置/朝向/前后景、光效与构图自检，生成中英提示词 */
function d3AnalyzeShot(sc, cam, aspect, extraPrompt) {
  const fov = Number(cam?.fov) || 35
  const mm = D3_FOV_MM(fov)
  const aR = aspect === '9:16' ? 9 / 16 : aspect === '1:1' ? 1 : 16 / 9
  const camPos = cam?.pos || [4, 2, 5]
  const camTar = cam?.target || [0, 1.1, 0]
  const pc = new THREE.PerspectiveCamera(fov, aR, 0.05, 500)
  pc.position.fromArray(camPos); pc.lookAt(new THREE.Vector3().fromArray(camTar)); pc.updateMatrixWorld(true); pc.updateProjectionMatrix()

  const objs = sc.objects || []
  const charsAll = objs.filter(o => o.kind === 'character' || o.kind === 'model' || o.kind === 'billboard')
  const proj = (o, hFactor) => {
    const s = Number(o.scale) || 1
    const h = (o.kind === 'character' ? 1.7 : o.kind === 'model' ? 1.8 : o.kind === 'billboard' ? 1.8 : 1.1) * s * hFactor
    const x = Number(o.pos?.[0]) || 0, y = Number(o.pos?.[1]) || 0, z = Number(o.pos?.[2]) || 0
    const vc = new THREE.Vector3(x, y + h * 0.62, z).project(pc)
    const vt = new THREE.Vector3(x, y + h, z).project(pc)
    const vb = new THREE.Vector3(x, y, z).project(pc)
    const inFront = vc.z < 1 && vc.z > -1
    const visible = inFront && Math.abs(vc.x) <= 1.05
    return { o, nx: vc.x, ny: vc.y, nxTop: vt.y, nxBot: vb.y, screenH: Math.max(0, (vt.y - vb.y) / 2), dist: Math.hypot(camPos[0] - x, camPos[1] - (y + 1), camPos[2] - z), visible, rotY: Number(o.rotY) || 0, x, z, s }
  }
  const allInfo = objs.map(o => proj(o, 1))
  const visChars = allInfo.filter(i => (i.o.kind === 'character' || i.o.kind === 'model' || i.o.kind === 'billboard') && i.visible)
  const visProps = allInfo.filter(i => (i.o.kind === 'prop' || !['character', 'model', 'billboard'].includes(i.o.kind)) && i.visible && i.o.kind !== 'model')
  // 主角信息（判断景别）
  const subjObj = d3PickSubject(sc, null)
  const subjInfo = subjObj ? (allInfo.find(i => i.o.id === subjObj.id) || null) : null
  const mainH = (visChars.find(i => subjInfo && i.o.id === subjInfo.o.id) || visChars[0])?.screenH || (subjInfo?.visible ? subjInfo.screenH : 0)
  let shotZh = '全景画面', shotEn = 'medium wide cinematic shot'
  if (charsAll.length && subjInfo) {
    if (mainH > 1.05) { shotZh = '面部大特写'; shotEn = 'extreme close-up on the face, shallow depth of field' }
    else if (mainH > 0.74) { shotZh = '特写'; shotEn = 'close-up shot, head and shoulders framing' }
    else if (mainH > 0.48) { shotZh = '近景'; shotEn = 'medium close-up shot, chest-up framing' }
    else if (mainH > 0.29) { shotZh = '中景'; shotEn = 'medium shot, waist-up framing' }
    else if (mainH > 0.14) { shotZh = '全景'; shotEn = 'full shot, full body visible' }
    else { shotZh = mainH < 0.07 ? '大远景' : '远景'; shotEn = 'wide establishing shot, environment dominates' }
  }
  const lensEn = mm < 28 ? 'wide-angle lens with strong spatial depth' : mm < 42 ? 'natural standard perspective' : mm < 70 ? 'medium telephoto portrait lens' : 'telephoto lens with compressed background'
  const lensZh = mm < 28 ? '广角镜头，空间纵深强' : mm < 42 ? '标准镜头，透视自然' : mm < 70 ? '中长焦镜头，电影感人像' : '长焦镜头，背景压缩'

  const cy = Number(camPos[1]) || 1.5
  const headY = (Number(subjObj?.scale) || 1) * 1.65
  let heightZh = '平视机位', heightEn = 'eye-level camera angle'
  if (cy > headY + 1.4) { heightZh = '高机位俯拍'; heightEn = 'high-angle shot looking down' }
  else if (cy > headY + 0.18) { heightZh = '略高机位微俯'; heightEn = 'slightly elevated camera angle' }
  else if (cy < 0.85) { heightZh = '低机位仰拍'; heightEn = 'low-angle shot looking up, heroic cinematic perspective' }

  const posLabel = (nx) => nx < -0.42 ? ['画面左侧', 'on the left side of the frame'] : nx > 0.42 ? ['画面右侧', 'on the right side of the frame'] : nx < -0.14 ? ['画面中央偏左', 'slightly left of center'] : nx > 0.14 ? ['画面中央偏右', 'slightly right of center'] : ['画面正中', 'at the center of the frame']
  const charDescZh = [], charDescEn = []
  const sortedVis = [...visChars].sort((a, b) => b.dist - a.dist)
  sortedVis.forEach((it) => {
    const o = it.o
    const [pzZh, pxEn] = posLabel(it.nx)
    // 朝向：根据正前方 0.5m 点在画面中的投影偏移判断屏幕左右，绝对准确
    const fvx = Math.sin(it.rotY * D3_RAD), fvz = Math.cos(it.rotY * D3_RAD)
    const vf = new THREE.Vector3(it.x + fvx * 0.6, 1.4 * it.s, it.z + fvz * 0.6).project(pc)
    const dxFace = vf.x - it.nx
    const vx = Number(camPos[0]) - it.x, vz = Number(camPos[2]) - it.z
    const vl = Math.max(0.01, Math.hypot(vx, vz))
    const cosA = Math.max(-1, Math.min(1, (fvx * vx / vl) + (fvz * vz / vl)))
    const angDeg = Math.acos(cosA) / D3_RAD
    let faceZh = '面向镜头', faceEn = 'facing toward the camera'
    const sideWord = dxFace >= 0 ? '右' : '左'
    const sideEn = dxFace >= 0 ? 'right' : 'left'
    if (angDeg >= 118) { faceZh = '半背对镜头'; faceEn = 'seen in back three-quarter view, turned away from camera' }
    else if (angDeg >= 70) { faceZh = `侧脸朝画面${sideWord}`; faceEn = `profile view, facing toward the ${sideEn} of the frame` }
    else if (angDeg >= 24) { faceZh = `身体微侧，看向画面${sideWord}方`; faceEn = `three-quarter view, gazing toward the ${sideEn}` }
    const ai = D3_CHAR_ANIM_MAP[o.anim || 'idle'] || D3_CHAR_ANIM_MAP.idle
    const actZh = o.kind === 'model' ? (o.anim || '自然状态') : (o.anim === 'walk' ? '行走中' : o.anim === 'run' ? '奔跑中' : ai.zh)
    const actEn = o.kind === 'model' ? '' : ai.en
    const depthZh = sortedVis.length > 1 ? (it.dist === sortedVis[0].dist ? '（相对靠后）' : it.dist === sortedVis[sortedVis.length - 1].dist ? '（相对靠前/前景）' : '') : ''
    const labelName = o.kind === 'billboard' ? '人物参考立牌' : '人物'
    charDescZh.push(`${o.name || labelName}${depthZh}位于${pzZh}，${faceZh}，${actZh}`)
    charDescEn.push(`character ${sortedVis.indexOf(it) + 1} positioned ${pxEn}, ${faceEn}${actEn ? ', ' + actEn : ''}`)
  })
  // 道具背景简述
  const propZh = [], propEn = []
  visProps.slice(0, 6).forEach(it => {
    const [pzZh, pxEn] = posLabel(it.nx)
    propZh.push(`${it.o.name || '道具'}在${pzZh}`)
    propEn.push(`a ${it.o.model || 'prop'} ${pxEn}`)
  })

  // 灯光描述（计算主光相对方位）
  const key = sc.key || {}
  const kAz = Number(key.az) || 0, kEl = Number(key.el) || 45
  const lx = Math.cos(kEl * D3_RAD) * Math.sin(kAz * D3_RAD), lz = Math.cos(kEl * D3_RAD) * Math.cos(kAz * D3_RAD)
  const vx0 = Number(camPos[0]) - Number(camTar[0]), vz0 = Number(camPos[2]) - Number(camTar[2])
  const vl0 = Math.max(0.01, Math.hypot(vx0, vz0))
  const cosLight = Math.max(-1, Math.min(1, (lx * vx0 / vl0) + (lz * vz0 / vl0)))
  const lightAngle = Math.acos(cosLight) / D3_RAD
  const rgbOf = (hex) => { const h = String(hex || '#ffffff').replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
  const [kr, , kb] = rgbOf(key.color)
  const toneEn = kr - kb > 35 ? 'warm golden tones' : kb - kr > 25 ? 'cool blue cinematic color grading' : 'clean neutral white balance'
  const toneZh = kr - kb > 35 ? '暖金色调' : kb - kr > 25 ? '冷蓝电影色调' : '自然白平衡'
  let lightDirZh = '正面顺光', lightDirEn = 'soft frontal key lighting'
  if (lightAngle >= 118) { lightDirZh = '侧逆光/轮廓光勾勒人物边缘'; lightDirEn = 'dramatic rim lighting and backlit silhouette glow outlining the subject' }
  else if (lightAngle >= 78) { lightDirZh = '正侧面光，立体明暗分界'; lightDirEn = 'strong side lighting with sculpted light and shadow' }
  else if (lightAngle >= 30) { lightDirZh = '45度侧前光，立体感强'; lightDirEn = 'cinematic 45-degree Rembrandt key lighting' }
  const fillI = Number(sc.fill?.intensity) || 0, keyI = Number(key.intensity) || 3
  const contrastZh = fillI / Math.max(0.5, keyI) < 0.35 ? '，高反差戏剧光比' : '，柔和补光过渡自然'
  const contrastEn = fillI / Math.max(0.5, keyI) < 0.35 ? 'high-contrast dramatic chiaroscuro lighting' : 'soft natural fill light, balanced contrast'
  const envZh = { studio: '干净影棚空间', day: '明亮自然环境', night: '夜晚暗调氛围', black: '纯黑背景突出主体' }[sc.env] || '电影场景'

  const extra = String(extraPrompt || sc.stylePrompt || '').trim()
  const enParts = [
    'Photorealistic live-action cinema film frame, hyper-realistic, not CGI',
    `${shotEn}, shot on ${mm}mm lens (${lensEn}), ${heightEn}`,
    charDescEn.length ? charDescEn.join('; ') : 'scene composition as arranged',
    propEn.length ? `surrounding props and set pieces: ${propEn.join(', ')}` : '',
    `${lightDirEn}, ${toneEn}, ${contrastEn}, ${envZh}`,
    'natural skin texture, cinematic film grain, shallow depth of field, masterpiece quality',
    extra || '',
    'Keep the exact framing, camera perspective and character placement matching the reference layout.',
  ].filter(Boolean)
  const en = enParts.join('. ')
  const zh = [
    `景别：${shotZh} · 焦段：约 ${mm}mm（${lensZh}） · 机位：${heightZh}（${aspect}）`,
    charDescZh.length ? `画面人物：${charDescZh.join('；')}` : '画面内暂无可辨识人物主体',
    propZh.length ? `环境道具：${propZh.join('、')}` : '',
    `光线氛围：${lightDirZh}${contrastZh}，${toneZh}，${envZh}`,
    extra ? `附加要求：${extra}` : '',
  ].filter(Boolean).join('\n')

  // 构图自检
  const checks = []
  if (!charsAll.length) checks.push({ type: 'ok', text: '当前画面以道具/场景为主（添加角色后可自动检测人物构图）' })
  else if (subjInfo && !subjInfo.visible) checks.push({ type: 'warn', text: '主角不在当前机位画面里！建议点击「镜头对准主角」或切换景别重新取景' })
  else if (subjInfo) {
    if (Math.abs(subjInfo.nx) > 0.68) checks.push({ type: 'warn', text: '主角太靠边，有被裁切风险；点「镜头对准主角」一键居中' })
    if (mainH < 0.74 && subjInfo.nxTop > 0.93) checks.push({ type: 'warn', text: '人物头顶离画面上沿太近，建议拉大景别或拉远相机' })
    if (visChars.length >= 2) checks.push({ type: 'ok', text: `同框 ${visChars.length} 个角色：${charDescZh.map(s => s.split('，')[0]).join('，')}，层次分明` })
    if (!checks.length) checks.push({ type: 'ok', text: '构图良好：人物位置、留白与透视都正常，可直接出图' })
  }
  return { en, zh, shotZh, mm, heightZh, checks }
}

export default function CanvasDirector3D({ node, sources, onPatch, onClose, onOutput }) {
  const [sc, setSc] = useState(() => ({ ...defaultD3Scene(), ...(node.scene || {}) }))
  const scRef = useRef(sc)
  const [sel, setSel] = useState(null)          // { kind: 'object' | 'camera', id }
  const selRef = useRef(null)
  const [view, setView] = useState('director')  // director | camId
  const viewRef = useRef('director')
  const [mode, setMode] = useState('static')    // static | dynamic
  const modeRef = useRef('static')
  const [split, setSplit] = useState(false)
  const splitRef = useRef(false)
  const [tab, setTab] = useState('obj')         // obj | prop（右栏分组）
  const [q, setQ] = useState('')
  const [agent, setAgent] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [help, setHelp] = useState(false)
  const [aspect, setAspect] = useState('16:9')
  const [srcOpen, setSrcOpen] = useState(false)
  const [propOpen, setPropOpen] = useState(false)
  const [modelsOpen, setModelsOpen] = useState(false)
  const [tplOpen, setTplOpen] = useState(false)
  const [glbAnims, setGlbAnims] = useState({})
  const [recentModels, setRecentModels] = useState(() => { try { const r = JSON.parse(localStorage.getItem('aistudio_d3_models') || '[]'); return Array.isArray(r) ? r : [] } catch (e) { return [] } })
  const mountRef = useRef(null)
  const engineRef = useRef(null)
  const fileRef = useRef(null)
  const modelFileRef = useRef(null)
  const tlLiveRef = useRef({ playing: false, t: 0, preview: false, camPreview: false })
  const animCb = useRef(null)
  animCb.current = (oid, names) => { setGlbAnims(m => { const old = m[oid]; if (old && old.length === names.length && old.join('|') === names.join('|')) return m; return { ...m, [oid]: names } }) }
  viewRef.current = view; modeRef.current = mode; selRef.current = sel; splitRef.current = split
  const aspectRef = useRef(aspect); aspectRef.current = aspect

  const histRef = useRef([])
  const lastHistRef = useRef(0)
  const [undoTick, setUndoTick] = useState(0)
  const pushHist = (mergeable) => {
    const now = performance.now()
    if (mergeable && now - lastHistRef.current < 700) return
    lastHistRef.current = now
    try {
      const snap = JSON.stringify(scRef.current)
      if (histRef.current[histRef.current.length - 1] !== snap) {
        histRef.current.push(snap)
        if (histRef.current.length > 35) histRef.current.shift()
      }
    } catch (e) {}
    setUndoTick(t => t + 1)
  }
  const update = (patch, mergeable = false) => {
    const prev = scRef.current
    pushHist(mergeable)
    const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch }
    scRef.current = next
    setSc(next)
    onPatch && onPatch(next)
  }
  const undo = () => {
    const snap = histRef.current.pop()
    if (!snap) { setStatus('没有可撤销的操作了'); return }
    try {
      const next = JSON.parse(snap)
      scRef.current = next; setSc(next); onPatch && onPatch(next)
      lastHistRef.current = 0
      setUndoTick(t => t + 1)
      setStatus('已撤销上一步')
    } catch (e) {}
  }
  const uid = (p) => p + Date.now().toString(36) + Math.floor(Math.random() * 999)

  /* ---------------- Three.js 引擎 ---------------- */
  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.domElement.className = 'cxe-d3-canvas'
    mount.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const orbitCam = new THREE.PerspectiveCamera(42, 1, 0.05, 500)
    const shotCam = new THREE.PerspectiveCamera(35, 1, 0.05, 500)
    const orbit = { target: new THREE.Vector3(0, 1.15, 0), dist: 9.5, az: 0.55, el: 0.32 }
    const groundMat = new THREE.MeshStandardMaterial({ color: '#242424', roughness: 1, transparent: true, opacity: .5 })
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 72), groundMat)
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.position.y = -0.002
    scene.add(ground)
    const grid = new THREE.GridHelper(40, 40, 0x5a6072, 0x33384a)
    grid.material.transparent = true; grid.material.opacity = .55; grid.position.y = 0.001
    scene.add(grid)
    const ambient = new THREE.AmbientLight('#ffffff', 0.42)
    const keyL = new THREE.DirectionalLight('#ffffff', 3.4)
    keyL.castShadow = true
    keyL.shadow.mapSize.set(1024, 1024)
    keyL.shadow.camera.left = -14; keyL.shadow.camera.right = 14; keyL.shadow.camera.top = 14; keyL.shadow.camera.bottom = -14
    keyL.shadow.camera.near = 0.5; keyL.shadow.camera.far = 80; keyL.shadow.bias = -0.0004
    const fillL = new THREE.DirectionalLight('#ffffff', 2)
    const rimL = new THREE.DirectionalLight('#ffffff', 1)
    scene.add(ambient, keyL, keyL.target, fillL, fillL.target, rimL, rimL.target)
    const clayMat = new THREE.MeshStandardMaterial({ color: 0xc5c5c5, roughness: 0.86, metalness: 0.02 })
    const clayState = { on: false }
    const objGroup = new THREE.Group()
    scene.add(objGroup)
    const fxGroup = new THREE.Group(); fxGroup.userData.isFxGroup = true; scene.add(fxGroup)
    let outline = null
    const mdMap = {}
    const texCache = {}
    const gltfCache = {}
    const loadGltf = (url) => { if (!gltfCache[url]) gltfCache[url] = new Promise((res, rej) => new GLTFLoader().load(url, res, undefined, rej)); return gltfCache[url] }
    const mixers = []
    const charRigs = {}
    const humanRigs = {}
    let raf = 0
    const drag = { mode: '', lastX: 0, lastY: 0, downX: 0, downY: 0, oid: '', plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit: new THREE.Vector3(), startPos: null, moved: false, cam: null, box: null, rightW: new THREE.Vector3(1,0,0), fwdW: new THREE.Vector3(0,0,-1), mPerPx: 0.01 }
    const ray = new THREE.Raycaster()
    const ndc = new THREE.Vector2()

    const dirLightPos = (light, target, azDeg, elDeg, R = 16) => {
      const az = (azDeg || 0) * Math.PI / 180, el = (elDeg || 0) * Math.PI / 180
      light.position.set(target.x + R * Math.cos(el) * Math.sin(az), target.y + R * Math.sin(el), target.z + R * Math.cos(el) * Math.cos(az))
      light.target.position.copy(target); light.target.updateMatrixWorld()
    }
    const makeBillboard = (o) => {
      const g = new THREE.Group()
      const w = 1.25, h = 1.9
      const mat = new THREE.MeshStandardMaterial({ color: '#aab2c2', roughness: .9 })
      const me = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
      me.position.y = h / 2; me.castShadow = true; me.receiveShadow = true
      g.add(me)
      if (o.image) {
        const load = (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace
          const iw = (tex.image && tex.image.width) || 1, ih = (tex.image && tex.image.height) || 1
          const hh = 1.9, ww = Math.max(0.7, Math.min(2.6, hh * iw / ih))
          me.geometry.dispose(); me.geometry = new THREE.PlaneGeometry(ww, hh); me.position.y = hh / 2
          mat.map = tex; mat.color.set('#ffffff'); mat.needsUpdate = true
        }
        if (texCache[o.image]) load(texCache[o.image])
        else { const t = new THREE.TextureLoader().load(o.image, (tx) => { texCache[o.image] = tx; load(tx) }, undefined, () => {}) }
      }
      return g
    }
    const buildObj = (o) => {
      const p0 = o.pos || [0, 0, 0]
      const rotY0 = ((Number(o.rotY) || 0) * Math.PI) / 180
      const k0 = Number(o.scale) || 1
      const oSig = o.kind + '|' + (o.modelUrl || '') + '|' + (o.model || '')
      if (o.kind === 'character' && o.modelUrl) {
        const g = new THREE.Group()
        g.position.set(Number(p0[0]) || 0, Number(p0[1]) || 0, Number(p0[2]) || 0)
        g.rotation.y = rotY0; g.scale.set(k0, k0, k0); g.userData.oid = o.id; g.userData.oSig = oSig
        const phMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(o.color || '#6c8cff'), roughness: .8, transparent: true, opacity: .28 })
        const ph = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.18, 4, 12), phMat)
        ph.position.y = 0.86; ph.userData.oid = o.id; g.add(ph)
        const oid = o.id
        const mUrl = o.modelUrl
        loadGltf(mUrl).then(gltf => {
          if (!objGroup.children.includes(g)) return
          if (ph.parent === g) { g.remove(ph); ph.geometry.dispose(); phMat.dispose() }
          let root
          try { root = cloneSkeleton(gltf.scene) } catch (e) { root = gltf.scene.clone(true) }
          root.traverse(x => {
            x.userData.oid = oid; x.userData.keepGeo = true
            if (x.isMesh || x.isSkinnedMesh) { x.castShadow = true; x.receiveShadow = true; x.frustumCulled = false }
          })
          g.add(root)
          g.userData.humanRig = createHumanRig(root, oid)
          humanRigs[oid] = g.userData.humanRig
          if (outline && selRef.current && selRef.current.kind === 'object' && selRef.current.id === oid) setOutline(oid)
        }).catch(() => { phMat.color.set('#a25b5b'); phMat.opacity = .7 })
        return g
      }
      if (o.kind === 'model') {
        const g = new THREE.Group()
        g.position.set(Number(p0[0]) || 0, Number(p0[1]) || 0, Number(p0[2]) || 0)
        g.rotation.y = rotY0; g.scale.set(k0, k0, k0); g.userData.oid = o.id
        const phMat = new THREE.MeshStandardMaterial({ color: '#7b8498', roughness: .8, transparent: true, opacity: .5 })
        const ph = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.8, 0.9), phMat); ph.position.y = 0.9; ph.castShadow = true; ph.userData.oid = o.id; g.add(ph)
        const oid = o.id
        if (o.modelUrl) {
          loadGltf(o.modelUrl).then(gltf => {
            if (!objGroup.children.includes(g)) return
            if (ph.parent === g) { g.remove(ph); ph.geometry.dispose(); phMat.dispose() }
            let root
            try { root = cloneSkeleton(gltf.scene) } catch (e) { root = gltf.scene.clone(true) }
            root.traverse(x => { if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; if (x.geometry && !x.geometry.attributes.normal) { try { x.geometry.computeVertexNormals() } catch (e) {} } } })
            const b1 = new THREE.Box3().setFromObject(root); const sz = b1.getSize(new THREE.Vector3())
            const kk = 1.8 / Math.max(0.01, sz.y || 1)
            root.scale.setScalar(kk); root.updateMatrixWorld(true)
            const b2 = new THREE.Box3().setFromObject(root)
            root.position.x -= (b2.min.x + b2.max.x) / 2; root.position.z -= (b2.min.z + b2.max.z) / 2; root.position.y -= b2.min.y
            root.traverse(x => { x.userData.oid = oid })
            g.add(root)
            const names = (gltf.animations || []).map(a => a.name || '动画')
            g.userData.anims = names
            if (animCb.current) animCb.current(oid, names)
            if (gltf.animations && gltf.animations.length) {
              try {
                const mixer = new THREE.AnimationMixer(root)
                const actions = gltf.animations.map(a => mixer.clipAction(a))
                const want = (o.anim && names.includes(o.anim)) ? names.indexOf(o.anim) : 0
                actions[want].reset().play()
                mixers.push({ oid, mixer, actions, names, cur: want })
              } catch (e) {}
            }
            if (outline && selRef.current && selRef.current.kind === 'object' && selRef.current.id === oid) setOutline(oid)
          }).catch(() => { phMat.color.set('#a25b5b'); phMat.opacity = .85; if (animCb.current) animCb.current(oid, []) })
        } else if (animCb.current) animCb.current(oid, [])
        g.userData.oSig = oSig
        return g
      }
      if (o.kind === 'prop' && PROP_GLB_MAP[o.model]) {
        const g = new THREE.Group()
        g.position.set(Number(p0[0]) || 0, Number(p0[1]) || 0, Number(p0[2]) || 0)
        g.rotation.y = rotY0; g.scale.set(k0, k0, k0); g.userData.oid = o.id; g.userData.oSig = oSig
        const ph = makeProp(o.model, o.color)
        ph.traverse(x => { x.userData.oid = o.id; if (x.isMesh) { x.castShadow = true; x.receiveShadow = true } })
        g.add(ph)
        const oid = o.id, mdl = o.model
        loadGltf(PROP_GLB_MAP[mdl].url).then(gltf => {
          if (!objGroup.children.includes(g)) return
          ph.traverse(x => { if (x.isMesh && x.geometry) x.geometry.dispose() })
          if (ph.parent === g) g.remove(ph)
          const inst = gltf.scene.clone(true)
          inst.traverse(x => {
            x.userData.oid = oid; x.userData.keepGeo = true
            if (x.isMesh) { x.castShadow = true; x.receiveShadow = true; x.frustumCulled = false }
          })
          g.add(inst)
          if (clayState.on) inst.traverse(m => { if (m.isMesh && !m.userData._origMat) { m.userData._origMat = m.material; m.material = clayMat } })
          if (outline && selRef.current && selRef.current.kind === 'object' && selRef.current.id === oid) setOutline(oid)
        }).catch(() => {})
        return g
      }
      const g = o.kind === 'character' ? makeCharacter(o.color) : (o.kind === 'prop' ? makeProp(o.model, o.color) : makeBillboard(o))
      g.position.set(Number(p0[0]) || 0, Number(p0[1]) || 0, Number(p0[2]) || 0)
      g.rotation.y = rotY0
      g.scale.set(k0, k0, k0)
      g.userData.oid = o.id
      g.traverse(x => { x.userData.oid = o.id; if (x.isMesh) { x.castShadow = true; x.receiveShadow = true } })
      if (o.kind === 'character' && g.userData.rig) charRigs[o.id] = g.userData.rig
      g.userData.oSig = oSig
      return g
    }
    const setOutline = (oid) => {
      if (outline) { scene.remove(outline); outline.geometry && outline.geometry.dispose && outline.geometry.dispose(); outline = null }
      if (!oid) return
      const og = objGroup.children.find(c => c.userData.oid === oid)
      if (!og) return
      outline = new THREE.BoxHelper(og, 0x8fa2ff)
      scene.add(outline)
    }
    const applyScene = (s) => {
      scene.background = new THREE.Color(s.bg || '#171717')
      ground.visible = s.showGround !== false
      groundMat.color.set(s.ground || '#242424')
      groundMat.opacity = Math.max(0, Math.min(1, (Number(s.groundOpacity) || 0) / 100))
      grid.visible = s.showGrid !== false
      renderer.toneMappingExposure = Number(s.exposure) || 1
      ambient.intensity = 0.42
      keyL.color.set(s.key?.color || '#ffffff'); keyL.intensity = Math.max(0, Number(s.key?.intensity) || 0); keyL.visible = (Number(s.key?.intensity) || 0) > 0
      keyL.castShadow = s.key?.castShadow !== false
      dirLightPos(keyL, orbit.target, Number(s.key?.az) || 0, Number(s.key?.el) || 45)
      fillL.color.set(s.fill?.color || '#ffffff'); fillL.intensity = Math.max(0, Number(s.fill?.intensity) || 0)
      dirLightPos(fillL, orbit.target, (Number(s.key?.az) || 0) + 135, 24)
      rimL.color.set(s.rim?.color || '#ffffff'); rimL.intensity = Math.max(0, Number(s.rim?.intensity) || 0)
      dirLightPos(rimL, orbit.target, (Number(s.key?.az) || 0) - 150, 30)
      // 增量同步对象：同 id 且模型未变的只原地更新位置/旋转/缩放，不重建网格、不重载模型、不中断动作
      const wantObjs = s.objects || []
      const oldList = objGroup.children.slice()
      const oldById = {}
      oldList.forEach(c => { if (c.userData && c.userData.oid) oldById[c.userData.oid] = c })
      const keepSet = new Set()
      const nextList = []
      const disposeGroupOf = (c) => {
        const oid = c.userData.oid
        c.traverse(x => { if (x.geometry && !x.userData.keepGeo) x.geometry.dispose && x.geometry.dispose() })
        for (let i = mixers.length - 1; i >= 0; i--) if (mixers[i].oid === oid) mixers.splice(i, 1)
        if (oid) { delete charRigs[oid]; delete humanRigs[oid] }
        objGroup.remove(c)
      }
      wantObjs.forEach(o => {
        const sig = o.kind + '|' + (o.modelUrl || '') + '|' + (o.model || '')
        let g = oldById[o.id]
        if (g && g.userData.oSig === sig) {
          const k = Number(o.scale) || 1
          if (!g.userData.dragging && !g.userData.tcBusy) g.position.set(Number(o.pos?.[0]) || 0, Number(o.pos?.[1]) || 0, Number(o.pos?.[2]) || 0)
          if (!g.userData.tcBusy) { g.rotation.set(((Number(o.rotX) || 0) * Math.PI) / 180, ((Number(o.rotY) || 0) * Math.PI) / 180, ((Number(o.rotZ) || 0) * Math.PI) / 180); g.scale.set(k, k, k) }
          g.visible = !o.hidden
          keepSet.add(g); nextList.push(g)
        } else {
          if (g && !keepSet.has(g)) disposeGroupOf(g)
          const ng = buildObj(o)
          keepSet.add(ng); nextList.push(ng)
        }
      })
      oldList.forEach(c => { if (!keepSet.has(c)) disposeGroupOf(c) })
      nextList.forEach(g => { if (g.parent !== objGroup || objGroup.children[objGroup.children.length - 1] !== g) if (clayState.on) { g.traverse(m => { if (m.isMesh && !m.userData._origMat) { m.userData._origMat = m.material; m.material = clayMat } }) }
      objGroup.add(g) })
      // 精确对齐 children 顺序（Three.js add 已保证引用与 parent 正确）
      const aligned = []
      nextList.forEach(g => { if (!aligned.includes(g)) aligned.push(g) })
      objGroup.children.length = 0
      aligned.forEach(g => objGroup.children.push(g))
      const sr = selRef.current
      if (sr && sr.kind === 'object') setOutline(sr.id); else setOutline(null)
    }
    const applyShotCam = (cam) => {
      if (!cam) return
      shotCam.fov = Number(cam.fov) || 35
      shotCam.position.fromArray(cam.pos || [5, 2.5, 6])
      shotCam.lookAt(new THREE.Vector3().fromArray(cam.target || [0, 1.1, 0]))
      shotCam.updateProjectionMatrix()
    }
    const orbitPose = () => {
      const p = [
        orbit.target.x + orbit.dist * Math.cos(orbit.el) * Math.sin(orbit.az),
        orbit.target.y + orbit.dist * Math.sin(orbit.el),
        orbit.target.z + orbit.dist * Math.cos(orbit.el) * Math.cos(orbit.az),
      ]
      return { pos: p, target: [orbit.target.x, orbit.target.y, orbit.target.z], fov: 42 }
    }
    const pickCameraDef = () => {
      const s = scRef.current
      const v = viewRef.current
      if (v === 'director') return { ...orbitPose(), name: '导演视角' }
      const c = (s.cameras || []).find(x => x.id === v) || (s.cameras || [])[0]
      return c ? { pos: c.pos, target: c.target, fov: c.fov, name: c.name } : { ...orbitPose(), name: '导演视角' }
    }
    let dynStart = performance.now()
    const renderFrame = (now) => {
      raf = requestAnimationFrame(renderFrame)
      const W = mount.clientWidth || 800, H = mount.clientHeight || 500
      if (renderer.domElement.width !== Math.round(W * renderer.getPixelRatio()) || renderer.domElement.height !== Math.round(H * renderer.getPixelRatio())) {
        renderer.setSize(W, H, false)
        orbitCam.aspect = W / H; orbitCam.updateProjectionMatrix()
        shotCam.aspect = W / H; shotCam.updateProjectionMatrix()
      }
      // 导演视角相机
      const op = orbitPose()
      orbitCam.position.fromArray(op.pos); orbitCam.lookAt(new THREE.Vector3().fromArray(op.target))
      /* 角色动作 & GLB 骨骼动画 */
      const prevT = renderFrame._t || now
      renderFrame._t = now
      const dtF = Math.min(0.05, Math.max(0.001, (now - prevT) / 1000))
      for (let mi = 0; mi < mixers.length; mi++) { try { mixers[mi].mixer.update(dtF) } catch (e) {} }
      const so = scRef.current.objects || []
      const _syncClay = (node) => {
        if (!node) return
        node.traverse(m => {
          if (!m.isMesh) return
          if (clayState.on) {
            if (m.material !== clayMat) { if (!m.userData._origMat) m.userData._origMat = m.material; m.material = clayMat }
          } else if (m.userData._origMat) { m.material = m.userData._origMat; delete m.userData._origMat }
        })
      }
      _syncClay(objGroup)
      _syncClay(fxGroup)
      const tlLive = tlLiveRef.current
      const tlD = (engine && engine._tlCache && engine._tlCache.src === scRef.current.timeline) ? engine._tlCache.val : d3GetTl(scRef.current)
      if (engine) engine._tlCache = { src: scRef.current.timeline, val: tlD }
      if (tlLive.playing) {
        const dtl = Math.min(0.5, Math.max(0.001, (now - (tlLive.lastTs || now)) / 1000))
        tlLive.t += dtl
        if (tlLive.t >= tlD.duration) tlLive.t = tlLive.t % tlD.duration
      }
      tlLive.lastTs = now
      const tlPreviewing = !!tlLive.preview
      const tlCharStates = {}
      if (tlPreviewing && so.length) {
        const gById = {}
        objGroup.children.forEach(g => { if (g.userData && g.userData.oid) gById[g.userData.oid] = g })
        Object.keys(tlD.charTracks).forEach(oid => {
          const o = so.find(x => x.id === oid)
          if (o) {
            const st = d3EvalCharPose(o, tlD.charTracks[oid], tlLive.t)
            if (st) {
              tlCharStates[oid] = st
              const g = gById[oid]
              if (g && !g.userData.dragging && !g.userData.tcBusy) { g.position.set(st.pos[0], st.pos[1], st.pos[2]); g.rotation.y = st.rotY * D3_RAD }
            }
          }
        })
        renderFrame._wasTlPrev = true
      } else if (renderFrame._wasTlPrev) {
        renderFrame._wasTlPrev = false
        applyScene(scRef.current)
      }
      if (so.length && Object.keys(charRigs).length) {
        const byId = {}
        so.forEach(o => { byId[o.id] = o })
        const tA = (tlPreviewing && !tlLive.playing) ? tlLive.t : now / 1000
        Object.keys(charRigs).forEach(oid => {
          const rig = charRigs[oid]
          const anim = (tlCharStates[oid] && tlCharStates[oid].anim) || (byId[oid] && byId[oid].anim) || 'idle'
          rig.parts.forEach(p => { p.m.position.y = p.y; p.m.rotation.x = 0; p.m.rotation.z = p.rz })
          if (anim === 'walk') { const sn = Math.sin(tA * 5.2); rig.legL.rotation.x = sn * .55; rig.legR.rotation.x = -sn * .55; rig.armL.rotation.x = -sn * .42; rig.armR.rotation.x = sn * .42 }
          else if (anim === 'run') { const sn = Math.sin(tA * 9); rig.legL.rotation.x = sn * .9; rig.legR.rotation.x = -sn * .9; rig.armL.rotation.x = -sn * .8; rig.armR.rotation.x = sn * .8; rig.torso.rotation.x = .16 }
          else if (anim === 'wave') { rig.armR.rotation.z = -2.25 + Math.sin(tA * 7.5) * .28 }
          else if (anim === 'arms') { rig.armL.rotation.z = 2.25; rig.armR.rotation.z = -2.25 }
          else if (anim === 'sit') { rig.parts.forEach(p => { p.m.position.y = p.y - .3 }); rig.legL.rotation.x = -1.35; rig.legR.rotation.x = -1.35; rig.armL.rotation.x = -.5; rig.armR.rotation.x = -.5 }
          else if (anim === 'punch') { const k = Math.sin(tA * 8); rig.armL.rotation.x = k > 0 ? -1.45 : -0.3; rig.armR.rotation.x = k < 0 ? -1.45 : -0.3 }
          else if (anim === 'kick') { rig.legR.rotation.x = -1.35 - Math.max(0, Math.sin(tA * 5)) * 0.35 }
          else if (anim === 'fly' || anim === 'jump') { rig.armL.rotation.z = 1.6; rig.armR.rotation.z = -1.6 }
        })
      }
      if (so.length && Object.keys(humanRigs).length) {
        const byIdH = {}
        so.forEach(o => { byIdH[o.id] = o })
        const tH = (tlPreviewing && !tlLive.playing) ? tlLive.t : now / 1000
        Object.keys(humanRigs).forEach(oid => {
          const hr = humanRigs[oid]
          if (!hr) return
          const hAnim = (tlCharStates[oid] && tlCharStates[oid].anim) || (byIdH[oid] && byIdH[oid].anim) || 'idle'
          if (isMocapAnim(hAnim)) {
            const driven = tlPreviewing && !!tlCharStates[oid]
            const ph = (driven && tlCharStates[oid].animT !== undefined) ? tlCharStates[oid].animT : tH
            applyMocapPose(hr, hAnim, resolveMocapLocalT(hAnim, ph, driven, driven ? tlCharStates[oid].segDur : 0), (r) => curlHumanFingersNatural(r.byName, /pistol|aim|sword|jab|cross/.test(hAnim) ? 0.84 : 0.14, true))
          } else {
            animateHumanRig(hr, hAnim, tH)
          }
        })
      }
      grid.visible = !clayState.on && scRef.current.showGrid !== false
      if (scene.background && scene.background.isColor) scene.background.set(clayState.on ? '#e9e9ec' : (scRef.current.bg || '#171717'))
      groundMat.color.set(clayState.on ? '#d8d8d8' : (scRef.current.ground || '#242424'))
      if (groundMat.emissive) groundMat.emissive.setHex(clayState.on ? 0x4a4a4a : 0x000000)
      dirLightPos(keyL, orbit.target, Number(scRef.current.key?.az) || 0, Number(scRef.current.key?.el) || 45)
      {
        const fxListR = scRef.current.fxEvents || []
        let fxClock = tlPreviewing ? tlLive.t : (now / 1000)
        if (!tlPreviewing) {
          let maxEnd = 6
          fxListR.forEach(e => { maxEnd = Math.max(maxEnd, (Number(e.start) || 0) + (Number(e.duration) || 2) + 0.8) })
          fxClock = (now / 1000) % maxEnd
        }
        updateD3Fx(fxGroup, fxListR, fxClock, {
          getCharPos: (cid) => { const og = objGroup.children.find(c => c.userData.oid === cid); return og ? [og.position.x, og.position.y, og.position.z] : null },
          getCharRot: (cid) => { const og = objGroup.children.find(c => c.userData.oid === cid); return og ? (og.rotation.y * 180) / Math.PI : 0 },
          clayOn: clayState.on,
        })
      }
      const s = scRef.current
      let camForView = orbitCam
      if (modeRef.current === 'dynamic') {
        const cams = s.cameras || []
        if (cams.length) {
          const seg = cams.length > 1 ? 3.2 : 12
          const tt = ((now - dynStart) / 1000) % (seg * Math.max(1, cams.length))
          const i = Math.floor(tt / seg) % cams.length
          const j = (i + 1) % cams.length
          let k = (tt % seg) / seg
          k = k < .82 ? 0 : (k - .82) / .18
          k = k * k * (3 - 2 * k)
          const a = cams[i], b = cams[j]
          const p = [0, 1, 2].map(n => (Number(a.pos?.[n]) || 0) * (1 - k) + (Number(b.pos?.[n]) || 0) * k)
          const t = [0, 1, 2].map(n => (Number(a.target?.[n]) || 0) * (1 - k) + (Number(b.target?.[n]) || 0) * k)
          shotCam.fov = (Number(a.fov) || 35) * (1 - k) + (Number(b.fov) || 35) * k
          shotCam.position.fromArray(p); shotCam.lookAt(new THREE.Vector3().fromArray(t)); shotCam.updateProjectionMatrix()
          camForView = shotCam
        } else camForView = orbitCam
      } else if (viewRef.current !== 'director') {
        const c = (s.cameras || []).find(x => x.id === viewRef.current) || (s.cameras || [])[0]
        if (c) { applyShotCam(c); camForView = shotCam } else camForView = orbitCam
      }
      if (outline) { outline.visible = !clayState.on; if (outline.visible) outline.update() }
      try {
        updateGizmo()
        const _dirShow = isOrbitFullScreen()
        if (_dirShow && showHelpersRef.current && !drawModeRef.current && !clayState.on) {
          const _W = mount.clientWidth || 800, _H = mount.clientHeight || 500
          const _vr = el.getBoundingClientRect(), _wr = mount.parentElement ? mount.parentElement.getBoundingClientRect() : _vr
          const _ox = _vr.left - _wr.left, _oy = _vr.top - _wr.top
          const _selO = selRef.current || {}
          so.forEach(o => {
            const tel = charTagElsRef.current && charTagElsRef.current[o.id]
            if (!tel) return
            const og = objGroup.children.find(c => c.userData.oid === o.id)
            if (!og || o.hidden || !og.visible) { tel.style.display = 'none'; return }
            const hh = (o.kind === 'character' ? 1.86 : 1.35) * (Number(o.scale) || 1) + (Number(o.pos?.[1]) || 0)
            const pv = new THREE.Vector3(og.position.x, hh, og.position.z).project(orbitCam)
            if (pv.z > 1 || pv.z < -1) { tel.style.display = 'none'; return }
            tel.style.display = ''
            tel.style.transform = `translate(${_ox + (pv.x * 0.5 + 0.5) * _vr.width}px, ${_oy + (-pv.y * 0.5 + 0.5) * _vr.height}px) translate(-50%, -100%)`
            const isS = _selO.kind === 'object' && _selO.id === o.id
            if (tel.classList.contains('sel') !== isS) { if (isS) tel.classList.add('sel'); else tel.classList.remove('sel') }
          })
          syncCamRigGroup()
        } else {
          if (charTagElsRef.current) Object.keys(charTagElsRef.current).forEach(k => { const t = charTagElsRef.current[k]; if (t) t.style.display = 'none' })
          syncCamRigGroup()
          hideAuxCamLines()
        }
        if (clayState.on) { try { camRigGroup.visible = false; hideAuxCamLines() } catch (e2) {} }
      } catch (e) {}
      if (engine && engine._sbCamPose) {
        applyShotCam(engine._sbCamPose)
        renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H)
        renderer.render(scene, shotCam)
        return
      }
      if (tlPreviewing && tlLive.camPreview && modeRef.current !== 'dynamic') {
        const mPose = d3ComputeMovePose(s, tlD, tlLive.t, d3ComputeCameraPose, tlCharStates)
        if (mPose) {
          applyShotCam(mPose)
          renderer.setScissorTest(false)
          renderer.setViewport(0, 0, W, H)
          renderer.render(scene, shotCam)
          return
        }
      }
      if (splitRef.current && modeRef.current !== 'dynamic') {
        const scC = (s.cameras || []).find(x => x.id === viewRef.current) || (s.cameras || [])[0]
        if (scC) applyShotCam(scC)
        renderer.setScissorTest(true)
        const half = Math.floor(W / 2)
        renderer.setViewport(0, 0, half, H); renderer.setScissor(0, 0, half, H)
        orbitCam.aspect = half / H; orbitCam.updateProjectionMatrix()
        renderer.render(scene, orbitCam)
        renderer.setViewport(half, 0, W - half, H); renderer.setScissor(half, 0, W - half, H)
        shotCam.aspect = (W - half) / H; shotCam.updateProjectionMatrix()
        renderer.render(scene, shotCam)
        renderer.setScissorTest(false)
      } else {
        if (camForView === shotCam && viewRef.current !== 'director') {
          const fr = computeD3FrameRect(W, H, aspectRef.current)
          const vy = Math.max(0, H - fr.y - fr.h)
          renderer.setScissorTest(true)
          renderer.setViewport(0, 0, W, H); renderer.setScissor(0, 0, W, H)
          renderer.render(scene, orbitCam)
          renderer.setViewport(fr.x, vy, fr.w, fr.h)
          renderer.setScissor(fr.x, vy, fr.w, fr.h)
          shotCam.aspect = fr.w / fr.h; shotCam.updateProjectionMatrix()
          renderer.render(scene, shotCam)
          renderer.setScissorTest(false)
          renderer.setViewport(0, 0, W, H)
        } else {
          renderer.setViewport(0, 0, W, H)
          camForView.aspect = W / H; camForView.updateProjectionMatrix()
          renderer.render(scene, camForView)
        }
      }
    }
    raf = requestAnimationFrame(renderFrame)

    /* ---- 指针交互：选择 / 拖拽移动 / 旋转导演视角 ---- */
    const el = renderer.domElement
    const _planeHit = new THREE.Vector3()
    const _upNormal = new THREE.Vector3(0, 1, 0)
    /* 按当前实际显示的相机与画面矩形计算射线：导演视角全屏、16:9 机位遮幅框、双机位对比分屏都严格对齐屏幕像素 */
    const getViewRay = (ev, lockedCam, lockedBox) => {
      const r = el.getBoundingClientRect()
      const rw = r.width || 1, rh = r.height || 1
      let cam = orbitCam, box = { left: r.left, top: r.top, width: rw, height: rh }
      if (lockedCam && lockedBox) {
        cam = lockedCam; box = lockedBox
      } else {
        const W = mount.clientWidth || 800, H = mount.clientHeight || 500
        if (splitRef.current && modeRef.current !== 'dynamic') {
          if (ev.clientX - r.left < rw / 2) {
            cam = orbitCam; box = { left: r.left, top: r.top, width: rw / 2, height: rh }
          } else {
            cam = shotCam; box = { left: r.left + rw / 2, top: r.top, width: rw / 2, height: rh }
          }
        } else if (modeRef.current !== 'dynamic' && viewRef.current !== 'director') {
          const fr = computeD3FrameRect(W, H, aspectRef.current)
          const fbox = { left: r.left + fr.x * (rw / W), top: r.top + fr.y * (rh / H), width: fr.w * (rw / W), height: fr.h * (rh / H) }
          if (ev.clientX >= fbox.left && ev.clientX <= fbox.left + fbox.width && ev.clientY >= fbox.top && ev.clientY <= fbox.top + fbox.height) {
            cam = shotCam; box = fbox
          }
        }
      }
      const nx = ((ev.clientX - box.left) / (box.width || 1)) * 2 - 1
      const ny = -((ev.clientY - box.top) / (box.height || 1)) * 2 + 1
      ray.setFromCamera(new THREE.Vector2(nx, ny), cam)
      return { cam, box }
    }
    const onDown = (ev) => {
      if (ev.button !== 0) return
      if (drawModeRef.current) {
        // 绘制轨迹模式：左键单击地面/角色当前高度平面添加路径点
        // 用 getViewRay 同款相机求射线（避免重复计算误差）：直接根据屏幕矩形构造 NDC
        const { cam: vc, box: vb } = getViewRay(ev)
        const nx = ((ev.clientX - vb.left) / Math.max(1, vb.width)) * 2 - 1
        const ny = -((ev.clientY - vb.top) / Math.max(1, vb.height)) * 2 + 1
        ray.setFromCamera(new THREE.Vector2(nx, ny), vc)
        const selD = selRef.current
        const selObjD = selD ? (scRef.current.objects || []).find(o => o.id === selD.id) : null
        const planeY = selObjD && Number.isFinite(Number(selObjD.pos?.[1])) ? Number(selObjD.pos[1]) : 0
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY)
        const pt = new THREE.Vector3()
        if (ray.ray.intersectPlane(plane, pt) && Math.abs(pt.x) < 40 && Math.abs(pt.z) < 40) {
          appendPathPoint([+pt.x.toFixed(2), +planeY.toFixed(2), +pt.z.toFixed(2)])
          try { el.setPointerCapture && el.setPointerCapture(ev.pointerId) } catch (e) {}
        }
        return
      }
      if (tcDragging || (tc && tc.axis)) return
      drag.lastX = ev.clientX; drag.lastY = ev.clientY
      drag.downX = ev.clientX; drag.downY = ev.clientY
      drag.moved = false; drag.startPos = null
      const editingDirector = modeRef.current !== 'dynamic' && viewRef.current === 'director'
      const { cam, box } = getViewRay(ev)
      // 导演视角下优先拾取机位线框透明球或注视红点
      if (camRigGroup.visible) {
        ray.setFromCamera(new THREE.Vector2(((ev.clientX - box.left) / Math.max(1, box.width)) * 2 - 1, -((ev.clientY - box.top) / Math.max(1, box.height)) * 2 + 1), cam)
        const chits = ray.intersectObjects(camPickMeshes, false)
        if (chits.length) {
          const cp = chits[0].object.userData.camPick
          const isObjHit = (() => { const oh = ray.intersectObjects(objGroup.children, true); return oh.length > 0 && oh[0].distance + 1.2 < chits[0].distance })()
          if (!isObjHit || cp.part === 'target') {
            const part = (selRef.current && selRef.current.kind === 'camera' && selRef.current.id === cp.id) ? (selRef.current.part || cp.part) : cp.part
            setSel({ kind: 'camera', id: cp.id, part }); setTab('prop')
            if (modeRef.current !== 'dynamic' && viewRef.current === 'director') {
              const cObj = (scRef.current.cameras || []).find(x => x.id === cp.id)
              if (cObj) {
                const pArr = part === 'target' ? (cObj.target || [0, 1, 0]) : (cObj.pos || [5, 2.5, 6])
                const pStart = [Number(pArr[0]) || 0, Number(pArr[1]) || 0, Number(pArr[2]) || 0]
                const p3 = new THREE.Vector3(pStart[0], pStart[1], pStart[2])
                const camDir = cam.getWorldDirection(new THREE.Vector3())
                const rw = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0); rw.y = 0
                if (rw.lengthSq() < 1e-6) rw.set(1, 0, 0); rw.normalize()
                const fw = camDir.clone(); fw.y = 0
                if (fw.lengthSq() < 1e-6) fw.set(0, 0, -1); fw.normalize()
                drag.rightW.copy(rw); drag.fwdW.copy(fw)
                drag.mPerPx = (2 * Math.max(0.5, cam.position.distanceTo(p3)) * Math.tan(((cam.fov || 45) * Math.PI) / 360)) / Math.max(200, box.height || 600)
                drag.mode = 'moveCam'; drag.camId = cp.id; drag.part = part; drag.startPos = pStart; drag.moved = false
                const entry = camRigMap[cp.id]
                if (entry) (part === 'target' ? entry.targetGroup : entry.root).userData.dragging = true
                try { el.setPointerCapture && el.setPointerCapture(ev.pointerId) } catch (e) {}
                return
              }
            }
            return
          }
        }
      }
      // 智能拾取：射线命中 + 屏幕热区兜底 + 重叠对象连续点击轮换选中
      const objListAll = scRef.current.objects || []
      const visGroup = (g) => { const o = objListAll.find(x => x.id === g.userData.oid); return o && !o.hidden && g.visible !== false }
      const rawHits = ray.intersectObjects(objGroup.children, true).filter(h => h.object && h.object.visible && !(h.object.material && h.object.material.transparent && h.object.material.opacity < 0.12))
      const orderedOids = []
      for (let n = 0; n < rawHits.length; n++) {
        let og = rawHits[n].object
        while (og && og.parent !== objGroup) og = og.parent
        if (og && og.userData && og.userData.oid && visGroup(og) && orderedOids.indexOf(og.userData.oid) < 0) orderedOids.push(og.userData.oid)
      }
      // 候选排序：若前几个命中里有角色且没被明显隔远，角色优先于大建筑道具
      let candOids = orderedOids.slice()
      const firstCharIdx = candOids.findIndex(id => { const o = objListAll.find(x => x.id === id); return o && o.kind === 'character' })
      if (firstCharIdx > 0 && firstCharIdx < 5) {
        // 找到该角色在 raycast 中的首个命中距离
        const cid = candOids[firstCharIdx]
        const chHit = rawHits.find(h => { let g = h.object; while (g && g.parent !== objGroup) g = g.parent; return g && g.userData.oid === cid })
        const firstObjData = objListAll.find(x => x.id === candOids[0])
        if (chHit && (chHit.distance - (rawHits[0] ? rawHits[0].distance : 0) < 2.5 || (firstObjData && firstObjData.kind !== 'prop'))) {
          candOids.splice(firstCharIdx, 1); candOids.unshift(cid)
        }
      }
      // 屏幕空间热区兜底：点到四肢空隙/头发边缘也能选中；近处无精确命中但 46px 内有角色中心也算选中
      const projectPt = (wx, wy, wz) => {
        const v = new THREE.Vector3(wx, wy, wz).project(cam)
        if (v.z > 1 || v.z < -1) return null
        return { x: box.left + (v.x * 0.5 + 0.5) * (box.width || 1), y: box.top + (-v.y * 0.5 + 0.5) * (box.height || 1) }
      }
      let bestNear = null
      objListAll.forEach(o => {
        if (!o || o.hidden || (o.kind !== 'character' && o.kind !== 'model' && o.kind !== 'prop')) return
        const g = objGroup.children.find(c => c.userData.oid === o.id)
        if (!g || g.visible === false) return
        const hy = o.kind === 'character' || o.kind === 'model' ? 1.05 : 0.65
        const pr = projectPt(g.position.x, g.position.y + hy, g.position.z)
        if (!pr) return
        const d = Math.hypot(pr.x - ev.clientX, pr.y - ev.clientY)
        const rad = (o.kind === 'character' || o.kind === 'model') ? 48 : 28
        if (d < rad && (!bestNear || d < bestNear.d)) bestNear = { oid: o.id, d, pt: [g.position.x, g.position.y + hy * 0.5, g.position.z] }
      })
      if (bestNear && candOids.indexOf(bestNear.oid) < 0) candOids.unshift(bestNear.oid)
      if (candOids.length) {
        // 若当前已选中的是本次候选之一且候选多于 1 个（重叠点选），轮换到下一个；否则选首选
        const curSel = selRef.current
        let oid = candOids[0]
        if (curSel && curSel.kind === 'object' && candOids.length > 1) {
          const idx = candOids.indexOf(curSel.id)
          if (idx >= 0) oid = candOids[(idx + 1) % candOids.length]
        }
        const oData = objListAll.find(x => x.id === oid)
        const og = objGroup.children.find(c => c.userData.oid === oid)
        setSel({ kind: 'object', id: oid }); setTab('prop')
        if (oData && oData.locked) { setStatus('「' + (oData.name || '对象') + '」已锁定（右键或按 L 解锁后可移动）'); return }
        if (oData && og) {
          const hitRef = rawHits.find(h => { let g = h.object; while (g && g.parent !== objGroup) g = g.parent; return g && g.userData.oid === oid })
          const p0 = hitRef ? hitRef.point.clone() : new THREE.Vector3(og.position.x, og.position.y + 1, og.position.z)
          // 先进入 preMove 预拖拽态：单击选中不退出时间轴预览、不移动人物、不瞬移；拖动超过 5px 才真正移动
          drag.mode = 'preMove'; drag.oid = oid
          drag.startPos = [og.position.x, og.position.y, og.position.z]
          const camDir = cam.getWorldDirection(new THREE.Vector3())
          const rw = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0); rw.y = 0
          if (rw.lengthSq() < 1e-6) rw.set(1, 0, 0); rw.normalize()
          const fw = camDir.clone(); fw.y = 0
          if (fw.lengthSq() < 1e-6) fw.set(0, 0, -1); fw.normalize()
          drag.rightW.copy(rw); drag.fwdW.copy(fw)
          const distP = Math.max(0.5, cam.position.distanceTo(p0))
          const fovRad = ((cam.fov || 45) * Math.PI) / 180
          drag.mPerPx = (2 * distP * Math.tan(fovRad / 2)) / Math.max(200, box.height || 600)
          try { el.setPointerCapture && el.setPointerCapture(ev.pointerId) } catch (e) {}
          return
        }
      }
      if (editingDirector) { drag.mode = 'orbit'; setSel(null) }
    }
    const onMove = (ev) => {
      if (!drag.mode) return
      const dx = ev.clientX - drag.lastX, dy = ev.clientY - drag.lastY
      drag.lastX = ev.clientX; drag.lastY = ev.clientY
      if (drag.mode === 'preMove') {
        if (Math.hypot(ev.clientX - drag.downX, ev.clientY - drag.downY) < 5) return
        // 拖动超过 5px 才正式移动；此时若时间轴正在预览锁定位置，才退出预览锁定交由鼠标控制
        drag.mode = 'move'
        const ogM = objGroup.children.find(c => c.userData.oid === drag.oid)
        if (ogM) ogM.userData.dragging = true
        try {
          if (tlLiveRef.current && tlLiveRef.current.preview) {
            tlLiveRef.current.playing = false; tlLiveRef.current.preview = false
            setPlaying(false)
          }
        } catch (e) {}
      }
      if (drag.mode === 'orbit') {
        orbit.az -= dx * 0.006
        orbit.el = Math.max(-0.15, Math.min(1.35, orbit.el + dy * 0.005))
      } else if (drag.mode === 'move') {
        // 3px 内视为单击选中，位置纹丝不动
        if (!drag.moved && Math.hypot(ev.clientX - drag.downX, ev.clientY - drag.downY) < 3) return
        const dxPx = ev.clientX - drag.downX, dyPx = ev.clientY - drag.downY
        const step = drag.mPerPx
        const wR = dxPx * step, wF = -dyPx * step
        const og = objGroup.children.find(c => c.userData.oid === drag.oid)
        if (og) {
          const tx = drag.startPos[0] + drag.rightW.x * wR + drag.fwdW.x * wF
          const tz = Math.max(-40, Math.min(40, drag.startPos[2] + drag.rightW.z * wR + drag.fwdW.z * wF))
          if (Number.isFinite(tx) && Number.isFinite(tz)) {
            og.position.x = tx
            og.position.z = tz
            drag.moved = true
          }
        }
      } else if (drag.mode === 'moveCam') {
        if (!drag.moved && Math.hypot(ev.clientX - drag.downX, ev.clientY - drag.downY) < 3) return
        const wR = (ev.clientX - drag.downX) * drag.mPerPx, wF = -(ev.clientY - drag.downY) * drag.mPerPx
        const tx = drag.startPos[0] + drag.rightW.x * wR + drag.fwdW.x * wF
        const tz = drag.startPos[2] + drag.rightW.z * wR + drag.fwdW.z * wF
        if (Number.isFinite(tx) && Number.isFinite(tz)) {
          const entry = camRigMap[drag.camId]
          if (entry) {
            const tg = drag.part === 'target' ? entry.targetGroup : entry.root
            tg.position.x = tx; tg.position.z = tz
            drag.moved = true
          }
        }
      }
    }
    const onUp = (ev) => {
      if (drag.mode === 'moveCam') {
        const entry = camRigMap[drag.camId]
        if (entry) {
          const tg = drag.part === 'target' ? entry.targetGroup : entry.root
          delete tg.userData.dragging
          if (drag.moved) {
            const v = [+tg.position.x.toFixed(2), +tg.position.y.toFixed(2), +tg.position.z.toFixed(2)]
            const cid = drag.camId, part = drag.part
            update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === cid ? (part === 'target' ? { ...c, target: v } : { ...c, pos: v }) : c) }))
          }
        }
      }
      if (drag.mode === 'move') {
        const og = objGroup.children.find(c => c.userData.oid === drag.oid)
        if (og) {
          delete og.userData.dragging
          if (drag.moved) {
            const nx = +og.position.x.toFixed(2), nz = +og.position.z.toFixed(2)
            update(s => ({ ...s, objects: (s.objects || []).map(o => o.id === drag.oid ? { ...o, pos: [nx, Number(o.pos?.[1]) || 0, nz] } : o) }))
          }
        }
      }
      try { if (ev && ev.pointerId != null && el.releasePointerCapture) el.releasePointerCapture(ev.pointerId) } catch (e) {}
      drag.mode = ''; drag.oid = ''; drag.moved = false
    }
    const onWheel = (ev) => {
      if (modeRef.current === 'dynamic' || viewRef.current !== 'director') return
      ev.preventDefault()
      orbit.dist = Math.max(2.2, Math.min(42, orbit.dist * (ev.deltaY > 0 ? 1.09 : 0.92)))
    }
    el.addEventListener('pointerdown', onDown); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })
    const onContextMenuNative = (ev) => {
      ev.preventDefault()
      try {
        const { cam, box } = getViewRay(ev)
        ray.setFromCamera(new THREE.Vector2(((ev.clientX - box.left) / Math.max(1, box.width)) * 2 - 1, -((ev.clientY - box.top) / Math.max(1, box.height)) * 2 + 1), cam)
        const hits = ray.intersectObjects(objGroup.children, true)
        let oid = null
        for (let i = 0; i < hits.length; i++) {
          let og = hits[i].object; while (og && og.parent !== objGroup) og = og.parent
          if (og && og.userData && og.userData.oid) {
            const oo = (scRef.current.objects || []).find(x => x.id === og.userData.oid)
            if (!oo || !oo.hidden) { oid = og.userData.oid; break }
          }
        }
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
        const pt = new THREE.Vector3()
        let gp = [0, 0, 0]
        if (ray.ray.intersectPlane(plane, pt)) gp = [+Math.max(-30, Math.min(30, pt.x)).toFixed(2), 0, +Math.max(-30, Math.min(30, pt.z)).toFixed(2)]
        ctxInfoRef.current = { x: ev.clientX, y: ev.clientY, oid, groundPoint: gp }
      } catch (e) { ctxInfoRef.current = null }
    }
    el.addEventListener('contextmenu', onContextMenuNative)
    const onDblClick = () => { if (drawModeRef.current && finishDrawRef.current) finishDrawRef.current() }
    el.addEventListener('dblclick', onDblClick)

    const keys = {}
    const onKeyDown = (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('input,textarea,select')) return
      const kk = ev.key.toLowerCase()
      if (kk === 'l' || ev.ctrlKey || ev.metaKey) return
      keys[kk] = true
    }
    const onKeyUp = (ev) => { keys[ev.key.toLowerCase()] = false }
    window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp)
    const keyLoop = setInterval(() => {
      if (modeRef.current === 'dynamic' || viewRef.current !== 'director') return
      const sp = keys.shift ? 0.55 : 0.22
      let moved = false
      const fwd = new THREE.Vector3(-Math.sin(orbit.az), 0, -Math.cos(orbit.az))
      const right = new THREE.Vector3(Math.cos(orbit.az), 0, -Math.sin(orbit.az))
      if (keys.w) { orbit.target.addScaledVector(fwd, sp); moved = true }
      if (keys.s) { orbit.target.addScaledVector(fwd, -sp); moved = true }
      if (keys.a) { orbit.target.addScaledVector(right, -sp); moved = true }
      if (keys.d) { orbit.target.addScaledVector(right, sp); moved = true }
      if (keys.q) { orbit.target.y = Math.max(0, orbit.target.y - sp * .6); moved = true }
      if (keys.e) { orbit.target.y = Math.min(12, orbit.target.y + sp * .6); moved = true }
      if (keys.i) { orbit.el = Math.min(1.35, orbit.el + 0.02); moved = true }
      if (keys.k) { orbit.el = Math.max(-0.15, orbit.el - 0.02); moved = true }
      if (keys.j) { orbit.az += 0.022; moved = true }
      if (keys.l) { orbit.az -= 0.022; moved = true }
      if (moved) { orbit.target.x = Math.max(-30, Math.min(30, orbit.target.x)); orbit.target.z = Math.max(-30, Math.min(30, orbit.target.z)) }
    }, 16)


    /* ---- 即梦参考：TransformControls 三模式手柄 + 机位视锥线框 + 轨迹预览线 ---- */
    const isOrbitFullScreen = () => { if (modeRef.current === 'dynamic' || viewRef.current !== 'director' || splitRef.current) return false; const tlL = tlLiveRef.current || {}; return !(tlL.preview && tlL.camPreview) }
    let tcDragging = false
    const tc = new TransformControls(orbitCam, renderer.domElement)
    tc.setSize(0.88)
    try { scene.add(tc.getHelper()) } catch (err) { try { scene.add(tc) } catch (e2) {} }
    const pathGroup = new THREE.Group(); pathGroup.visible = true; scene.add(pathGroup)
    let pathPtsArr = []
    const rebuildPathLines = () => {
      while (pathGroup.children.length) {
        const ch = pathGroup.children.pop(); pathGroup.remove(ch)
        if (ch.geometry) ch.geometry.dispose()
        if (ch.material) ch.material.dispose()
      }
      if (!pathPtsArr.length) return
      const vts = []
      pathPtsArr.forEach(p => { vts.push(new THREE.Vector3(p[0], (p[1] || 0) + 0.05, p[2])) })
      if (vts.length >= 2) {
        const geo = new THREE.BufferGeometry().setFromPoints(vts)
        const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false, transparent: true, opacity: 0.95 })
        const ln = new THREE.Line(geo, mat); ln.renderOrder = 999; ln.userData.helperObj = true
        pathGroup.add(ln)
      }
      pathPtsArr.forEach((p, i) => {
        const g = new THREE.SphereGeometry(i === 0 ? 0.11 : (i === pathPtsArr.length - 1 ? 0.12 : 0.085), 16, 12)
        const m = new THREE.MeshBasicMaterial({ color: i === 0 ? 0x4ade80 : (i === pathPtsArr.length - 1 ? 0xf59e0b : 0x38bdf8), depthTest: false })
        const sm = new THREE.Mesh(g, m); sm.position.set(p[0], (p[1] || 0) + 0.05, p[2]); sm.renderOrder = 1000; sm.userData.helperObj = true
        pathGroup.add(sm)
      })
    }
    const clearPathPreview = () => { pathPtsArr = []; rebuildPathLines() }
    const appendPathPoint = (pt) => {
      const last = pathPtsArr[pathPtsArr.length - 1]
      if (last && Math.hypot(last[0] - pt[0], last[2] - pt[2]) < 0.28) return
      pathPtsArr.push(pt); rebuildPathLines()
      if (setPathCountRef.current) setPathCountRef.current(pathPtsArr.length)
    }

    // 机位视锥线框集合（只在全屏导演视角显示，出图渲染时强制隐藏）
    const camRigGroup = new THREE.Group(); scene.add(camRigGroup)
    const camPickMeshes = []
    const camRigMap = {}
    const _zAxis = new THREE.Vector3(0, 0, 1)
    const makeCamRigEntry = (cid) => {
      const root = new THREE.Group()
      root.userData.camProxyId = cid
      const lineMat = new THREE.LineBasicMaterial({ color: 0x9aa4b8, transparent: true, opacity: 0.78 })
      // 视锥机身四棱锥线框（沿局部 +Z 朝注视方向延伸）
      const L = 1.05, w = 0.29, h = 0.165, w0 = 0.075, h0 = 0.045
      const segs = [
        -w0, -h0, 0, -w, -h, L,   w0, -h0, 0, w, -h, L,   w0, h0, 0, w, h, L,   -w0, h0, 0, -w, h, L,
        -w, -h, L, w, -h, L,   w, -h, L, w, h, L,   w, h, L, -w, h, L,   -w, h, L, -w, -h, L,
        -w0, -h0, 0, w0, -h0, 0,   w0, -h0, 0, w0, h0, 0,   w0, h0, 0, -w0, h0, 0,   -w0, h0, 0, -w0, -h0, 0,
        // 取景器顶部小三角锥
        -0.11, h0, 0.18, 0, h0 + 0.22, 0.34,   0.11, h0, 0.18, 0, h0 + 0.22, 0.34,
        -0.11, h0, 0.18, 0.11, h0, 0.18,   -0.11, h0, 0.18, 0, h0, 0.36,   0.11, h0, 0.18, 0, h0, 0.36,   0, h0 + 0.22, 0.34, 0, h0, 0.36
      ]
      const fg = new THREE.BufferGeometry()
      fg.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3))
      const frameLines = new THREE.LineSegments(fg, lineMat)
      const frame = new THREE.Group()
      frame.add(frameLines)
      root.add(frame)
      // 机身实体小菱块（半透明灰，方便看清机位朝向）
      const bodyMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), new THREE.MeshBasicMaterial({ color: 0x5b6478, transparent: true, opacity: 0.85 }))
      bodyMesh.scale.set(0.85, 0.75, 1.5); bodyMesh.position.z = -0.04
      frame.add(bodyMesh)
      // 机身透明拾取球（鼠标点击线框区域即可选中机位）
      const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      const pickBody = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), pickMat)
      pickBody.userData.camPick = { id: cid, part: 'pos' }
      root.add(pickBody); camPickMeshes.push(pickBody)
      // 垂直高度虚线与地面圆环
      const hGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -2, 0)])
      const hLine = new THREE.Line(hGeo, new THREE.LineDashedMaterial({ color: 0x9aa4b8, dashSize: 0.14, gapSize: 0.1, transparent: true, opacity: 0.8 }))
      scene.add(hLine)
      const groundRing = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.15, 24), new THREE.MeshBasicMaterial({ color: 0xcbd5e1, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }))
      groundRing.rotation.x = -Math.PI / 2
      scene.add(groundRing)
      // 机位到注视点的连线
      const tGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)])
      const tLine = new THREE.Line(tGeo, new THREE.LineDashedMaterial({ color: 0xe2e8f0, dashSize: 0.12, gapSize: 0.08, transparent: true, opacity: 0.72 }))
      scene.add(tLine)
      // 注视目标红点（可点击选中并拖动 / tc attach）
      const targetGroup = new THREE.Group()
      const tDot = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), new THREE.MeshBasicMaterial({ color: 0xe5484d }))
      tDot.userData.camPick = { id: cid, part: 'target' }
      const tPick = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), pickMat)
      tPick.userData.camPick = { id: cid, part: 'target' }
      targetGroup.add(tDot); targetGroup.add(tPick)
      scene.add(targetGroup); camPickMeshes.push(tDot); camPickMeshes.push(tPick)
      camRigGroup.add(root)
      return { root, frame, lineMat, hLine, groundRing, tLine, targetGroup, bodyMesh, pickMeshes: [pickBody, tDot, tPick], cid }
    }
    const removeCamRigEntry = (cid, entry) => {
      entry.pickMeshes.forEach(m => { const idx = camPickMeshes.indexOf(m); if (idx >= 0) camPickMeshes.splice(idx, 1) })
      camRigGroup.remove(entry.root); scene.remove(entry.hLine); scene.remove(entry.groundRing); scene.remove(entry.tLine); scene.remove(entry.targetGroup)
      entry.root.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material && x.material !== entry.lineMat) x.material.dispose() })
      entry.lineMat.dispose()
      entry.hLine.geometry.dispose(); entry.hLine.material.dispose(); entry.groundRing.geometry.dispose(); entry.groundRing.material.dispose()
      entry.tLine.geometry.dispose(); entry.tLine.material.dispose()
      delete camRigMap[cid]
    }
    const syncCamRigGroup = () => {
      const isDir = isOrbitFullScreen() && showHelpersRef.current && !drawModeRef.current
      camRigGroup.visible = isDir
      const s = scRef.current
      const wantIds = isDir ? new Set((s.cameras || []).map(c => c.id)) : new Set()
      Object.keys(camRigMap).forEach(cid => { if (!wantIds.has(cid)) removeCamRigEntry(cid, camRigMap[cid]) })
      // 高度线与注视连线是非 camRigGroup 子级的独立对象，按 isDir 控制显隐
      if (!isDir) return
      const sel = selRef.current || {}
      const W = mount.clientWidth || 800, H = mount.clientHeight || 500
      const viewRect = el.getBoundingClientRect()
      const wrapEl = mount.parentElement
      const wrapRect = wrapEl ? wrapEl.getBoundingClientRect() : viewRect
      const offX = viewRect.left - wrapRect.left, offY = viewRect.top - wrapRect.top
      const projPt = (v3) => {
        const p = v3.clone().project(orbitCam)
        if (p.z > 1 || p.z < -1) return null
        return [offX + (p.x * 0.5 + 0.5) * viewRect.width, offY + (-p.y * 0.5 + 0.5) * viewRect.height]
      }
      ;(s.cameras || []).forEach(c => {
        let entry = camRigMap[c.id]
        if (!entry) entry = camRigMap[c.id] = makeCamRigEntry(c.id)
        const px = Number(c.pos?.[0]) || 0, py = Number(c.pos?.[1]) || 0, pz = Number(c.pos?.[2]) || 0
        const tx = Number(c.target?.[0]) || 0, ty = Number(c.target?.[1]) || 0, tz = Number(c.target?.[2]) || 0
        if (!entry.root.userData.dragging && !(tcDragging && tc.object === entry.root)) entry.root.position.set(px, py, pz)
        const camNow = entry.root.position
        if (!entry.targetGroup.userData.dragging && !(tcDragging && tc.object === entry.targetGroup)) entry.targetGroup.position.set(tx, ty, tz)
        const dirV = new THREE.Vector3(tx - camNow.x, ty - camNow.y, tz - camNow.z)
        if (dirV.lengthSq() > 1e-5) entry.frame.quaternion.setFromUnitVectors(_zAxis, dirV.normalize())
        // 高度虚线
        const hp = entry.hLine.geometry.attributes.position
        hp.setXYZ(0, camNow.x, camNow.y, camNow.z); hp.setXYZ(1, camNow.x, 0, camNow.z); hp.needsUpdate = true
        entry.hLine.computeLineDistances(); entry.hLine.visible = true
        entry.groundRing.position.set(camNow.x, 0.025, camNow.z); entry.groundRing.visible = true
        // 注视连线
        const tp = entry.tLine.geometry.attributes.position
        tp.setXYZ(0, camNow.x, camNow.y, camNow.z); tp.setXYZ(1, entry.targetGroup.position.x, entry.targetGroup.position.y, entry.targetGroup.position.z); tp.needsUpdate = true
        entry.tLine.computeLineDistances(); entry.tLine.visible = true
        const isSel = sel.kind === 'camera' && sel.id === c.id
        entry.lineMat.color.set(isSel ? 0xf2c94c : 0x9aa4b8)
        entry.lineMat.opacity = isSel ? 1 : 0.72
        entry.bodyMesh.material.color.set(isSel ? 0xf2c94c : 0x5b6478)
        // 名称与高度 DOM 标签
        const nameEl = camLabelElsRef.current && camLabelElsRef.current[c.id]
        if (nameEl) {
          const sp = projPt(new THREE.Vector3(camNow.x, camNow.y + 0.48, camNow.z))
          if (sp) { nameEl.style.display = ''; nameEl.style.transform = `translate(${sp[0]}px, ${sp[1]}px) translate(-50%, -50%)` } else nameEl.style.display = 'none'
        }
        const hEl = camHeightElsRef.current && camHeightElsRef.current[c.id]
        if (hEl) {
          const sp = projPt(new THREE.Vector3(camNow.x, camNow.y * 0.5, camNow.z))
          if (sp) { hEl.style.display = ''; hEl.textContent = camNow.y.toFixed(2) + 'm'; hEl.style.transform = `translate(${sp[0]}px, ${sp[1]}px) translate(12px, -50%)` } else hEl.style.display = 'none'
        }
      })
      // 隐藏已移除机位的残留 DOM（React 卸载会清理，此处兜底）
      if (camLabelElsRef.current) Object.keys(camLabelElsRef.current).forEach(cid => {
        if (!wantIds.has(cid)) { const n = camLabelElsRef.current[cid]; if (n) n.style.display = 'none'; const h = camHeightElsRef.current[cid]; if (h) h.style.display = 'none' }
      })
    }
    // 关闭机位线框时把高度线/圆环/注视线一并隐藏
    const hideAuxCamLines = () => {
      Object.keys(camRigMap).forEach(cid => {
        const e = camRigMap[cid]
        e.hLine.visible = false; e.groundRing.visible = false; e.tLine.visible = false; e.targetGroup.visible = false
      })
      Object.keys(camLabelElsRef.current || {}).forEach(cid => {
        const n = camLabelElsRef.current[cid]; if (n) n.style.display = 'none'
        const h = camHeightElsRef.current[cid]; if (h) h.style.display = 'none'
      })
    }

    // TransformControls 每帧同步挂载对象与模式（只在导演视角全屏挂载，杜绝相机射线错位）
    const updateGizmo = () => {
      const mode = transformModeRef.current
      if (tc.mode !== mode) { tc.setMode(mode); tc.setSpace(mode === 'translate' ? 'world' : 'local') }
      let target = null
      const sel = selRef.current
      const canShow = isOrbitFullScreen() && showHelpersRef.current && !drawModeRef.current
      if (canShow && sel) {
        if (sel.kind === 'object') {
          const sObj = (scRef.current.objects || []).find(o => o.id === sel.id)
          const og = objGroup.children.find(c => c.userData.oid === sel.id)
          if (og && sObj && !sObj.hidden && !sObj.locked) target = og
        } else if (sel.kind === 'camera') {
          const entry = camRigMap[sel.id]
          if (entry) target = sel.part === 'target' ? entry.targetGroup : entry.root
        }
      }
      if (!target) { if (tc.object) tc.detach(); return }
      if (tc.object !== target) tc.attach(target)
    }
    tc.addEventListener('dragging-changed', (e) => {
      tcDragging = !!e.value
      const obj = tc.object
      if (obj && obj.userData) obj.userData.tcBusy = tcDragging
      if (!e.value && obj) {
        obj.userData.tcBusy = false
        if (obj.userData.oid) {
          const oid = obj.userData.oid
          const nx = +obj.position.x.toFixed(2), ny = +obj.position.y.toFixed(2), nz = +obj.position.z.toFixed(2)
          let degY = Math.round(THREE.MathUtils.radToDeg(obj.rotation.y)) % 360
          let degX = Math.round(THREE.MathUtils.radToDeg(obj.rotation.x)), degZ = Math.round(THREE.MathUtils.radToDeg(obj.rotation.z))
          const ns = Math.max(0.25, Math.min(4, +obj.scale.x.toFixed(2)))
          update(s => ({ ...s, objects: (s.objects || []).map(o => o.id === oid ? { ...o, pos: [nx, ny, nz], rotY: degY, rotX: degX, rotZ: degZ, scale: ns } : o) }))
        } else if (obj.userData.camProxyId || obj.parent === camRigGroup) {
          const camId = obj.userData.camProxyId
          if (camId) {
            const np = [+obj.position.x.toFixed(2), +obj.position.y.toFixed(2), +obj.position.z.toFixed(2)]
            update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === camId ? { ...c, pos: np } : c) }))
          }
        } else {
          // targetGroup（无 camProxyId，通过遍历 camRigMap 找 id）
          Object.keys(camRigMap).forEach(cid => {
            if (camRigMap[cid].targetGroup === obj) {
              const nt = [+obj.position.x.toFixed(2), +obj.position.y.toFixed(2), +obj.position.z.toFixed(2)]
              update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === cid ? { ...c, target: nt } : c) }))
            } else if (camRigMap[cid].root === obj) {
              const np = [+obj.position.x.toFixed(2), +obj.position.y.toFixed(2), +obj.position.z.toFixed(2)]
              update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === cid ? { ...c, pos: np } : c) }))
            }
          })
        }
      }
    })

    const renderShot = (camDef, W, H) => {
      const prevPR = renderer.getPixelRatio()
      const prevSize = new THREE.Vector2(); renderer.getSize(prevSize)
      const outCam = new THREE.PerspectiveCamera(Number(camDef.fov) || 35, W / H, 0.05, 500)
      outCam.position.fromArray(camDef.pos || [5, 2.5, 6])
      outCam.lookAt(new THREE.Vector3().fromArray(camDef.target || [0, 1.1, 0]))
      if (outline) outline.visible = false
      const _tcH = tc.getHelper(); const _tcVis = _tcH.visible; _tcH.visible = false
      const _crVis = camRigGroup.visible; camRigGroup.visible = false
      const _pathVis = pathGroup.visible; pathGroup.visible = false
      const _auxVis = []; Object.keys(camRigMap).forEach(cid => { const e = camRigMap[cid]; _auxVis.push([e.hLine, e.hLine.visible], [e.groundRing, e.groundRing.visible], [e.tLine, e.tLine.visible], [e.targetGroup, e.targetGroup.visible]); e.hLine.visible = e.groundRing.visible = e.tLine.visible = e.targetGroup.visible = false })
      renderer.setPixelRatio(1); renderer.setSize(W, H, false)
      renderer.render(scene, outCam)
      const data = renderer.domElement.toDataURL('image/png')
      if (outline) outline.visible = true
      _tcH.visible = _tcVis; camRigGroup.visible = _crVis; pathGroup.visible = _pathVis
      _auxVis.forEach(([obj, vis]) => { obj.visible = vis })
      renderer.setPixelRatio(prevPR); renderer.setSize(prevSize.x, prevSize.y, false)
      return data
    }

    let expR = null
    const engine = {
      applyScene, applyShotCam, pixelRatio: () => renderer.getPixelRatio(),
      beginExportRender: (W, H) => {
        if (expR) engine.endExportRender()
        const prevPR = renderer.getPixelRatio(), prevSize = new THREE.Vector2(); renderer.getSize(prevSize)
        const _prevGrid = grid.visible, _prevBg = (scene.background && scene.background.isColor) ? scene.background.getHex() : null
        const _tcH = tc.getHelper(); _tcH.visible = false
        const _crVis = camRigGroup.visible; camRigGroup.visible = false
        const _pathVis = pathGroup.visible; pathGroup.visible = false
        if (outline) outline.visible = false
        const _auxVis = []; Object.keys(camRigMap).forEach(cid => { const e = camRigMap[cid]; _auxVis.push([e.hLine, e.hLine.visible], [e.groundRing, e.groundRing.visible], [e.tLine, e.tLine.visible], [e.targetGroup, e.targetGroup.visible]); e.hLine.visible = e.groundRing.visible = e.tLine.visible = e.targetGroup.visible = false })
        renderer.setPixelRatio(1); renderer.setSize(W, H, false)
        const offCv = document.createElement('canvas'); offCv.width = W; offCv.height = H
        expR = { prevPR, prevSize, _prevGrid, _prevBg, _tcH, _crVis, _pathVis, _auxVis, offCv, ctx: offCv.getContext('2d'), W, H, outCam: new THREE.PerspectiveCamera(35, W / H, 0.05, 500) }
      },
      stepExportRender: (camPose, charStates, tSec) => {
        if (!expR) return null
        if (clayState.on) {
          groundMat.color.set('#d8d8d8'); if (groundMat.emissive) groundMat.emissive.setHex(0x4a4a4a)
          ;[objGroup, fxGroup].forEach(g => g.traverse(m => { if (m.isMesh && m.material !== clayMat) { if (!m.userData._origMat) m.userData._origMat = m.material; m.material = clayMat } }))
        }
        const cs = charStates || {}
        const sNow = scRef.current
        ;(sNow.objects || []).forEach(o => {
          const og = objGroup.children.find(c => c.userData.oid === o.id)
          const st = cs[o.id]
          if (og && st) { og.position.set(st.pos[0], st.pos[1], st.pos[2]); og.rotation.y = (Number(st.rotY) || 0) * Math.PI / 180 }
          const hr = humanRigs[o.id]
          if (hr) {
            const ak = (st && st.anim) || o.anim || 'idle'
            if (isMocapAnim(ak)) {
              const ph = (st && st.animT !== undefined) ? st.animT : tSec
              const lt = resolveMocapLocalT(ak, ph, !!(st && st.segDur !== undefined), st && st.segDur || 0)
              applyMocapPose(hr, ak, lt, (r) => curlHumanFingersNatural(r.byName, /pistol|aim|sword|jab|cross/.test(ak) ? 0.84 : 0.14, true))
            } else animateHumanRig(hr, ak, tSec)
          }
        })
        grid.visible = !clayState.on && sNow.showGrid !== false
        if (scene.background && scene.background.isColor) scene.background.set(clayState.on ? '#e9e9ec' : (sNow.bg || '#171717'))
        updateD3Fx(fxGroup, sNow.fxEvents || [], tSec, {
          getCharPos: (cid) => { const og = objGroup.children.find(c => c.userData.oid === cid); return og ? [og.position.x, og.position.y, og.position.z] : null },
          getCharRot: (cid) => { const og = objGroup.children.find(c => c.userData.oid === cid); return og ? (og.rotation.y * 180) / Math.PI : 0 },
          clayOn: clayState.on,
        })
        const outCam = expR.outCam
        outCam.fov = Number(camPose.fov) || 35
        outCam.position.fromArray(camPose.pos || [5, 2.5, 6])
        outCam.lookAt(new THREE.Vector3().fromArray(camPose.target || [0, 1.1, 0]))
        outCam.updateProjectionMatrix(); outCam.updateMatrixWorld(true)
        renderer.render(scene, outCam)
        expR.ctx.drawImage(renderer.domElement, 0, 0, expR.W, expR.H)
        return expR.ctx.getImageData(0, 0, expR.W, expR.H).data
      },
      endExportRender: () => {
        if (!expR) return
        const e = expR; expR = null
        e._tcH.visible = true; camRigGroup.visible = e._crVis; pathGroup.visible = e._pathVis
        if (outline) outline.visible = true
        e._auxVis.forEach(([obj, vis]) => { obj.visible = vis })
        grid.visible = e._prevGrid
        if (scene.background && scene.background.isColor && e._prevBg !== null) scene.background.setHex(e._prevBg)
        renderer.setPixelRatio(e.prevPR); renderer.setSize(e.prevSize.x, e.prevSize.y, false)
        applyScene(scRef.current)
      },
      setSelection: (sr) => setOutline(sr && sr.kind === 'object' ? sr.id : null),
      focusObject: (oid, closeUp) => {
        const og = objGroup.children.find(c => c.userData.oid === oid)
        if (og) { orbit.target.set(og.position.x, 1.1, og.position.z); if (closeUp) orbit.dist = Math.max(3.2, Math.min(5.8, orbit.dist)) }
      },
      directorPose: orbitPose, pickCameraDef, renderShot, fxGroup, humanRigs, scene, renderer,
      clearPathPreview, getPathPoints: () => pathPtsArr.slice(),
      resetOrbitNear: (oid) => { const og = objGroup.children.find(c => c.userData.oid === oid); if (og) { orbit.target.set(og.position.x, 1.05, og.position.z); orbit.dist = 5.2 } },
      resetView: () => { orbit.target.set(0, 1.15, 0); orbit.dist = 9.5; orbit.az = 0.55; orbit.el = 0.32 },
      setOrbitFromCamera: (cam) => {
        if (!cam) return
        const t = new THREE.Vector3().fromArray(cam.target || [0, 1.1, 0])
        const p = new THREE.Vector3().fromArray(cam.pos || [5, 2.5, 6])
        const d = p.clone().sub(t); const dist = Math.max(1.5, d.length())
        orbit.target.copy(t); orbit.dist = dist
        orbit.el = Math.max(-0.15, Math.min(1.35, Math.asin(d.y / dist)))
        orbit.az = Math.atan2(d.x, d.z)
      },
      restartDynamic: () => { dynStart = performance.now() },
      setClayMode: (on) => {
        clayState.on = !!on
        groundMat.color.set(clayState.on ? '#d8d8d8' : (scRef.current.ground || '#242424'))
        if (groundMat.emissive) groundMat.emissive.setHex(clayState.on ? 0x4a4a4a : 0x000000)
        fxGroup.traverse(m => { if (m.isMesh) { if (clayState.on) { if (!m.userData._origMat) m.userData._origMat = m.material; m.material = clayMat } else if (m.userData._origMat) { m.material = m.userData._origMat; delete m.userData._origMat } } })
        objGroup.traverse(m => {
          if (m.isMesh) {
            if (clayState.on) {
              if (!m.userData._origMat) m.userData._origMat = m.material
              m.material = clayMat
            } else if (m.userData._origMat) {
              m.material = m.userData._origMat
              delete m.userData._origMat
            }
          }
        })
      },
      debugEvalAnim: (oid, t) => { const o = scRef.current.objects.find(x => x.id === oid); if (!o) return null; const tr = (d3GetTl(scRef.current).charTracks || {})[oid]; const st = d3EvalCharPose(o, tr, t); return st ? { anim: st.anim, pos: st.pos } : null },
    debugRenderTimelineThumb: (t, W, H, camIdx) => {
      const tl = d3GetTl(scRef.current)
      const cs = {}
      scRef.current.objects.forEach(o => {
        if (o.kind === 'character' || o.kind === 'model') {
          const st = d3EvalCharPose(o, (tl.charTracks || {})[o.id], t)
          cs[o.id] = st || { pos: o.pos || [0,0,0], rotY: Number(o.rotY)||0, anim: o.anim || 'idle', animT: 0 }
        }
      })
      let camPose = (scRef.current.cameras && scRef.current.cameras[0]) ? { pos: scRef.current.cameras[0].pos, target: scRef.current.cameras[0].target, fov: scRef.current.cameras[0].fov || 36 } : { pos: [0, 2.2, 8.5], target: [0, 1.2, 0], fov: 36 }
      const scSnap = { ...scRef.current, objects: scRef.current.objects.map(o => cs[o.id] ? { ...o, pos: cs[o.id].pos, rotY: cs[o.id].rotY, anim: cs[o.id].anim } : o) }
      if (camIdx !== undefined && camIdx !== null && (scRef.current.cameras || [])[camIdx]) {
        const c0 = scRef.current.cameras[camIdx]
        camPose = { pos: c0.pos, target: c0.target, fov: c0.fov || 35 }
      } else if ((tl.camMoves || []).length) {
        try {
          const mp = d3ComputeMovePose(scSnap, tl, t, d3ComputeCameraPose, cs)
          if (mp && mp.pos && mp.target) camPose = { pos: mp.pos, target: mp.target, fov: mp.fov || 35 }
        } catch (e) {}
      }
      return engine.renderPoseAt(camPose, cs, t, W || 480, H || 270, t, true)
    },
    debugObjPos: (oid) => { const og = objGroup.children.find(c => c.userData.oid === oid); return og ? [og.position.x, og.position.y, og.position.z] : null },
    debugAllObjPos: () => { const m = {}; objGroup.children.forEach(c => { if (c.userData.oid) m[c.userData.oid] = [c.position.x, c.position.y, c.position.z]; }); return m; },
    renderPoseAt: function renderPoseAt(camPose, charStates, animT, W, H, fxT, asCanvas) {
        const prevPR = renderer.getPixelRatio()
        const prevSize = new THREE.Vector2(); renderer.getSize(prevSize)
        const _prevGridVis = grid.visible
        const _prevBg = (scene.background && scene.background.isColor) ? scene.background.getHex() : null
        const cs = charStates || {}
        Object.keys(cs).forEach(oid => {
          const st = cs[oid]
          const og = objGroup.children.find(c => c.userData.oid === oid)
          if (og && st) { og.position.set(st.pos[0], st.pos[1], st.pos[2]); og.rotation.y = (Number(st.rotY) || 0) * Math.PI / 180; og.updateMatrixWorld(true) }
          const hr = humanRigs[oid]
          if (hr && st) {
            const ak = st.anim || 'idle'
            if (isMocapAnim(ak)) {
              const at = Number(st.animT !== undefined ? st.animT : animT) || 0
              const lt = resolveMocapLocalT(ak, at, st.segDur !== undefined, st.segDur || 0)
              applyMocapPose(hr, ak, lt, (r) => curlHumanFingersNatural(r.byName, /pistol|aim|sword|jab|cross/.test(ak) ? 0.84 : 0.14, true))
            } else animateHumanRig(hr, ak, animT || 0)
          }
        })
        grid.visible = !clayState.on && scRef.current.showGrid !== false
        if (scene.background && scene.background.isColor) scene.background.set(clayState.on ? '#e9e9ec' : (scRef.current.bg || '#171717'))
        if (camRigGroup) camRigGroup.visible = false
        updateD3Fx(fxGroup, scRef.current.fxEvents || [], fxT !== undefined ? fxT : (animT || 0), {
          getCharPos: (cid) => { const og = objGroup.children.find(c => c.userData.oid === cid); return og ? [og.position.x, og.position.y, og.position.z] : null },
          getCharRot: (cid) => { const og = objGroup.children.find(c => c.userData.oid === cid); return og ? (og.rotation.y * 180) / Math.PI : 0 },
          clayOn: clayState.on,
        })
        const outCam = new THREE.PerspectiveCamera(Number(camPose.fov) || 35, W / H, 0.05, 500)
        outCam.position.fromArray(camPose.pos || [5, 2.5, 6])
        outCam.lookAt(new THREE.Vector3().fromArray(camPose.target || [0, 1.1, 0]))
        if (outline) outline.visible = false
        const _tcH = tc.getHelper(); const _tcVis = _tcH.visible; _tcH.visible = false
        const _crVis = camRigGroup.visible; camRigGroup.visible = false
        const _pathVis = pathGroup.visible; pathGroup.visible = false
        const _auxVis = []; Object.keys(camRigMap).forEach(cid => { const e = camRigMap[cid]; _auxVis.push([e.hLine, e.hLine.visible], [e.groundRing, e.groundRing.visible], [e.tLine, e.tLine.visible], [e.targetGroup, e.targetGroup.visible]); e.hLine.visible = e.groundRing.visible = e.tLine.visible = e.targetGroup.visible = false })
        renderer.setPixelRatio(1); renderer.setSize(W, H, false)
        renderer.render(scene, outCam)
        let data
        if (asCanvas) {
          const off = renderPoseAt._offCv || (renderPoseAt._offCv = document.createElement('canvas'))
          if (off.width !== W || off.height !== H) { off.width = W; off.height = H }
          off.getContext('2d').drawImage(renderer.domElement, 0, 0, W, H)
          data = off
        } else {
          data = renderer.domElement.toDataURL('image/png')
        }
        if (outline) outline.visible = true
        _tcH.visible = _tcVis; camRigGroup.visible = _crVis; pathGroup.visible = _pathVis
        _auxVis.forEach(([obj, vis]) => { obj.visible = vis })
        renderer.setPixelRatio(prevPR); renderer.setSize(prevSize.x, prevSize.y, false)
        grid.visible = _prevGridVis
        if (scene.background && scene.background.isColor && _prevBg !== null) scene.background.setHex(_prevBg)
        applyScene(scRef.current)
        return data
      },
    }
    engineRef.current = engine
    window.__d3Engine = engine
    applyScene(scRef.current)
    engine.setSelection(selRef.current)

    return () => {
      cancelAnimationFrame(raf); clearInterval(keyLoop)
      el.removeEventListener('pointerdown', onDown); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp)
      el.removeEventListener('wheel', onWheel); window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp)
      el.removeEventListener('contextmenu', onContextMenuNative); el.removeEventListener('dblclick', onDblClick)
      try { tc.detach(); tc.dispose(); if (tc.getHelper() && tc.getHelper().parent) tc.getHelper().parent.remove(tc.getHelper()) } catch (e) {}
      Object.keys(camRigMap).forEach(cid => { try { removeCamRigEntry(cid, camRigMap[cid]) } catch (e) {} })
      renderer.dispose()
      if (el.parentElement) el.parentElement.removeChild(el)
      engineRef.current = null
    }
  }, [])

  useEffect(() => { const E = engineRef.current; if (E) E.applyScene(sc) }, [sc])
  useEffect(() => { const E = engineRef.current; if (E) E.setSelection(sel) }, [sel])
  useEffect(() => { if (mode === 'dynamic') { const E = engineRef.current; if (E) E.restartDynamic() } }, [mode])

  /* ---------------- 即梦参考交互：变换模式 / 右键菜单 / 动作面板 / 绘制轨迹 ---------------- */
  const [transformMode, setTransformMode] = useState('translate')
  const [tfMenuOpen, setTfMenuOpen] = useState(false)
  const [showHelpers, setShowHelpers] = useState(true)
  const [ctxMenu, setCtxMenu] = useState(null)
  const [renameBox, setRenameBox] = useState(null)
  const [actTab, setActTab] = useState('action')
  const [actQuery, setActQuery] = useState('')
  const [actScope, setActScope] = useState('all')
  const [favAnims, setFavAnims] = useState(() => { try { return JSON.parse(localStorage.getItem('d3_fav_anims') || 'null') || ['idle', 'walk', 'run', 'push', 'bow', 'slash', 'poseBack'] } catch (e) { return ['idle', 'walk', 'run', 'push', 'bow', 'slash'] } })
  const [drawMode, setDrawMode] = useState(false)
  const [drawSpeed, setDrawSpeed] = useState('walk')
  const [pathCount, setPathCount] = useState(0)
  const transformModeRef = useRef('translate')
  const showHelpersRef = useRef(true)
  const drawModeRef = useRef(false)
  const drawSpeedRef = useRef('walk')
  const ctxInfoRef = useRef(null)
  const setPathCountRef = useRef(null)
  const charTagElsRef = useRef({})
  const camLabelElsRef = useRef({})
  const camHeightElsRef = useRef({})
  const actPanelRef = useRef(null)
  const viewWrapRef = useRef(null)
  const finishDrawRef = useRef(null)
  setPathCountRef.current = setPathCount
  useEffect(() => { transformModeRef.current = transformMode }, [transformMode])

  const clipboardRef = useRef(null)
  const engineApi = () => engineRef.current

  // 动作卡片「我的」收藏切换
  const toggleFavAnim = (k) => setFavAnims(prev => prev.includes(k) ? prev.filter(x => x !== k) : [k, ...prev])
  // 记录最近使用到「我的」列表头部（不重复、最多保留 20 个常用）
  const chooseAnim = (k) => {
    patchSel({ anim: k })
    setFavAnims(prev => {
      const next = [k, ...prev.filter(x => x !== k)]
      return next.slice(0, 24)
    })
  }

  // 复制 / 粘贴 / 创建副本
  const copyObjectToClip = (oid) => {
    const o = curObjs.find(x => x.id === oid); if (!o) return
    const data = JSON.parse(JSON.stringify(o)); delete data.id
    clipboardRef.current = data
    try { sessionStorage.setItem('d3_clip_obj', JSON.stringify(data)) } catch (e) {}
    setStatus('已复制「' + (o.name || '对象') + '」，在画面右键选「粘贴到此处」或按 Ctrl+V')
  }
  const getClipData = () => {
    if (clipboardRef.current) return clipboardRef.current
    try { return JSON.parse(sessionStorage.getItem('d3_clip_obj') || 'null') } catch (e) { return null }
  }
  const pasteObjectAt = (groundPoint) => {
    const data = getClipData()
    if (!data) { setStatus('剪贴板里还没有对象，先复制或创建一个副本'); return }
    const baseName = String(data.name || '对象').replace(/\s*副本\s*\d*$/, '')
    const dupCount = curObjs.filter(x => String(x.name || '').indexOf(baseName + ' 副本') === 0).length
    const gp = groundPoint || [(Number(data.pos?.[0]) || 0) + 0.9, Number(data.pos?.[1]) || 0, (Number(data.pos?.[2]) || 0) + 0.9]
    const no = { ...JSON.parse(JSON.stringify(data)), id: uid('o'), name: dupCount >= 0 ? baseName + ' 副本' + (dupCount > 0 ? dupCount + 1 : '') : baseName, pos: [+Number(gp[0]).toFixed(2), Number(data.pos?.[1]) || 0, +Number(gp[2]).toFixed(2)] }
    update(s => ({ ...s, objects: [...(s.objects || []), no] }))
    setSel({ kind: 'object', id: no.id }); setTab('prop')
    setStatus('已粘贴「' + no.name + '」')
  }
  const duplicateObject = (oid) => {
    const o = curObjs.find(x => x.id === oid); if (!o) return
    const data = JSON.parse(JSON.stringify(o))
    const no = { ...data, id: uid('o'), name: String(o.name || '对象') + ' 副本', pos: [+(Number(o.pos?.[0]) + 0.85).toFixed(2), Number(o.pos?.[1]) || 0, +(Number(o.pos?.[2]) + 0.65).toFixed(2)] }
    update(s => ({ ...s, objects: [...(s.objects || []), no] }))
    setSel({ kind: 'object', id: no.id }); setTab('prop')
    setStatus('已创建副本「' + no.name + '」（向右前方偏移 0.8m，可直接拖走）')
  }
  const patchObjById = (oid, patch) => update(s => ({ ...s, objects: (s.objects || []).map(o => o.id === oid ? { ...o, ...patch } : o) }))
  const focusObjInScene = (oid) => {
    setView('director'); setMode('static'); setSplit(false)
    tlLiveRef.current = { ...tlLiveRef.current, camPreview: false }
    setTimeout(() => { const E = engineApi(); if (E && E.focusObject) E.focusObject(oid, true) }, 30)
  }
  const openActionPanelFor = (oid) => {
    setTab('prop'); setSel({ kind: 'object', id: oid }); setActTab('action')
    setTimeout(() => { if (actPanelRef.current) { try { actPanelRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }) } catch (e) { actPanelRef.current.scrollIntoView() } } }, 80)
  }

  // 右键菜单打开（按鼠标位置自适应上下左右防溢出）
  const handleViewContextMenu = (ev) => {
    ev.preventDefault()
    const wrap = viewWrapRef.current
    if (!wrap) return
    const rect = wrap.getBoundingClientRect()
    const info = ctxInfoRef.current || { x: ev.clientX, y: ev.clientY, oid: null, groundPoint: null }
    const cx = info.x - rect.left, cy = info.y - rect.top
    const mw = 216
    const mh = info.oid ? 378 : 250
    let left = cx + 4, top = cy + 4
    if (left + mw > rect.width - 8) left = Math.max(8, cx - mw - 4)
    if (top + mh > rect.height - 8) top = Math.max(8, cy - mh - 4)
    if (info.oid) {
      setSel({ kind: 'object', id: info.oid }); setTab('prop')
      setCtxMenu({ x: left, y: top, kind: 'object', oid: info.oid, groundPoint: info.groundPoint })
    } else {
      setCtxMenu({ x: left, y: top, kind: 'empty', groundPoint: info.groundPoint })
    }
    setTfMenuOpen(false)
  }
  useEffect(() => {
    if (!ctxMenu) return
    const close = (e) => { if (!e.target.closest || !e.target.closest('.d3x-ctx-menu')) setCtxMenu(null) }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [ctxMenu])

  // 绘制轨迹：开始 / 取消 / 生成关键帧
  const startDrawFor = (oid) => {
    const o = curObjs.find(x => x.id === oid) || curObjs.find(x => x.kind === 'character' || x.kind === 'model')
    if (!o) { setStatus('请先添加一个真人角色，再为它绘制移动轨迹'); setTab('scene'); return }
    if (view !== 'director') setView('director')
    setMode('static')
    setSel({ kind: 'object', id: o.id }); setTab('prop')
    setTransformMode('translate'); transformModeRef.current = 'translate'
    const E = engineApi(); if (E && E.clearPathPreview) E.clearPathPreview()
    setPathCount(0); setCtxMenu(null)
    drawModeRef.current = true; setDrawMode(true)
    setStatus('正在为「' + (o.name || '角色') + '」绘制移动轨迹：在地面单击添加路径点，双击地面或点「完成」结束')
  }
  const cancelDraw = () => {
    drawModeRef.current = false; setDrawMode(false); setPathCount(0)
    const E = engineApi(); if (E && E.clearPathPreview) E.clearPathPreview()
    setStatus('已取消绘制轨迹')
  }
  const commitDrawnPath = () => {
    if (!drawModeRef.current) return
    const E = engineApi()
    const pts = E && E.getPathPoints ? E.getPathPoints() : []
    if (pts.length < 2) { setStatus('轨迹至少需要 2 个路径点：请在地面单击起点和终点（双击地面会自动结束）'); return }
    const oid = sel && sel.kind === 'object' ? sel.id : (curObjs.find(x => x.kind === 'character' || x.kind === 'model') || {}).id
    const targetO = curObjs.find(x => x.id === oid)
    if (!targetO) { setStatus('未找到轨迹目标角色'); return }
    const t0 = Math.max(0, +Number(playT || 0).toFixed(2))
    const speedMps = drawSpeed === 'run' ? 3.2 : 1.25
    const times = [t0]
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2])
      const dt = Math.max(0.35, d / speedMps)
      times.push(Math.max(times[i - 1] + 0.2, +(times[i - 1] + dt).toFixed(2)))
    }
    const rots = pts.map((p, i) => {
      const n = pts[i + 1]
      if (!n) return 0
      let deg = Math.round(Math.atan2(n[0] - p[0], n[2] - p[2]) / D3_RAD)
      return ((deg % 360) + 360) % 360
    })
    for (let i = pts.length - 2; i >= 0; i--) { if (i === pts.length - 2 && !pts[i + 2]) rots[i + 1] = rots[i] }
    const tEnd = times[times.length - 1]
    const newDur = Math.min(60, Math.max(tlData.duration, Math.ceil(tEnd + 1)))
    const kfs = pts.map((p, i) => ({ id: uid('kf'), time: times[i], pos: [+p[0].toFixed(2), +p[1].toFixed(2), +p[2].toFixed(2)], rotY: rots[i], anim: drawSpeed }))
    const kept = (tlData.charTracks[oid] || []).filter(k => Number(k.time) < t0 - 0.05)
    const nextArr = [...kept, ...kfs].sort((a, b) => a.time - b.time)
    saveTl({ ...tlData, duration: newDur, charTracks: { ...tlData.charTracks, [oid]: nextArr } })
    setPlayT(+t0.toFixed(2)); setTlCharId(oid)
    tlLiveRef.current = { ...tlLiveRef.current, playing: false, preview: true, camPreview: false, t: +t0.toFixed(2) }
    setPlaying(false)
    if (!tlOpen) openTimeline(); else setTlOpen(true)
    drawModeRef.current = false; setDrawMode(false); setPathCount(0)
    if (E && E.clearPathPreview) E.clearPathPreview()
    setStatus('已为「' + (targetO.name || '角色') + '」排入 ' + kfs.length + ' 个轨迹关键帧（' + t0.toFixed(1) + 's ~ ' + tEnd.toFixed(1) + 's），点击时间轴「▶ 播放」查看沿轨迹' + (drawSpeed === 'run' ? '奔跑' : '行走') + '！')
  }
  finishDrawRef.current = commitDrawnPath

  // 重命名提交
  const submitRename = () => {
    if (!renameBox) return
    const nm = String(renameBox.value || '').trim()
    if (nm && renameBox.id) patchObjById(renameBox.id, { name: nm })
    setRenameBox(null)
  }
  // 本地关键词匹配动作（供动作面板底部「Agent生成」实用动作推荐）
  const smartPickAction = (desc) => {
    const map = [
      ['slash', ['劈', '砍', '挥剑', '拔剑', '斩']], ['push', ['推掌', '双掌', '掌击', '推击']], ['parry', ['格挡', '防御', '挡住', '招架']],
      ['bow', ['抱拳', '行礼', '作揖', '拱手']], ['point', ['剑指', '指着', '指向前', '怒指']], ['throw', ['投掷', '抛出', '扔', '甩出']],
      ['kneel', ['跪', '单膝', '领命']], ['crouch', ['蹲', '马步', '蓄势', '蓄力']], ['dodge', ['闪', '躲', '避让', '侧身躲']],
      ['fall', ['倒地', '躺下', '平躺', '倒下', '昏迷']], ['walk', ['走', '踱步', '漫步']], ['run', ['跑', '追', '冲刺']], ['punch', ['出拳', '打拳', '挥拳']],
      ['kick', ['踢', '踹', '腿法']], ['fly', ['飞', '御剑', '腾空', '飘']], ['jump', ['跳', '跃起', '起跳', '纵身']], ['wave', ['挥手', '招手', '告别']],
      ['arms', ['举手', '投降', '举手']], ['sit', ['坐', '休息']], ['poseCross', ['抱臂', '双臂交叉']], ['poseAkimb', ['叉腰', '掐腰']],
      ['poseBack', ['负手', '背手', '双手背后']], ['poseChin', ['思考', '托腮', '沉思']], ['poseBowHi', ['鞠躬', '弯腰行礼']], ['poseMedit', ['打坐', '冥想', '修炼', '盘腿']],
    ]
    for (const [key, words] of map) { for (const w of words) if (desc.includes(w)) return key }
    return null
  }
  const [agentActOpen, setAgentActOpen] = useState(false)
  const [agentActText, setAgentActText] = useState('')
  const runAgentAct = () => {
    const txt = String(agentActText || '').trim()
    const hit = txt ? smartPickAction(txt) : null
    const keysPool = ['push', 'slash', 'bow', 'point', 'idle']
    const k = hit || keysPool[Math.floor(Math.random() * keysPool.length)]
    patchSel({ anim: k })
    setActTab(D3_STATIC_POSES.some(x => x.key === k) ? 'pose' : 'action')
    setAgentActOpen(false)
    const found = [...D3_ACTION_CARD_LIST, ...D3_POSE_CARD_LIST].find(x => x.key === k)
    setStatus('已应用「' + (found ? found.label : k) + '」到 ' + (selObj ? selObj.name : '角色') + (hit ? '（根据你的描述匹配）' : '（可直接再描述想做的动作，如：挥剑劈砍、抱拳行礼、盘腿打坐）'))
  }

  // 快捷键（Delete / Ctrl+C / Ctrl+V / Ctrl+D / F / H / L / F2 / Esc）— 带输入框保护
  useEffect(() => {
    const onKey = (ev) => {
      const t = ev.target
      if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return
      const k = ev.key.toLowerCase()
      if (k === 'escape') {
        if (drawModeRef.current) { cancelDraw(); return }
        if (ctxMenu) { setCtxMenu(null); return }
        if (renameBox) { setRenameBox(null); return }
        if (tfMenuOpen) { setTfMenuOpen(false); return }
        return
      }
      if (k === 'delete' || k === 'backspace') { if (sel) { ev.preventDefault(); delSel(); setCtxMenu(null) } return }
      if ((ev.ctrlKey || ev.metaKey) && k === 'c') {
        if (sel && sel.kind === 'object') { ev.preventDefault(); copyObjectToClip(sel.id) }
        return
      }
      if ((ev.ctrlKey || ev.metaKey) && k === 'v') {
        ev.preventDefault()
        const gp = ctxMenu && ctxMenu.groundPoint ? ctxMenu.groundPoint : null
        pasteObjectAt(gp); setCtxMenu(null); return
      }
      if ((ev.ctrlKey || ev.metaKey) && k === 'd') {
        if (sel && sel.kind === 'object') { ev.preventDefault(); duplicateObject(sel.id) }
        return
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return
      if (k === 'f' && sel) {
        ev.preventDefault()
        if (sel.kind === 'object') focusObjInScene(sel.id)
        else { setView('director'); const E = engineApi(); if (E && E.setOrbitFromCamera) { const c = curCams.find(x => x.id === sel.id); if (c) E.setOrbitFromCamera(c) } }
      } else if (k === 'h' && sel && sel.kind === 'object') {
        ev.preventDefault()
        const o = curObjs.find(x => x.id === sel.id)
        if (o) { patchObjById(o.id, { hidden: !o.hidden }); setStatus(o.hidden ? '已恢复显示「' + o.name + '」' : '已隐藏「' + o.name + '」（再按 H 或点左下角胶囊恢复显示）') }
      } else if (k === 'l' && sel && sel.kind === 'object') {
        ev.preventDefault()
        const o = curObjs.find(x => x.id === sel.id)
        if (o) { patchObjById(o.id, { locked: !o.locked }); setStatus(o.locked ? '已解锁「' + o.name + '」' : '已锁定「' + o.name + '」（防止误拖动，再按 L 解锁）') }
      } else if (k === 'f2' && sel && sel.kind === 'object') {
        ev.preventDefault()
        const o = curObjs.find(x => x.id === sel.id)
        if (o && viewWrapRef.current) {
          const w = viewWrapRef.current.clientWidth || 800
          setRenameBox({ x: Math.max(16, Math.round(w * 0.5 - 125)), y: 64, value: o.name || '', id: o.id })
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel, sc, ctxMenu, drawMode, renameBox, tfMenuOpen, view])


  useEffect(() => { showHelpersRef.current = showHelpers }, [showHelpers])
  useEffect(() => { drawModeRef.current = drawMode }, [drawMode])
  useEffect(() => { drawSpeedRef.current = drawSpeed }, [drawSpeed])
  useEffect(() => { try { localStorage.setItem('d3_fav_anims', JSON.stringify(favAnims)) } catch (e) {} }, [favAnims])

  /* ---------------- 场景编辑操作 ---------------- */
  const curCams = sc.cameras || []
  const curObjs = sc.objects || []
  const activeCamId = view !== 'director' ? view : (curCams[0] ? curCams[0].id : '')
  const defaultCamPos = () => { const E = engineRef.current; const p = E ? E.directorPose() : { pos: [5, 2.6, 6], target: [0, 1.1, 0] }; return p }

  const addHumanObject = (presetKey, posOverride) => {
    const p = humanPresetByKey(presetKey) || HUMAN_MODEL_PRESETS[curObjs.filter(x => x.kind === 'character').length % HUMAN_MODEL_PRESETS.length]
    const n = curObjs.length
    const cnt = curObjs.filter(x => x.kind === 'character' && (x.humanKey === p.key || x.modelUrl === p.url)).length
    const pos = posOverride || [Math.round(((n % 5) - 2) * 1.4 * 10) / 10, 0, 0]
    const o = { id: uid('o'), kind: 'character', model: '', name: cnt > 0 ? p.label + ' ' + (cnt + 1) : p.label, pos, rotY: 0, scale: 1, color: p.color, anim: 'idle', modelUrl: p.url, humanKey: p.key }
    update(s => ({ ...s, objects: [...(s.objects || []), o] }))
    setSel({ kind: 'object', id: o.id }); setTab('prop')
    setStatus('已添加真人角色「' + p.label + '」：真实五官带骨骼，右侧可换动作与形象')
  }
  const addHumanPair = () => {
    const n = curObjs.filter(x => x.kind === 'character').length
    const bx = Math.round(((n % 4) - 1.5) * 1.8 * 10) / 10
    const a = { id: uid('o'), kind: 'character', model: '', name: '男主 ' + (n + 1), pos: [bx - 0.55, 0, 0], rotY: 0, scale: 1, color: '#6c8cff', anim: 'idle', modelUrl: HUMAN_MODEL_PRESETS[0].url, humanKey: HUMAN_MODEL_PRESETS[0].key }
    const b = { id: uid('o'), kind: 'character', model: '', name: '女主 ' + (n + 2), pos: [bx + 0.55, 0, 0], rotY: 0, scale: 1, color: '#ff6b7a', anim: 'idle', modelUrl: HUMAN_MODEL_PRESETS[1].url, humanKey: HUMAN_MODEL_PRESETS[1].key }
    update(s => ({ ...s, objects: [...(s.objects || []), a, b] }))
    setSel(null); setTab('obj')
    setStatus('已添加一对真人男女主（西装男主 + 红衣女主），点选任一角色可换形象与动作')
  }
  const addObject = (kind, model) => {
    const d = defaultCamPos()
    const n = curObjs.length
    if (kind === 'character' && model !== 'capsule') { addHumanObject(null); return }
    const propLb = (PROP_MODELS.find(p => p[0] === model) || ['', '道具'])[1]
    const o = { id: uid('o'), kind, model: model === 'capsule' ? '' : (model || ''), name: kind === 'character' ? '几何小人 ' + (curObjs.filter(x => x.kind === 'character' && !x.modelUrl).length + 1) : (kind === 'billboard' ? '图片 ' + (curObjs.filter(x => x.kind === 'billboard').length + 1) : propLb + ' ' + (curObjs.filter(x => x.kind === 'prop' && x.model === model).length + 1)), pos: [Math.round(((n % 5) - 2) * 1.4 * 10) / 10, 0, 0], rotY: 0, scale: 1, color: kind === 'character' ? '#8f9bb3' : '#9aa4b2' }
    update(s => ({ ...s, objects: [...(s.objects || []), o] }))
    setSel({ kind: 'object', id: o.id }); setTab('prop')
    setStatus('已添加' + o.name)
  }
  const addBillboard = (src) => {
    const n = curObjs.length
    const o = { id: uid('o'), kind: 'billboard', name: src.name || ('图片 ' + (curObjs.filter(x => x.kind === 'billboard').length + 1)), pos: [Math.round(((n % 5) - 2) * 1.4 * 10) / 10, 0, 0], rotY: 0, scale: 1, image: src.url }
    update(s => ({ ...s, objects: [...(s.objects || []), o] }))
    setSel({ kind: 'object', id: o.id }); setTab('prop'); setSrcOpen(false)
    setStatus('已添加图片立牌：' + o.name)
  }
  const addModel = (src) => {
    const n = curObjs.length
    const o = { id: uid('o'), kind: 'model', name: src.name || ('模型 ' + (curObjs.filter(x => x.kind === 'model').length + 1)), modelUrl: src.url, pos: [Math.round(((n % 5) - 2) * 1.6 * 10) / 10, 0, 0], rotY: 0, scale: 1, anim: '' }
    update(s => ({ ...s, objects: [...(s.objects || []), o] }))
    setSel({ kind: 'object', id: o.id }); setTab('prop'); setModelsOpen(false)
    setStatus('已加载模型：' + o.name)
  }
  const uploadModel = async (f) => {
    if (!f) return
    setBusy(true); setStatus('正在上传模型 ' + f.name + '…')
    try {
      const fd = new FormData(); fd.append('file', f)
      const r = await fetch('/api/uploads/model', { method: 'POST', body: fd })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.detail || ('HTTP ' + r.status))
      const rec = { url: j.url, name: j.name || f.name.replace(/\.[^.]+$/, ''), at: Date.now() }
      const list = [rec, ...recentModels.filter(x => x.url !== rec.url)].slice(0, 8)
      setRecentModels(list)
      try { localStorage.setItem('aistudio_d3_models', JSON.stringify(list)) } catch (e) {}
      addModel(rec)
    } catch (e) { setStatus('模型上传失败：' + (e.message || e)) }
    setBusy(false)
  }
  const dupSel = () => {
    if (!sel) return
    if (sel.kind === 'object') {
      const o = curObjs.find(x => x.id === sel.id); if (!o) return
      const c = { ...o, id: uid('o'), name: (o.name || '对象') + ' 副本', pos: [+((Number(o.pos?.[0]) || 0) + 1.2).toFixed(1), Number(o.pos?.[1]) || 0, Number(o.pos?.[2]) || 0] }
      update(s => ({ ...s, objects: [...(s.objects || []), c] }))
      setSel({ kind: 'object', id: c.id }); setTab('prop')
      setStatus('已复制：' + c.name)
    } else if (sel.kind === 'camera') {
      const c = curCams.find(x => x.id === sel.id); if (!c) return
      const nc = { ...c, id: uid('c'), name: '机位 ' + (curCams.length + 1), pos: [+((Number(c.pos?.[0]) || 0) + 1.2).toFixed(2), c.pos?.[1] || 2.4, c.pos?.[2] || 4.5] }
      update(s => ({ ...s, cameras: [...(s.cameras || []), nc] }))
      setSel({ kind: 'camera', id: nc.id }); setView(nc.id); setTab('prop')
      setStatus('已复制：' + nc.name)
    }
  }
  const applyTemplate = (key) => {
    let tplCharSeq = 0
    const mk = (kind, model, x, z, extra) => { const ex = { ...(extra || {}) }; if (kind === 'character' && !ex.modelUrl) { const hp = humanPresetByKey(ex.humanKey) || HUMAN_MODEL_PRESETS[tplCharSeq % HUMAN_MODEL_PRESETS.length]; tplCharSeq++; ex.modelUrl = hp.url; ex.humanKey = hp.key; if (!ex.color || ex.color === '#8f9bb3') ex.color = hp.color } return { id: uid('o'), kind, model: model || '', name: ex.name || (kind === 'character' ? '角色' : '道具'), pos: [x, 0, z], rotY: 0, scale: 1, color: kind === 'character' ? '#8f9bb3' : '#9aa4b2', ...ex } }
    const cam = (name, pos, target, fov) => ({ id: uid('c'), name, pos, target, fov: fov || 35 })
    let env = 'studio', objects = [], cameras = [], extra = {}, label = ''
    if (key === 'portrait') {
      label = '影棚人像'
      objects = [mk('character', '', 0, 0, { name: '主角', humanKey: 'm_suit', anim: 'wave' })]
      cameras = [cam('机位 1', [3.8, 1.6, 4.6], [0, 1.25, 0], 32), cam('机位 2', [1.7, 1.55, 2.5], [0, 1.45, 0], 24), cam('机位 3', [-5.4, 2.8, 6.4], [0, 1.1, 0], 40)]
    } else if (key === 'rain') {
      label = '雨夜街头'; env = 'night'
      extra = { bg: '#070b16', ground: '#10131c', fill: { color: '#3d4a7a', intensity: 1.2 }, rim: { color: '#ff9d5c', intensity: 2.0 } }
      objects = [
        mk('character', '', -0.8, 0.4, { name: '男主', humanKey: 'm_jacket', rotY: 80 }), mk('character', '', 0.8, 0.4, { name: '女主', humanKey: 'f_wine', rotY: -80 }),
        mk('prop', 'lamp', -2.8, -1.4, { name: '路灯 1' }), mk('prop', 'lamp', 2.8, -1.4, { name: '路灯 2' }),
        mk('prop', 'building', -3.6, -4.2, { name: '建筑 1', color: '#2b3242' }), mk('prop', 'building', 0.2, -5.2, { name: '建筑 2', color: '#242a38' }), mk('prop', 'building', 4.0, -4.2, { name: '建筑 3', color: '#2b3242' }),
      ]
      cameras = [cam('机位 1', [4.8, 2.2, 5.6], [0, 1.1, 0]), cam('机位 2', [-4.4, 1.6, 4.4], [0, 1.1, 0]), cam('机位 3', [0, 4.8, 8.6], [0, 1.0, -0.4], 32)]
    } else if (key === 'forest') {
      label = '森林空地'; env = 'day'
      objects = [
        mk('character', '', 0, 0.2, { name: '主角', humanKey: 'f_white_pony', anim: 'walk' }),
        mk('prop', 'tree', -2.4, -1.2, { name: '树 1', scale: 1.25 }), mk('prop', 'tree', 2.2, -1.6, { name: '树 2', scale: 1.1 }),
        mk('prop', 'tree', -1.4, -3.4, { name: '树 3', scale: 1.4 }), mk('prop', 'tree', 3.4, -3.6, { name: '树 4', scale: 1.3 }),
        mk('prop', 'rock', 1.4, 0.8, { name: '岩石 1' }),
      ]
      cameras = [cam('机位 1', [4.4, 1.9, 5.4], [0, 1.15, 0], 35), cam('机位 2', [-3.8, 1.4, 4.2], [0, 1.15, 0], 35)]
    } else if (key === 'interior') {
      label = '室内对话'; env = 'studio'
      extra = { bg: '#241f1c', ground: '#3a2f26', groundOpacity: 70 }
      objects = [
        mk('prop', 'table', 0, 0, { name: '桌子' }),
        mk('character', '', -1.1, 0.7, { name: '男主', humanKey: 'm_suit', rotY: 180, anim: 'sit' }), mk('character', '', 1.1, 0.7, { name: '女主', humanKey: 'f_commute', rotY: 180, anim: 'sit' }),
        mk('prop', 'chair', -1.1, 0.05, { name: '椅子 1' }), mk('prop', 'chair', 1.1, 0.05, { name: '椅子 2' }),
        mk('prop', 'door', 0, -3.6, { name: '门' }),
      ]
      cameras = [cam('机位 1', [3.6, 1.7, 4.4], [0, 1.0, 0.2], 35), cam('机位 2', [-3.2, 1.5, 3.8], [0, 1.0, 0.2], 35)]
    }
    const p = D3_ENV_PRESETS[env]
    const next = { ...sc, env, bg: p.bg, ground: p.ground, key: { ...(sc.key || {}), color: p.key, intensity: p.keyI, az: p.keyAz, el: p.keyEl, castShadow: true }, fill: { color: p.fill, intensity: p.fillI }, rim: { color: p.rim, intensity: p.rimI }, objects, cameras, activeCam: cameras[0] ? cameras[0].id : 'c1', ...extra }
    update(next)
    setView('director'); setSel(null); setTplOpen(false); setTab('obj')
    setStatus('已套用场景模板：' + label + '（' + objects.length + ' 对象 · ' + cameras.length + ' 机位）')
  }
  const addCamera = (fromView) => {
    const d = defaultCamPos()
    const cams = curCams
    const c = { id: uid('c'), name: '机位 ' + (cams.length + 1), pos: (fromView || d).pos.map(v => +Number(v).toFixed(2)), target: (fromView || d).target.map(v => +Number(v).toFixed(2)), fov: 35 }
    update(s => ({ ...s, cameras: [...(s.cameras || []), c] }))
    setView(c.id); setSel({ kind: 'camera', id: c.id }); setTab('prop')
    setStatus('已添加 ' + c.name + '（当前导演视角机位）')
  }
  const delSel = () => {
    if (!sel) return
    if (sel.kind === 'object') { update(s => ({ ...s, objects: (s.objects || []).filter(o => o.id !== sel.id) })); setSel(null) }
    else if (curCams.length > 1) {
      const rest = curCams.filter(c => c.id !== sel.id)
      update(s => ({ ...s, cameras: rest, activeCam: rest[0].id }))
      if (view === sel.id) setView('director')
      setSel(null)
    } else setStatus('至少保留一个机位')
  }
  const patchSel = (patch) => {
    if (!sel) return
    const keys = Object.keys(patch || {})
    const mergeable = keys.length > 0 && keys.every(k => ['rotY', 'scale', 'fov', 'color', 'name'].includes(k))
    if (sel.kind === 'object') update(s => ({ ...s, objects: (s.objects || []).map(o => o.id === sel.id ? { ...o, ...patch } : o) }), mergeable)
    else update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === sel.id ? { ...c, ...patch } : c) }), mergeable)
  }
  const patchPos = (idx, v) => {
    const cur = sel.kind === 'object' ? (curObjs.find(o => o.id === sel.id) || {}) : (curCams.find(c => c.id === sel.id) || {})
    const arr = [...(cur.pos || [0, 0, 0])]; arr[idx] = v
    patchSel({ pos: arr })
  }
  const patchTarget = (idx, v) => {
    const cur = curCams.find(c => c.id === sel.id) || {}
    const arr = [...(cur.target || [0, 1.1, 0])]; arr[idx] = v
    patchSel({ target: arr })
  }
  const applyPreset = (k) => {
    const p = D3_ENV_PRESETS[k]; if (!p) return
    update(s => ({ ...s, env: k, bg: p.bg, ground: p.ground, key: { ...(s.key || {}), color: p.key, intensity: p.keyI, az: p.keyAz, el: p.keyEl, castShadow: true }, fill: { color: p.fill, intensity: p.fillI }, rim: { color: p.rim, intensity: p.rimI } }))
  }

  /* ---------------- 输出镜头到画布（支持一键生成带参考图连线的视频镜头节点） ---------------- */
  const outSize = () => aspect === '9:16' ? [720, 1280] : aspect === '1:1' ? [1024, 1024] : [1280, 720]
  const doOutput = async (opts = {}) => {
    const E = engineRef.current
    if (!E || busy) return
    setBusy(true)
    try {
      const [W, H] = outSize()
      const cams = curCams.length ? curCams : [{ id: 'c1', name: '机位 1', pos: E.directorPose().pos, target: E.directorPose().target, fov: 42 }]
      let defs = []
      if (opts.allCams || mode === 'dynamic') defs = cams.map(c => ({ ...c }))
      else {
        const want = view !== 'director' ? (cams.find(c => c.id === view) || cams[0]) : (sel && sel.kind === 'camera' ? (cams.find(c => c.id === sel.id) || cams[0]) : cams[0])
        defs = [{ ...want }]
      }
      let ok = 0
      for (let i = 0; i < defs.length; i++) {
        const d = defs[i]
        const info = d3AnalyzeShot(scRef.current, d, aspect, scRef.current.stylePrompt || '')
        const data = E.renderShot(d, W, H)
        ok += 1
        if (onOutput) await onOutput(data, {
          name: d.name || ('镜头 ' + (i + 1)), camId: d.id, aspect,
          prompt: info.en, promptZh: info.zh,
          createShotNode: !onlyImage, batchIndex: i,
        })
        await new Promise(r => setTimeout(r, 150))
      }
      setStatus('已输出 ' + ok + ' 个' + (onlyImage ? '构图参考图' : '镜头到画布（含参考图与提示词镜头节点）') + '，关闭导演台即可在画布上点「生成」')
    } catch (e) { setStatus('输出失败：' + (e.message || e)) }
    setBusy(false)
  }

  /* ---------------- Agent 一句话搭景（大白话识别：场景、人物关系、景别与机位角度） ---------------- */
  const runAgent = () => {
    const txt = agent.trim()
    if (!txt) return
    if (/清空|重置场景|全部删除/.test(txt)) {
      update(s => ({ ...s, objects: [], cameras: [{ id: 'c1', name: '机位 1', pos: [3.8, 1.8, 5.2], target: [0, 1.1, 0], fov: 35 }], activeCam: 'c1' }))
      setView('director'); setSel(null); setAgent(''); setStatus('已清空场景（可点顶部「撤销」恢复）'); return
    }
    const CN_NUM = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6 }
    const toNum = (s) => { if (!s) return 0; if (/\d/.test(s)) return Number(s); let n = 0; for (const ch of String(s)) if (CN_NUM[ch]) n = n * 10 + CN_NUM[ch]; return n }
    const numMatch = txt.match(/([一二两三四五六\d]+)\s*(个|名|位)?\s*(角色|人物|人|模特|演员|人偶)/)
    let nChar = /角色|人物|人|模特|演员|剑客|少女|少年|侠|兵|主角|两人|二人|双人|三人/.test(txt) ? Math.max(1, Math.min(6, toNum(numMatch && numMatch[1]) || (/两人|二人|双人/.test(txt) ? 2 : /三人/.test(txt) ? 3 : 1))) : 0
    const isFaceToFace = /面对面|对峙|对视|吵架|谈判|交锋|面对彼此/.test(txt)
    const isSideBySide = /并肩|并排|站一起|一起站|同一方向/.test(txt)
    if (isFaceToFace && nChar < 2) nChar = 2

    let env = sc.env
    if (/夜景|夜晚|夜里|雨夜|晚上|黑夜/.test(txt)) env = 'night'
    else if (/白天|日景|阳光|晴天|清晨|正午/.test(txt)) env = 'day'
    else if (/纯黑|黑底/.test(txt)) env = 'black'
    else if (/影棚|纯白棚/.test(txt)) env = 'studio'
    const p = D3_ENV_PRESETS[env]
    const objs = [...(sc.objects || [])]
    const added = []

    // 场景道具自动布置
    const propSpecs = [
      [/树|森林|树林|公园|竹林/, 'tree', '树', 3],
      [/桌子|桌|餐桌|会议桌|书桌/, 'table', '桌子', 1],
      [/椅子|座椅/, 'chair', '椅子', 2],
      [/沙发/, 'sofa', '沙发', 1],
      [/床/, 'bed', '床', 1],
      [/门|门口|门框/, 'door', '门', 1],
      [/汽车|轿车|车/, 'car', '汽车', 1],
      [/路灯/, 'lamp', '路灯', 2],
      [/建筑|楼|高楼|街/, 'building', '建筑', 3],
      [/围墙|墙/, 'fence', '围墙', 2],
      [/柱子|圆柱/, 'pillar', '圆柱', 2],
    ]
    propSpecs.forEach(([re, model, nm, cnt]) => {
      if (!re.test(txt)) return
      for (let k = 0; k < cnt; k++) {
        const idx = objs.filter(x => x.kind === 'prop' && x.model === model).length
        const sideOff = ((idx % 3) - 1) * 2.6
        const backZ = model === 'building' ? -5.5 - (idx % 2) * 2 : model === 'lamp' ? -1.5 - idx * 1.2 : (model === 'tree' ? -2.2 - (idx % 3) * 1.4 : -1.2)
        const px = model === 'tree' ? (idx % 2 ? 2.6 : -2.6) + sideOff * 0.4 : model === 'lamp' ? (idx % 2 ? 3.2 : -3.2) : (model === 'chair' ? (idx % 2 ? 0.8 : -0.8) : sideOff)
        const pos = [+px.toFixed(1), 0, +backZ.toFixed(1)]
        if (model === 'table') pos[2] = 0
        const o = { id: uid('o'), kind: 'prop', model, name: nm + ' ' + (idx + 1), pos, rotY: model === 'chair' && px > 0 ? -25 : model === 'chair' ? 25 : 0, scale: 1, color: model === 'tree' ? '#2f7d4d' : model === 'building' ? '#343b4d' : '#9aa4b2' }
        objs.push(o); added.push(o.name)
      }
    })

    // 角色数量与关系站位
    const curChars = objs.filter(x => x.kind === 'character')
    if (nChar > curChars.length) {
      const femaleOnly = /少女|女孩|女生|女人|女主|女侠|姑娘|她/.test(txt) && !/男/.test(txt)
      for (let i = curChars.length; i < nChar; i++) {
        const hp = femaleOnly ? HUMAN_FEMALE_PRESETS[(i - curChars.length) % HUMAN_FEMALE_PRESETS.length] : HUMAN_MODEL_PRESETS[i % HUMAN_MODEL_PRESETS.length]
        const o = { id: uid('o'), kind: 'character', name: '角色 ' + (i + 1), pos: [(i - (nChar - 1) / 2) * 1.2, 0, 0], rotY: 0, scale: 1, color: D3_CHAR_COLORS[i % D3_CHAR_COLORS.length][0], anim: 'idle', modelUrl: hp.url, humanKey: hp.key }
        objs.push(o); added.push(o.name + '(' + hp.label + ')')
      }
    }
    const nowChars = objs.filter(x => x.kind === 'character')
    if (nowChars.length >= 2 && isFaceToFace) {
      const a = nowChars[0], b = nowChars[1]
      const setP = (o, x, z, ry) => { o.pos = [x, 0, z]; o.rotY = ry }
      setP(a, -1.1, 0, 90)   // 面向 +X（朝右侧对方）
      setP(b, 1.1, 0, -90)   // 面向 -X（朝左侧对方）
      added.push('两人面对面站位')
    } else if (nowChars.length >= 2 && isSideBySide) {
      nowChars.forEach((o, i) => { o.pos = [(i - (nowChars.length - 1) / 2) * 1.1, 0, 0]; o.rotY = 0 })
      added.push('并肩站位')
    }

    // 景别与机位词识别
    let sizeKey = ''
    if (/大特写|脸部特写/.test(txt)) sizeKey = 'cu'
    else if (/特写/.test(txt)) sizeKey = 'cu'
    else if (/近景|胸像/.test(txt)) sizeKey = 'mcu'
    else if (/中景|半身/.test(txt)) sizeKey = 'ms'
    else if (/全景|全身/.test(txt)) sizeKey = 'fs'
    else if (/大远景/.test(txt)) sizeKey = 'ews'
    else if (/远景/.test(txt)) sizeKey = 'ws'
    let angleKey = ''
    if (/过肩|越肩|肩膀后/.test(txt)) angleKey = 'ots'
    else if (/俯拍|俯视|鸟瞰|上帝视角/.test(txt)) angleKey = 'over'
    else if (/仰拍|仰视|低机位/.test(txt)) angleKey = 'low'
    else if (/背面|背影|背侧/.test(txt)) angleKey = 'back34'
    else if (/侧面|侧拍|侧脸/.test(txt)) angleKey = 'side'
    else if (/侧前|45度|四分之三/.test(txt)) angleKey = 'quarter'
    else if (/正面|正脸/.test(txt)) angleKey = 'front'
    const wantCam = !!(sizeKey || angleKey || /机位|镜头|运镜|环绕|正反打/.test(txt))
    let cams = [...curCams]
    let targetCamId = null
    if (wantCam) {
      const sk = sizeKey || 'ms'
      const ak = angleKey || (isFaceToFace ? 'ots' : 'quarter')
      const pose = d3ComputeCameraPose({ ...sc, objects: objs }, cams[0] || { fov: 35 }, { sizeKey: sk, angleKey: ak, subjectId: '' })
      const szLabel = (D3_SHOT_SIZES.find(x => x[0] === sk) || [])[1] || '中景'
      const anLabel = (D3_ANGLE_PRESETS.find(x => x[0] === ak) || [])[1] || '正面'
      const nc = { id: uid('c'), name: anLabel + szLabel, ...pose }
      if (cams.length === 1 && cams[0].name === '机位 1' && !curObjs.length && !objs.some(o => false)) {
        // 场景原本只有初始默认机位且无旧对象：直接升级默认机位，避免多出废机位
        nc.id = cams[0].id
        cams = [nc]
      } else cams = [...cams, nc]
      targetCamId = nc.id
      added.push('镜头「' + nc.name + '」')
      if (/多机位|正反打/.test(txt)) {
        const nc2 = { id: uid('c'), name: '反打 · 中景', ...d3ComputeCameraPose({ ...sc, objects: objs }, { fov: 32 }, { sizeKey: 'ms', angleKey: 'front', subjectId: '' }) }
        cams = [...cams, nc2]
      }
    }
    const next = { ...sc, env, bg: p.bg, ground: p.ground, key: { ...(sc.key || {}), color: p.key, intensity: p.keyI, az: p.keyAz, el: p.keyEl, castShadow: true }, fill: { color: p.fill, intensity: p.fillI }, rim: { color: p.rim, intensity: p.rimI }, objects: objs, cameras: cams }
    update(next)
    setAgent('')
    if (targetCamId) { setView(targetCamId); setSel(null) }
    setStatus(added.length ? ('已搭好：' + added.join('、')) : ('已切换环境为「' + p.label + '」。还可以说：两人面对面加过肩镜头 / 特写 / 俯拍 / 加路灯'))
  }

  /* ---------------- 快捷机位调整（大白话操作，自动算 XYZ 与目标点） ---------------- */
  const editCam = (view !== 'director' && curCams.find(c => c.id === view)) || (sel && sel.kind === 'camera' && curCams.find(c => c.id === sel.id)) || curCams[0] || null
  const [lTab, setLTab] = useState('scene')
  const [subjId, setSubjId] = useState('')
  const [sizeKeyUi, setSizeKeyUi] = useState('ms')
  const [angleKeyUi, setAngleKeyUi] = useState('quarter')
  const [keepSizeOnZoom, setKeepSizeOnZoom] = useState(true)
  const [onlyImage, setOnlyImage] = useState(false)
  const [advLightOpen, setAdvLightOpen] = useState(false)
  const [vpSize, setVpSize] = useState({ w: 1000, h: 650 })
  const [copied, setCopied] = useState('')

  useEffect(() => {
    const el = mountRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { setVpSize({ w: el.clientWidth || 900, h: el.clientHeight || 600 }) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const applyCamShot = (sk, ak) => {
    if (!editCam) return
    const ns = sk || sizeKeyUi
    const na = ak || angleKeyUi
    setSizeKeyUi(ns); setAngleKeyUi(na)
    const pose = d3ComputeCameraPose(sc, editCam, { sizeKey: ns, angleKey: na, subjectId: subjId })
    update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === editCam.id ? { ...c, ...pose } : c) }))
    if (view === 'director') setView(editCam.id)
    if (na === 'ots' && curObjs.filter(o => o.kind === 'character' || o.kind === 'model').length < 2) setStatus('过肩拍需要至少 2 个角色做前景，已先按 3/4 侧前摆好')
  }
  const changeFovKeepSize = (newFov) => {
    if (!editCam) return
    const oldFov = Number(editCam.fov) || 35
    let patch = { fov: newFov }
    if (keepSizeOnZoom && newFov > 0 && oldFov > 0) {
      const k = Math.tan(oldFov * D3_RAD / 2) / Math.tan(newFov * D3_RAD / 2)
      const t = editCam.target || [0, 1.1, 0]
      const p = editCam.pos || [4, 2, 5]
      patch.pos = [+(t[0] + (p[0] - t[0]) * k).toFixed(2), +(t[1] + (p[1] - t[1]) * k).toFixed(2), +(t[2] + (p[2] - t[2]) * k).toFixed(2)]
    }
    patchSel(patch)
  }
  const aimAtSubject = () => {
    if (!editCam) return
    const subj = d3PickSubject(sc, subjId)
    if (subj) {
      const s = Number(subj.scale) || 1
      patchSel({ target: [Number(subj.pos?.[0]) || 0, +(1.3 * s).toFixed(2), Number(subj.pos?.[2]) || 0] })
    } else applyCamShot(sizeKeyUi, angleKeyUi)
    setStatus('镜头看点已对准主角')
  }

  /* 快捷模板（修复人物朝向、自动配置经典机位，可撤销） */
  const applyQuickTemplate = (key) => {
    if (curObjs.length && !window.confirm('套用场景模板会替换当前场景对象与机位（之后可点顶部「撤销」恢复）。确定套用吗？')) return
    let qCharSeq = 0
    const mk = (kind, model, x, z, extra) => {
      const ex = { ...(extra || {}) }
      if (kind === 'character' && !ex.modelUrl) { const hp = humanPresetByKey(ex.humanKey) || HUMAN_MODEL_PRESETS[qCharSeq % HUMAN_MODEL_PRESETS.length]; qCharSeq++; ex.modelUrl = hp.url; ex.humanKey = hp.key }
      return { id: uid('o'), kind, model: model || '', name: kind === 'character' ? '角色' : '道具', pos: [x, 0, z], rotY: 0, scale: 1, color: kind === 'character' ? '#6c8cff' : '#9aa4b2', ...ex }
    }
    const cbase = { fov: 35 }
    let label = '', env = 'studio', objects = [], extra = {}, shotDefs = [], tlInit = null, wantStyle = '', fxInit = null
    if (key === 'solo') {
      label = '单人质感人像'
      objects = [mk('character', '', 0, 0, { name: '主角', humanKey: 'm_suit', color: '#6c8cff', anim: 'idle' })]
      shotDefs = [{ name: '正面特写', pose: d3ComputeCameraPose({ objects }, cbase, { sizeKey: 'cu', angleKey: 'front' }) }, { name: '3/4侧前中景', pose: d3ComputeCameraPose({ objects }, cbase, { sizeKey: 'ms', angleKey: 'quarter' }) }]
    } else if (key === 'duo') {
      label = '双人对话'; env = 'studio'; extra = { bg: '#221e24', ground: '#352e32', groundOpacity: 72 }
      objects = [mk('prop', 'sofa', 0, -1.1, { name: '沙发', color: '#5f6b88' }), mk('character', '', -0.75, 0.2, { name: '角色A', humanKey: 'm_jacket', color: '#6c8cff', rotY: 90 }), mk('character', '', 0.75, 0.2, { name: '角色B', humanKey: 'f_wine', color: '#ff6b7a', rotY: -90 })]
      shotDefs = [
        { name: '过肩拍A', pose: d3ComputeCameraPose({ objects }, { fov: 30 }, { sizeKey: 'mcu', angleKey: 'ots', subjectId: objects[1].id }) },
        { name: '侧面双人中景', pose: d3ComputeCameraPose({ objects }, { fov: 35 }, { sizeKey: 'ms', angleKey: 'side', subjectId: objects[1].id }) },
        { name: '角色B特写', pose: d3ComputeCameraPose({ objects }, { fov: 30 }, { sizeKey: 'cu', angleKey: 'front', subjectId: objects[2].id }) },
      ]
    } else if (key === 'confront') {
      label = '冲突对峙'; env = 'night'
      objects = [
        mk('character', '', -1.25, 0, { name: '主角', humanKey: 'm_suit', color: '#6c8cff', rotY: 90 }), mk('character', '', 1.25, 0, { name: '对手', humanKey: 'm_jacket', color: '#ff6b7a', rotY: -90 }),
        mk('prop', 'lamp', -3.2, -1.8, { name: '路灯 1' }), mk('prop', 'lamp', 3.2, -2.2, { name: '路灯 2' }),
        mk('prop', 'building', -3.5, -6, { name: '背景建筑 1', color: '#262c3c' }), mk('prop', 'building', 1.2, -6.8, { name: '背景建筑 2', color: '#202636' }), mk('prop', 'building', 4.6, -5.5, { name: '背景建筑 3', color: '#2b3142' }),
      ]
      shotDefs = [
        { name: '低机位对峙全景', pose: d3ComputeCameraPose({ objects }, { fov: 36 }, { sizeKey: 'fs', angleKey: 'low', subjectId: objects[0].id }) },
        { name: '主角过肩特写', pose: d3ComputeCameraPose({ objects }, { fov: 28 }, { sizeKey: 'cu', angleKey: 'ots', subjectId: objects[1].id }) },
        { name: '俯拍关系镜头', pose: d3ComputeCameraPose({ objects }, { fov: 38 }, { sizeKey: 'ms', angleKey: 'over', subjectId: objects[0].id }) },
      ]
    } else if (key === 'chase') {
      label = '林间追逐'; env = 'day'
      objects = [
        mk('character', '', -0.6, 0.4, { name: '奔跑者', humanKey: 'f_wine', color: '#6c8cff', rotY: 15, anim: 'run' }), mk('character', '', 0.8, -2.4, { name: '追逐者', humanKey: 'm_jacket', color: '#ff6b7a', rotY: 10, anim: 'run' }),
        mk('prop', 'tree', -3, -1, { name: '树 1', scale: 1.25 }), mk('prop', 'tree', 2.8, -1.4, { name: '树 2', scale: 1.2 }), mk('prop', 'tree', -2.2, -4, { name: '树 3', scale: 1.4 }), mk('prop', 'tree', 3.4, -4.6, { name: '树 4', scale: 1.35 }), mk('prop', 'rock', 1.8, 1.4, { name: '岩石 1' }),
      ]
      shotDefs = [
        { name: '侧向跟拍中景', pose: d3ComputeCameraPose({ objects }, { fov: 38 }, { sizeKey: 'ms', angleKey: 'side', subjectId: objects[0].id }) },
        { name: '正面全景交代', pose: d3ComputeCameraPose({ objects }, { fov: 34 }, { sizeKey: 'fs', angleKey: 'front', subjectId: objects[0].id }) },
      ]
    } else if (key === 'martial') {
      label = '武戏对打'; env = 'night'
      extra = { bg: '#17131a', ground: '#2c2521', groundOpacity: 80, key: { color: '#ffcf8a', intensity: 3.7, az: -40, el: 38, castShadow: true }, fill: { color: '#6c7bb8', intensity: 0.95 }, rim: { color: '#ffb36b', intensity: 3.3 }, exposure: 1.08 }
      const oA = mk('character', '', -1.4, 0, { name: '侠士甲', humanKey: 'm_shirt', rotY: 90, anim: 'idle' })
      const oB = mk('character', '', 1.4, 0, { name: '对手乙', humanKey: 'm_jacket', rotY: -90, anim: 'idle' })
      objects = [oA, oB,
        mk('prop', 'pillar', -4.4, -3.2, { name: '石柱 1' }), mk('prop', 'pillar', 4.4, -3.2, { name: '石柱 2' }),
        mk('prop', 'pillar', -5.2, 0.8, { name: '石柱 3' }), mk('prop', 'pillar', 5.2, 0.8, { name: '石柱 4' }),
        mk('prop', 'pillar', -3.6, -5.8, { name: '石柱 5' }), mk('prop', 'pillar', 3.6, -5.8, { name: '石柱 6' }),
        mk('prop', 'lantern', -3.2, -1.8, { name: '宫灯 1', scale: 1.4 }), mk('prop', 'lantern', 3.2, -1.8, { name: '宫灯 2', scale: 1.4 }),
        mk('prop', 'barrel', -3.8, 2.6, { name: '酒桶 1' }), mk('prop', 'box', -3.0, 3.0, { name: '木箱 1' }), mk('prop', 'barrel', 3.9, 2.4, { name: '酒桶 2' }),
      ]
      shotDefs = [
        { name: '双人正面低机位对峙', pose: { pos: [0, 1.15, 5.6], target: [0, 1.2, 0], fov: 38 } },
        { name: '侧面交锋跟拍位', pose: { pos: [4.9, 1.45, 0.5], target: [0, 1.2, 0], fov: 38 } },
        { name: '高位 3/4 全场机位', pose: { pos: [3.4, 2.9, 4.4], target: [0, 1.15, 0], fov: 38 } },
      ]
      wantStyle = '超写实真人武侠电影，古装侠客劲装，凌厉武打动作带风，电影级胶片质感，真实尘土与火光光影'
      tlInit = { duration: 10, camMoves: [
        { id: uid('cm'), start: 0, end: 3.5, move: 'push', sizeKey: 'fs', angleKey: 'low', subjectId: '', camId: 'shot0' },
        { id: uid('cm'), start: 3.5, end: 6.5, move: 'orbitR', sizeKey: 'ms', angleKey: 'side', subjectId: oA.id, camId: 'shot1' },
        { id: uid('cm'), start: 6.5, end: 10, move: 'pull', sizeKey: 'ws', angleKey: 'front', subjectId: '', camId: 'shot2' },
      ], charTracks: {
        [oA.id]: [
          { id: uid('kf'), time: 0, pos: [-1.4, 0, 0], rotY: 90, anim: 'idle' },
          { id: uid('kf'), time: 2.4, pos: [-0.5, 0, 0], rotY: 90, anim: 'punch' },
          { id: uid('kf'), time: 4.8, pos: [-0.45, 0, 0], rotY: 90, anim: 'kick' },
          { id: uid('kf'), time: 7.2, pos: [-1.7, 0, 0.5], rotY: 90, anim: 'run' },
          { id: uid('kf'), time: 9.2, pos: [-1.4, 0, 0], rotY: 90, anim: 'idle' },
        ],
        [oB.id]: [
          { id: uid('kf'), time: 0, pos: [1.4, 0, 0], rotY: -90, anim: 'idle' },
          { id: uid('kf'), time: 2.4, pos: [1.25, 0, 0], rotY: -90, anim: 'arms' },
          { id: uid('kf'), time: 4.4, pos: [0.55, 0, 0], rotY: -90, anim: 'punch' },
          { id: uid('kf'), time: 6.6, pos: [0.7, 0, 0], rotY: -90, anim: 'kick' },
          { id: uid('kf'), time: 8.4, pos: [1.4, 0, 0], rotY: -90, anim: 'walk' },
        ],
      } }
    } else if (key === 'streetChase') {
      label = '街头追逐'; env = 'night'
      extra = { bg: '#050a18', ground: '#141a28', groundOpacity: 85, key: { color: '#9db8ff', intensity: 2.9, az: -50, el: 40, castShadow: true }, fill: { color: '#3d4a7a', intensity: 1.3 }, rim: { color: '#ff8c42', intensity: 3.2 }, exposure: 1.06 }
      const oA = mk('character', '', 0, -3, { name: '奔跑女主', humanKey: 'f_wine', rotY: 0, anim: 'run' })
      const oB = mk('character', '', -0.6, -6.5, { name: '追捕男主', humanKey: 'm_jacket', rotY: 0, anim: 'run' })
      objects = [oA, oB,
        mk('prop', 'lamp', -3.4, -4, { name: '路灯 1' }), mk('prop', 'lamp', 3.4, -2, { name: '路灯 2' }), mk('prop', 'lamp', -3.4, 4, { name: '路灯 3' }), mk('prop', 'lamp', 3.4, 6, { name: '路灯 4' }),
        mk('prop', 'building', -7.5, -9, { name: '楼宇 1' }), mk('prop', 'building', 7.5, -7, { name: '楼宇 2' }), mk('prop', 'building', -7.5, 4, { name: '楼宇 3' }), mk('prop', 'building', 7.5, 8, { name: '楼宇 4' }), mk('prop', 'building', 0, -15, { name: '远景高楼', scale: 1.4 }),
        mk('prop', 'car', -3.6, 2, { name: '停靠汽车 1', rotY: 12 }), mk('prop', 'car', 3.7, -5, { name: '停靠汽车 2', rotY: -170 }),
        mk('prop', 'barrier', -2.4, 8.5, { name: '路障 1' }), mk('prop', 'chainFence', -4.8, 0, { name: '铁网围栏 1', rotY: 90 }), mk('prop', 'chainFence', 4.8, 0, { name: '铁网围栏 2', rotY: 90 }),
      ]
      shotDefs = [
        { name: '侧向奔跑跟拍', pose: d3ComputeCameraPose({ objects }, { fov: 38 }, { sizeKey: 'ms', angleKey: 'side', subjectId: oA.id }) },
        { name: '正面迎拍追逐', pose: d3ComputeCameraPose({ objects }, { fov: 36 }, { sizeKey: 'fs', angleKey: 'front', subjectId: oA.id }) },
      ]
      wantStyle = '超写实真人都市动作片，雨夜街头霓虹反光，紧张追逐戏，电影感运动镜头'
      tlInit = { duration: 12, camMoves: [
        { id: uid('cm'), start: 0, end: 4, move: 'follow', sizeKey: 'ms', angleKey: 'side', subjectId: oA.id, camId: 'shot0' },
        { id: uid('cm'), start: 4, end: 8, move: 'follow', sizeKey: 'fs', angleKey: 'front', subjectId: oA.id, camId: '' },
        { id: uid('cm'), start: 8, end: 12, move: 'slideR', sizeKey: 'ws', angleKey: 'over', subjectId: oA.id, camId: '' },
      ], charTracks: {
        [oA.id]: [
          { id: uid('kf'), time: 0, pos: [0, 0, -3], rotY: 0, anim: 'run' },
          { id: uid('kf'), time: 4, pos: [0.6, 0, 1.5], rotY: 0, anim: 'run' },
          { id: uid('kf'), time: 8, pos: [-0.4, 0, 5.5], rotY: 0, anim: 'run' },
          { id: uid('kf'), time: 12, pos: [0, 0, 8.5], rotY: 0, anim: 'run' },
        ],
        [oB.id]: [
          { id: uid('kf'), time: 0, pos: [-0.6, 0, -6.5], rotY: 0, anim: 'run' },
          { id: uid('kf'), time: 4, pos: [-0.2, 0, -1.8], rotY: 0, anim: 'run' },
          { id: uid('kf'), time: 8, pos: [0.3, 0, 3.2], rotY: 0, anim: 'run' },
          { id: uid('kf'), time: 12, pos: [0, 0, 5.8], rotY: 0, anim: 'run' },
        ],
      } }
    } else if (key === 'skyFlight') {
      label = '飞天入地 · 御空飞行'; env = 'night'
      extra = { bg: '#1d2c52', ground: '#25375e', groundOpacity: 35, key: { color: '#bcd4ff', intensity: 2.8, az: -35, el: 46, castShadow: false }, fill: { color: '#5c78c8', intensity: 1.4 }, rim: { color: '#ffd59a', intensity: 4.6 }, exposure: 1.12, showGround: false }
      const oA = mk('character', '', -0.8, 0, { name: '御空男主', humanKey: 'm_shirt', rotY: 15, anim: 'fly' })
      const oB = mk('character', '', 1.5, -1.2, { name: '随行女主', humanKey: 'f_white_pony', rotY: -10, anim: 'fly' })
      objects = [oA, oB,
        mk('prop', 'rock', -11, -11, { name: '远景奇峰 1', scale: 1.6 }), mk('prop', 'rock', 12, -12, { name: '远景奇峰 2', scale: 1.8 }), mk('prop', 'rock', -13, 4, { name: '左侧远峰', scale: 1.4 }), mk('prop', 'rock', 4, -16, { name: '深处群山', scale: 2.0 }),
        mk('prop', 'pillar', -6.5, -4.5, { name: '通天石柱 1', scale: 1.6 }), mk('prop', 'pillar', 7.2, -5.5, { name: '通天石柱 2', scale: 1.7 }), mk('prop', 'pillar', 1.5, -9.5, { name: '远处天柱', scale: 1.9 }),
      ]
      shotDefs = [
        { name: '仰拍飞天起点', pose: { pos: [-1.6, 1.3, 5.2], target: [0.2, 2.2, -0.6], fov: 40 } },
        { name: '侧面飞行跟拍', pose: { pos: [5.4, 3.6, -1.5], target: [0.5, 3.0, -2.2], fov: 38 } },
      ]
      wantStyle = '超写实真人仙侠大片，白衣古装仙人御空飞行衣袂飘飘，云海霞光与体积光，电影级特效质感'
      tlInit = { duration: 12, camMoves: [
        { id: uid('cm'), start: 0, end: 4, move: 'rise', sizeKey: 'fs', angleKey: 'front', subjectId: oA.id, camId: 'shot0' },
        { id: uid('cm'), start: 4, end: 8, move: 'orbitR', sizeKey: 'ms', angleKey: 'front', subjectId: oA.id, camId: '' },
        { id: uid('cm'), start: 8, end: 12, move: 'pull', sizeKey: 'ews', angleKey: 'back34', subjectId: oA.id, camId: 'shot0' },
      ], charTracks: {
        [oA.id]: [
          { id: uid('kf'), time: 0, pos: [-0.8, 0.4, 0], rotY: 15, anim: 'fly' },
          { id: uid('kf'), time: 4, pos: [-0.5, 3.2, -2], rotY: 35, anim: 'fly' },
          { id: uid('kf'), time: 8, pos: [1.2, 4.6, -4.2], rotY: 50, anim: 'fly' },
          { id: uid('kf'), time: 12, pos: [2.4, 5.4, -6], rotY: 40, anim: 'fly' },
        ],
        [oB.id]: [
          { id: uid('kf'), time: 0, pos: [1.5, 1.0, -1.2], rotY: -10, anim: 'fly' },
          { id: uid('kf'), time: 4, pos: [1.6, 2.8, -2.8], rotY: 30, anim: 'fly' },
          { id: uid('kf'), time: 8, pos: [2.6, 4.0, -4.8], rotY: 45, anim: 'fly' },
          { id: uid('kf'), time: 12, pos: [3.8, 4.8, -6.5], rotY: 40, anim: 'fly' },
        ],
      } }
    } else if (key === 'innStory') {
      label = '客栈江湖'; env = 'studio'
      extra = { bg: '#1c1410', ground: '#3b2b20', groundOpacity: 92, key: { color: '#ffbe73', intensity: 3.4, az: -42, el: 46, castShadow: true }, fill: { color: '#ffd6a6', intensity: 1.2 }, rim: { color: '#ff8f4d', intensity: 2.2 }, exposure: 1.1 }
      const oA = mk('character', '', -1.15, -0.28, { name: '楼主', humanKey: 'm_suit', rotY: 0, anim: 'sit' })
      const oB = mk('character', '', 1.25, 0.85, { name: '访客', humanKey: 'f_wine', rotY: -45, anim: 'idle' })
      objects = [oA, oB,
        mk('prop', 'teaTable', 0, 0, { name: '主茶桌' }), mk('prop', 'armchairCn', -1.15, -0.35, { name: '太师椅 1' }), mk('prop', 'armchairCn', 1.15, -0.35, { name: '太师椅 2', rotY: -25 }),
        mk('prop', 'teaTable', -2.9, -1.6, { name: '侧茶桌 1' }), mk('prop', 'teaTable', 2.9, -1.6, { name: '侧茶桌 2' }),
        mk('prop', 'bench', -2.9, 0.4, { name: '长条凳 1' }), mk('prop', 'bench', 2.9, 0.4, { name: '长条凳 2' }),
        mk('prop', 'cabinetCn', -3.8, -3.6, { name: '中式立柜' }), mk('prop', 'bookshelf', 3.6, -3.6, { name: '书架' }), mk('prop', 'door', 0, -4.0, { name: '客栈木门', scale: 1.1 }),
        mk('prop', 'lantern', -2.2, -2.6, { name: '古风灯笼 1', scale: 1.3 }), mk('prop', 'lantern', 2.2, -2.6, { name: '古风灯笼 2', scale: 1.3 }),
      ]
      shotDefs = [
        { name: '客栈大堂全景', pose: { pos: [0.5, 2.15, 5.5], target: [0, 1.05, -0.45], fov: 38 } },
        { name: '茶桌侧面双人中景', pose: { pos: [3.3, 1.65, 2.7], target: [0.05, 1.05, 0.1], fov: 36 } },
        { name: '过肩对话近景', pose: d3ComputeCameraPose({ objects }, { fov: 30 }, { sizeKey: 'mcu', angleKey: 'ots', subjectId: oB.id }) },
      ]
      wantStyle = '超写实真人古装武侠剧，古代客栈大堂，木质结构与暖色灯笼光影，电影级室内布光'
      tlInit = { duration: 10, camMoves: [
        { id: uid('cm'), start: 0, end: 5, move: 'push', sizeKey: 'ms', angleKey: 'quarter', subjectId: '', camId: 'shot0' },
        { id: uid('cm'), start: 5, end: 10, move: 'slideR', sizeKey: 'mcu', angleKey: 'front', subjectId: '', camId: 'shot1' },
      ], charTracks: {
        [oA.id]: [
          { id: uid('kf'), time: 0, pos: [-1.15, 0, -0.28], rotY: 0, anim: 'sit' },
          { id: uid('kf'), time: 4.5, pos: [-1.05, 0, 0.3], rotY: 20, anim: 'idle' },
          { id: uid('kf'), time: 6.5, pos: [-1.05, 0, 0.3], rotY: 25, anim: 'arms' },
          { id: uid('kf'), time: 8.5, pos: [-1.15, 0, -0.28], rotY: 0, anim: 'sit' },
        ],
        [oB.id]: [
          { id: uid('kf'), time: 0, pos: [1.25, 0, 0.85], rotY: -45, anim: 'idle' },
          { id: uid('kf'), time: 3.5, pos: [1.05, 0, 1.05], rotY: -55, anim: 'wave' },
          { id: uid('kf'), time: 7, pos: [1.05, 0, 1.05], rotY: -60, anim: 'arms' },
          { id: uid('kf'), time: 9, pos: [1.15, 0, 1.0], rotY: -45, anim: 'idle' },
        ],
      } }
    } else if (key === 'bambooFight') {
      label = '松林剑影'; env = 'day'
      extra = { bg: '#b7d2e8', ground: '#3d5634', groundOpacity: 92, key: { color: '#fff1d6', intensity: 3.8, az: 35, el: 48, castShadow: true }, fill: { color: '#d8e9ff', intensity: 1.6 }, rim: { color: '#ffe2b0', intensity: 2.2 }, exposure: 1.05 }
      const oA = mk('character', '', -1.6, 0, { name: '白衣剑客', humanKey: 'm_shirt', rotY: 90, anim: 'idle' })
      const oB = mk('character', '', 1.6, 0, { name: '红衣对手', humanKey: 'f_wine', rotY: -90, anim: 'idle' })
      const trees = [[-4.2,-2.5],[-5.0,1.8],[-3.6,4.2],[4.2,-2.8],[5.2,1.5],[3.8,4.4],[-2.8,-5.2],[0.2,-5.8],[3.0,-5.0],[-6.5,-5.5],[6.5,-5.2]]
      objects = [oA, oB, ...trees.map(([x, z], i) => mk('prop', 'tree', x, z, { name: '松树 ' + (i + 1), scale: 1.1 + (i % 3) * 0.18 })), mk('prop', 'rock', -3.2, 2.4, { name: '青石 1' }), mk('prop', 'rock', 3.3, -1.6, { name: '青石 2' })]
      shotDefs = [
        { name: '林间双人对峙全景', pose: { pos: [0, 1.55, 5.4], target: [0, 1.2, 0], fov: 38 } },
        { name: '侧面交锋低机位', pose: { pos: [4.6, 1.1, 3.4], target: [0, 1.25, 0], fov: 36 } },
        { name: '斜侧穿林机位', pose: { pos: [-4.4, 2.3, 4.0], target: [0, 1.2, 0], fov: 38 } },
      ]
      wantStyle = '超写实真人武侠动作电影，古装剑客竹林松林对决，阳光穿过树叶的光斑，凌厉轻功身法'
      tlInit = { duration: 12, camMoves: [
        { id: uid('cm'), start: 0, end: 4, move: 'slideL', sizeKey: 'fs', angleKey: 'side', subjectId: '', camId: 'shot0' },
        { id: uid('cm'), start: 4, end: 8, move: 'push', sizeKey: 'ms', angleKey: 'low', subjectId: '', camId: 'shot1' },
        { id: uid('cm'), start: 8, end: 12, move: 'orbitL', sizeKey: 'fs', angleKey: 'quarter', subjectId: '', camId: 'shot2' },
      ], charTracks: {
        [oA.id]: [
          { id: uid('kf'), time: 0, pos: [-1.6, 0, 0], rotY: 90, anim: 'idle' },
          { id: uid('kf'), time: 3.2, pos: [-0.6, 0, 0], rotY: 90, anim: 'jump' },
          { id: uid('kf'), time: 5.5, pos: [-0.4, 0, 0], rotY: 90, anim: 'kick' },
          { id: uid('kf'), time: 8.5, pos: [-1.5, 0, -0.6], rotY: 110, anim: 'run' },
          { id: uid('kf'), time: 11, pos: [-1.2, 0, -0.2], rotY: 90, anim: 'punch' },
        ],
        [oB.id]: [
          { id: uid('kf'), time: 0, pos: [1.6, 0, 0], rotY: -90, anim: 'idle' },
          { id: uid('kf'), time: 3.2, pos: [1.4, 0, 0], rotY: -90, anim: 'arms' },
          { id: uid('kf'), time: 5.5, pos: [1.1, 0, 0], rotY: -90, anim: 'punch' },
          { id: uid('kf'), time: 8.5, pos: [1.8, 0, 0.5], rotY: -90, anim: 'jump' },
          { id: uid('kf'), time: 11, pos: [1.6, 0, 0], rotY: -90, anim: 'idle' },
        ],
      } }
    } else if (key === 'rooftop') {
      label = '天台决战'; env = 'night'
      extra = { bg: '#080d1c', ground: '#232936', groundOpacity: 96, key: { color: '#b4c8ff', intensity: 3.0, az: -55, el: 35, castShadow: true }, fill: { color: '#384a78', intensity: 0.9 }, rim: { color: '#ff9e58', intensity: 3.8 }, exposure: 1.06 }
      const oA = mk('character', '', -0.95, 0, { name: '男主', humanKey: 'm_suit', rotY: 90, anim: 'idle' })
      const oB = mk('character', '', 0.95, 0, { name: '宿敌', humanKey: 'm_jacket', rotY: -90, anim: 'idle' })
      objects = [oA, oB,
        mk('prop', 'chainFence', -3.2, -4.2, { name: '围栏 1' }), mk('prop', 'chainFence', 0, -4.2, { name: '围栏 2' }), mk('prop', 'chainFence', 3.2, -4.2, { name: '围栏 3' }),
        mk('prop', 'chainFence', -4.8, -1.2, { name: '侧围栏 1', rotY: 90 }), mk('prop', 'chainFence', 4.8, -1.2, { name: '侧围栏 2', rotY: 90 }),
        mk('prop', 'building', -7, -13, { name: '远处高楼 1', scale: 1.5 }), mk('prop', 'building', 0, -16, { name: '远处高楼 2', scale: 1.9 }), mk('prop', 'building', 8, -13, { name: '远处高楼 3', scale: 1.6 }),
        mk('prop', 'lamp', -4.2, 2.4, { name: '天台照明灯', scale: 0.75 }), mk('prop', 'barrier', 3.5, 2.8, { name: '混凝土墩' }),
      ]
      shotDefs = [
        { name: '天台双人正面全景', pose: { pos: [0, 1.45, 5.0], target: [0, 1.2, -0.3], fov: 36 } },
        { name: '斜侧对峙中景', pose: { pos: [-3.4, 1.5, 3.2], target: [0, 1.25, 0], fov: 35 } },
        { name: '背侧城市夜景机位', pose: { pos: [2.8, 1.8, -2.6], target: [0, 1.2, 0], fov: 36 } },
      ]
      wantStyle = '超写实真人现代动作大片，城市天台夜景，冷暖霓虹逆光轮廓光，紧张宿命对决氛围'
      tlInit = { duration: 10, camMoves: [
        { id: uid('cm'), start: 0, end: 5, move: 'handheld', sizeKey: 'fs', angleKey: 'front', subjectId: '', camId: 'shot0' },
        { id: uid('cm'), start: 5, end: 10, move: 'push', sizeKey: 'mcu', angleKey: 'quarter', subjectId: '', camId: 'shot1' },
      ], charTracks: {
        [oA.id]: [{ id: uid('kf'), time: 0, pos: [-0.95, 0, 0], rotY: 90, anim: 'idle' }, { id: uid('kf'), time: 6, pos: [-0.6, 0, 0], rotY: 80, anim: 'idle' }],
      } }
    }
    if (['ringBoxing', 'westernDuel', 'hordeFight', 'gunBattle', 'cliffJump', 'stealthNight', 'swordFlight', 'leapFall', 'reunionRun', 'danceStage'].indexOf(key) >= 0) {
      env = 'night'
      const kf = (time, x, y, z, rotY, anim) => ({ id: uid('kf'), time, pos: [x, y, z], rotY, anim })
      const cm = (start, end, move, sizeKey, angleKey, subjectId, camId) => ({ id: uid('cm'), start, end, move, sizeKey, angleKey, subjectId: subjectId || '', camId: camId || 'shot0' })
      const fx = (type, start, duration, bindCharId, pos, scale) => ({ id: uid('fx'), type, start, duration, bindCharId: bindCharId || '', pos: pos || [0, 0, 0], rotY: 0, scale: scale || 1, followRot: true })
      extra = { bg: '#141822', ground: '#22262f', groundOpacity: 90, key: { color: '#e2ecff', intensity: 3.4, az: -35, el: 42, castShadow: true }, fill: { color: '#6c7cb0', intensity: 1.2 }, rim: { color: '#93b4ff', intensity: 3.2 }, exposure: 1.06 }
      const K = key
      if (K === 'ringBoxing') {
        label = '拳台格斗 KO'; env = 'studio'; extra = { bg: '#121318', ground: '#1c1d24', groundOpacity: 95, key: { color: '#fff2dc', intensity: 4.4, az: -20, el: 55, castShadow: true }, fill: { color: '#5b6ea8', intensity: 0.9 }, rim: { color: '#ffb469', intensity: 3.0 }, exposure: 1.05 }
        const oA = mk('character', '', -1.1, 0, { name: '蓝方拳手', humanKey: 'm_suit', rotY: 90, anim: 'mocap_sword_idle' })
        const oB = mk('character', '', 1.1, 0, { name: '红方拳手', humanKey: 'm_jacket', rotY: -90, anim: 'mocap_sword_idle' })
        objects = [oA, oB, mk('prop', 'barrier', -3.4, -3.2), mk('prop', 'barrier', 3.4, -3.2), mk('prop', 'lamp', -3.2, 2.8), mk('prop', 'lamp', 3.2, 2.8)]
        shotDefs = [
          { name: '擂台斜侧全景', pose: { pos: [0.2, 1.8, 8.2], target: [0, 1.15, 0], fov: 38 } },
          { name: '近身交锋中景', pose: { pos: [-2.4, 1.45, 4.6], target: [0.2, 1.25, 0], fov: 34 } },
          { name: '低机位击倒仰拍', pose: { pos: [2.8, 0.75, 4.2], target: [0.6, 0.85, 0], fov: 36 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 3.5, 'orbitR', 'fs', 'front', '', 'shot0'), cm(3.5, 7.5, 'push', 'mcu', 'quarter', oA.id, 'shot1'), cm(7.5, 12, 'pull', 'fs', 'low', '', 'shot2')], charTracks: {
          [oA.id]: [kf(0, -1.1, 0, 0, 90, 'mocap_sword_idle'), kf(1.2, -0.9, 0, 0, 90, 'mocap_jab'), kf(2.2, -0.8, 0, 0, 90, 'mocap_cross'), kf(3.2, -0.9, 0, 0.2, 90, 'mocap_jab'), kf(4.4, -0.8, 0, 0.1, 90, 'mocap_cross'), kf(6.0, -1.1, 0, -0.1, 90, 'mocap_aim'), kf(7.5, -0.8, 0, 0, 90, 'mocap_cross'), kf(9.2, -1.2, 0, 0, 90, 'mocap_sword_idle')],
          [oB.id]: [kf(0, 1.1, 0, 0, -90, 'mocap_sword_idle'), kf(1.2, 1.2, 0, 0, -90, 'mocap_hit'), kf(2.2, 1.4, 0, 0, -90, 'mocap_hit'), kf(3.2, 1.5, 0, -0.1, -90, 'mocap_cross'), kf(4.4, 1.7, 0, 0, -90, 'mocap_hit'), kf(6.0, 1.6, 0, 0, -90, 'mocap_jab'), kf(7.5, 2.1, 0, -0.3, -90, 'mocap_death'), kf(10.0, 2.1, 0, -0.3, -90, 'mocap_death')],
        } }
        fxInit = [fx('shockwave', 2.2, 1.2, '', [0, 0, 0], 0.45), fx('shockwave', 7.5, 1.6, '', [0.3, 0, 0], 0.8)]
      } else if (K === 'westernDuel') {
        label = '荒野拔枪决斗'; env = 'day'; extra = { bg: '#2b231c', ground: '#4b3d2e', groundOpacity: 96, key: { color: '#ffcf92', intensity: 4.2, az: 55, el: 24, castShadow: true }, fill: { color: '#8a7c96', intensity: 1.0 }, rim: { color: '#ff9c55', intensity: 2.8 }, exposure: 1.04 }
        const oA = mk('character', '', -2.8, 0, { name: '西部枪手甲', humanKey: 'm_jacket', rotY: 90, anim: 'mocap_sword_idle' })
        const oB = mk('character', '', 2.8, 0, { name: '西部枪手乙', humanKey: 'm_suit', rotY: -90, anim: 'mocap_sword_idle' })
        objects = [oA, oB, mk('prop', 'rock', -5.5, -3.5, { scale: 1.5 }), mk('prop', 'rock', 5.8, -4.2, { scale: 1.8 }), mk('prop', 'barrel', -4.2, 1.8), mk('prop', 'barrel', 4.4, 2.4), mk('prop', 'lamp', -6, -1), mk('prop', 'lamp', 6, 1.5)]
        shotDefs = [
          { name: '荒野对峙大远景', pose: { pos: [0, 1.5, 11.5], target: [0, 1.1, 0], fov: 38 } },
          { name: '手部蓄势近景', pose: { pos: [-1.5, 1.25, 4.0], target: [-2.2, 1.15, 0], fov: 32 } },
          { name: '侧面拔枪全景', pose: { pos: [0, 1.35, 9.2], target: [0.2, 1.0, 0], fov: 36 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 4, 'push', 'fs', 'front', '', 'shot0'), cm(4, 7, 'push', 'ms', 'quarter', oA.id, 'shot1'), cm(7, 12, 'slideL', 'fs', 'side', '', 'shot2')], charTracks: {
          [oA.id]: [kf(0, -2.8, 0, 0, 90, 'mocap_sword_idle'), kf(3.5, -2.8, 0, 0, 90, 'mocap_pistol'), kf(5.2, -2.8, 0, 0, 90, 'mocap_pistol'), kf(7.0, -2.8, 0, 0, 90, 'mocap_aim'), kf(9.5, -2.8, 0, 0, 90, 'mocap_sword_idle')],
          [oB.id]: [kf(0, 2.8, 0, 0, -90, 'mocap_sword_idle'), kf(3.6, 2.8, 0, 0, -90, 'mocap_pistol'), kf(4.6, 3.0, 0, 0, -90, 'mocap_hit'), kf(5.5, 3.6, 0, -0.2, -90, 'mocap_death'), kf(10.0, 3.6, 0, -0.2, -90, 'mocap_death')],
        } }
        fxInit = [fx('shockwave', 3.6, 1.1, '', [0, 0, 0], 0.5), fx('lightning', 5.6, 1.4, '', [-3.5, 0, -2], 0.6)]
      } else if (K === 'hordeFight') {
        label = '孤身破重围'; env = 'night'
        const oA = mk('character', '', 0, 0, { name: '突围主角', humanKey: 'm_jacket', rotY: 0, anim: 'mocap_jab' })
        const oB = mk('character', '', -2.8, -1.6, { name: '围攻者甲', humanKey: 'm_suit', rotY: 120, anim: 'mocap_sprint' })
        const oC = mk('character', '', 2.8, -1.2, { name: '围攻者乙', humanKey: 'm_shirt', rotY: -120, anim: 'mocap_sprint' })
        const oD = mk('character', '', 0.5, 3.0, { name: '围攻者丙', humanKey: 'm_suit', rotY: 180, anim: 'mocap_sprint' })
        objects = [oA, oB, oC, oD, mk('prop', 'car', -4.8, 2.8, { rotY: 15 }), mk('prop', 'barrier', -3.5, -4), mk('prop', 'barrier', 3.8, -4), mk('prop', 'lamp', -4, 0), mk('prop', 'lamp', 4, 0), mk('prop', 'building', -9, -9), mk('prop', 'building', 9, -9)]
        shotDefs = [
          { name: '高位俯拍包围圈', pose: { pos: [1.5, 7.5, 7.5], target: [0, 0.8, 0], fov: 40 } },
          { name: '主角环绕激战位', pose: { pos: [3.2, 1.5, 5.2], target: [0, 1.1, 0], fov: 36 } },
          { name: '近身格斗跟拍', pose: { pos: [-3.8, 1.4, 4.2], target: [0, 1.1, 0], fov: 35 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 4, 'orbitR', 'ws', 'over', oA.id, 'shot0'), cm(4, 8, 'orbitL', 'ms', 'quarter', oA.id, 'shot1'), cm(8, 12, 'push', 'ms', 'front', oA.id, 'shot2')], charTracks: {
          [oA.id]: [kf(0, 0, 0, 0, 0, 'mocap_jab'), kf(1.5, 0.2, 0, 0.2, 60, 'mocap_cross'), kf(3.0, -0.5, 0, -0.4, -40, 'mocap_roll'), kf(4.5, 0, 0, 0, 0, 'mocap_push'), kf(6.5, 0.3, 0, 0.2, 90, 'mocap_sword'), kf(8.5, 0, 0, 0.5, 0, 'mocap_spell'), kf(10.5, 0, 0, 0.5, 0, 'mocap_sword_idle')],
          [oB.id]: [kf(0, -2.8, 0, -1.6, 120, 'mocap_sprint'), kf(1.4, -1.2, 0, -0.5, 120, 'mocap_hit'), kf(4.5, -2.8, 0, -1.5, 120, 'mocap_hit'), kf(5.5, -3.4, 0, -2.0, 120, 'mocap_death'), kf(10.5, -3.4, 0, -2.0, 120, 'mocap_death')],
          [oC.id]: [kf(0, 2.8, 0, -1.2, -120, 'mocap_sprint'), kf(1.8, 1.2, 0, -0.3, -120, 'mocap_sword'), kf(4.5, 2.8, 0, -1.2, -120, 'mocap_hit'), kf(5.8, 3.6, 0, -1.5, -120, 'mocap_death'), kf(10.5, 3.6, 0, -1.5, -120, 'mocap_death')],
          [oD.id]: [kf(0, 0.5, 0, 3.0, 180, 'mocap_sprint'), kf(2.5, 0.2, 0, 1.2, 180, 'mocap_jab'), kf(4.6, 1.8, 0, 3.2, 180, 'mocap_hit'), kf(7.8, 2.4, 0, 4.2, 180, 'mocap_death'), kf(10.5, 2.4, 0, 4.2, 180, 'mocap_death')],
        } }
        fxInit = [fx('shockwave', 4.5, 1.8, oA.id, [0, 0, 0], 1.1), fx('explosion', 7.2, 2.4, '', [-4.2, 0, 2.2], 1.0)]
      } else if (K === 'gunBattle') {
        label = '枪战突围掩护'; env = 'night'
        const oA = mk('character', '', -0.5, -1.8, { name: '突击队员', humanKey: 'm_jacket', rotY: 0, anim: 'mocap_aim' })
        const oB = mk('character', '', 1.8, 6.0, { name: '敌方枪手', humanKey: 'm_suit', rotY: 180, anim: 'mocap_aim' })
        objects = [oA, oB, mk('prop', 'car', -2.4, 0.2, { rotY: 20 }), mk('prop', 'barrier', 0.5, -0.2), mk('prop', 'barrier', 2.8, 1.8), mk('prop', 'barrel', -3.5, -2), mk('prop', 'lamp', -4, -3), mk('prop', 'lamp', 4, 4), mk('prop', 'building', -8, -8), mk('prop', 'building', 8, 10)]
        shotDefs = [
          { name: '掩体后低机位', pose: { pos: [-3.5, 1.1, -5.5], target: [0.5, 1.2, 1.5], fov: 38 } },
          { name: '侧向翻滚跟拍', pose: { pos: [6.5, 1.6, 1.5], target: [0, 1.1, 1.5], fov: 38 } },
          { name: '瞄准射击特写', pose: { pos: [1.8, 1.5, -3.8], target: [0.2, 1.35, 0], fov: 32 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 3.5, 'push', 'ms', 'quarter', oA.id, 'shot0'), cm(3.5, 8, 'follow', 'fs', 'side', oA.id, 'shot1'), cm(8, 12, 'pull', 'fs', 'quarter', '', 'shot2')], charTracks: {
          [oA.id]: [kf(0, -0.5, 0, -1.8, 20, 'mocap_aim'), kf(2.0, -0.5, 0, -1.8, 20, 'mocap_pistol'), kf(3.2, 1.2, 0, -0.5, 60, 'mocap_roll'), kf(4.8, 1.6, 0, 0.2, 15, 'mocap_aim'), kf(5.8, 1.6, 0, 0.2, 15, 'mocap_pistol'), kf(7.5, 1.6, 0, 0.2, 15, 'mocap_pistol'), kf(9.0, 1.0, 0, 2.8, 0, 'mocap_sprint')],
          [oB.id]: [kf(0, 1.8, 0, 6.0, 180, 'mocap_aim'), kf(2.2, 1.8, 0, 6.0, 180, 'mocap_hit'), kf(4.8, 1.8, 0, 6.0, 180, 'mocap_pistol'), kf(5.9, 2.0, 0, 6.3, 180, 'mocap_death'), kf(10.5, 2.0, 0, 6.3, 180, 'mocap_death')],
        } }
        fxInit = [fx('explosion', 1.4, 2.4, '', [-3.2, 0, 0.5], 1.0), fx('shockwave', 1.4, 1.8, '', [-3.2, 0, 0.5], 1), fx('lightning', 4.2, 1.5, '', [0, 0, 8], 1)]
      } else if (K === 'cliffJump') {
        label = '峡谷飞跃逃生'; env = 'day'; extra = { bg: '#283444', ground: '#333d47', groundOpacity: 96, key: { color: '#fff0d8', intensity: 4.0, az: -60, el: 38, castShadow: true }, fill: { color: '#7896b8', intensity: 1.1 }, rim: { color: '#b8dcff', intensity: 3.0 }, exposure: 1.05 }
        const oA = mk('character', '', 0, -5.5, { name: '逃生者', humanKey: 'm_jacket', rotY: 0, anim: 'mocap_sprint' })
        objects = [oA, mk('prop', 'rock', -2.8, -2.5, { scale: 1.4 }), mk('prop', 'rock', 3.0, -2.0, { scale: 1.6 }), mk('prop', 'rock', -3.2, 3.5, { scale: 1.5 }), mk('prop', 'rock', 3.4, 4.0, { scale: 1.3 }), mk('prop', 'pillar', -5.5, -5), mk('prop', 'pillar', 5.5, 5)]
        shotDefs = [
          { name: '峡谷纵深全景', pose: { pos: [-6.5, 3.2, -9.5], target: [0, 1.0, 0], fov: 40 } },
          { name: '飞跃侧面跟拍', pose: { pos: [7.5, 1.8, 0.5], target: [0, 1.4, 0.5], fov: 38 } },
          { name: '落地仰拍反击', pose: { pos: [-3.5, 0.7, 7.5], target: [0, 1.0, 3.5], fov: 36 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 3, 'push', 'fs', 'side', oA.id, 'shot0'), cm(3, 6.5, 'follow', 'fs', 'side', oA.id, 'shot1'), cm(6.5, 12, 'orbitL', 'ms', 'low', oA.id, 'shot2')], charTracks: {
          [oA.id]: [kf(0, 0, 0, -5.5, 0, 'mocap_sprint'), kf(1.4, 0, 0, -1.5, 0, 'mocap_jump'), kf(2.6, 0, 1.6, 0.8, 0, 'mocap_jump'), kf(3.8, 0, 0, 3.2, 0, 'mocap_land'), kf(5.2, 0, 0, 4.5, 20, 'mocap_roll'), kf(6.8, 0.4, 0, 4.2, 180, 'mocap_cross'), kf(8.8, 0.4, 0, 4.2, 180, 'mocap_sword_idle')],
        } }
        fxInit = [fx('shockwave', 3.8, 1.6, '', [0, 0, 3.2], 0.8), fx('explosion', 0.4, 2.0, '', [1.5, 0, -6.5], 0.8)]
      } else if (K === 'stealthNight') {
        label = '暗夜潜行刺杀'; env = 'night'; extra = { bg: '#0c1320', ground: '#1a2230', groundOpacity: 92, key: { color: '#9ec4ff', intensity: 2.8, az: 40, el: 36, castShadow: true }, fill: { color: '#3c5888', intensity: 1.1 }, rim: { color: '#6ee7ff', intensity: 2.6 }, exposure: 1.0 }
        const oA = mk('character', '', -3.4, -1.6, { name: '暗夜刺客', humanKey: 'm_suit', rotY: 80, anim: 'mocap_sneak' })
        const oB = mk('character', '', 0.6, 0, { name: '巡逻目标', humanKey: 'm_jacket', rotY: 90, anim: 'mocap_sword_idle' })
        objects = [oA, oB, mk('prop', 'lantern', -2.5, 1.6, { scale: 1.2 }), mk('prop', 'pillar', -1.2, -2.5), mk('prop', 'pillar', 2.5, 2.5), mk('prop', 'barrel', 1.5, -2.2), mk('prop', 'statue', 4.5, -3.0)]
        shotDefs = [
          { name: '高位俯拍潜行', pose: { pos: [-2.5, 6.8, 5.8], target: [-1.0, 0.8, 0], fov: 38 } },
          { name: '低机位阴影跟拍', pose: { pos: [-4.5, 0.85, 3.2], target: [-0.5, 1.0, 0], fov: 36 } },
          { name: '偷袭得手特写', pose: { pos: [0.5, 1.5, 4.2], target: [0.0, 1.15, 0], fov: 32 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 4, 'follow', 'fs', 'over', oA.id, 'shot0'), cm(4, 8, 'push', 'mcu', 'quarter', oB.id, 'shot2'), cm(8, 12, 'pull', 'fs', 'quarter', '', 'shot1')], charTracks: {
          [oA.id]: [kf(0, -3.4, 0, -1.6, 80, 'mocap_sneak'), kf(3.6, -0.6, 0, -0.2, 80, 'mocap_sneak'), kf(4.2, -0.5, 0, -0.2, 80, 'mocap_push'), kf(6.0, -0.5, 0, -0.2, 80, 'mocap_spell'), kf(7.6, -1.8, 0, -1.0, -110, 'mocap_sneak'), kf(10.5, -3.0, 0, -1.6, -110, 'mocap_sneak')],
          [oB.id]: [kf(0, 0.6, 0, 0, 90, 'mocap_sword_idle'), kf(4.4, 0.7, 0, 0, 90, 'mocap_hit'), kf(5.3, 1.3, 0, 0.3, 90, 'mocap_death'), kf(10.5, 1.3, 0, 0.3, 90, 'mocap_death')],
        } }
        fxInit = [fx('lightning', 3.8, 1.4, '', [0, 0, 4], 0.8)]
      } else if (K === 'swordFlight') {
        label = '御剑飞行破空'; env = 'day'; extra = { bg: '#1b3048', ground: '#2a4258', groundOpacity: 75, key: { color: '#e6f3ff', intensity: 4.2, az: -30, el: 48, castShadow: true }, fill: { color: '#6fa0d8', intensity: 1.5 }, rim: { color: '#8ef4ff', intensity: 4.0 }, exposure: 1.08 }
        const oA = mk('character', '', -5.5, 0, { name: '御剑仙修', humanKey: 'f_white_pony', rotY: 90, anim: 'mocap_sword_idle' })
        objects = [oA, mk('prop', 'pillar', -2.5, -3.5, { scale: 1.3 }), mk('prop', 'pillar', 0.5, 3.8, { scale: 1.4 }), mk('prop', 'pillar', 3.5, -3.2, { scale: 1.5 }), mk('prop', 'rock', -4, 4.5, { scale: 1.8 }), mk('prop', 'rock', 5.5, -5.0, { scale: 2.0 }), mk('prop', 'statue', 0, -6.5, { scale: 1.4 })]
        shotDefs = [
          { name: '峡谷穿云跟拍', pose: { pos: [-2.5, 4.2, 10.5], target: [-1.0, 2.4, 0], fov: 40 } },
          { name: '正面迎剑近景', pose: { pos: [3.2, 2.8, 6.5], target: [0.5, 2.3, 0], fov: 36 } },
          { name: '高空拉升航拍', pose: { pos: [-6.5, 9.5, 11.0], target: [2.0, 2.4, 0], fov: 42 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 4, 'follow', 'fs', 'side', oA.id, 'shot0'), cm(4, 8, 'orbitR', 'fs', 'front', oA.id, 'shot1'), cm(8, 12, 'pull', 'ws', 'over', oA.id, 'shot2')], charTracks: {
          [oA.id]: [kf(0, -5.5, 1.4, 0, 90, 'mocap_sword_idle'), kf(2.5, -1.5, 2.1, 0.2, 90, 'mocap_sword_idle'), kf(5.0, 1.5, 2.4, -0.2, 90, 'mocap_sword'), kf(7.8, 4.2, 2.3, 0, 90, 'mocap_spell'), kf(10.5, 7.0, 2.6, 0, 90, 'mocap_sword_idle')],
        } }
        fxInit = [fx('swordQi', 2.2, 1.8, oA.id), fx('swordQi', 5.2, 1.8, oA.id), fx('beam', 7.8, 2.0, oA.id)]
      } else if (K === 'leapFall') {
        label = '高台信仰之跃'; env = 'night'; extra = { bg: '#101526', ground: '#1f2738', groundOpacity: 94, key: { color: '#cfe0ff', intensity: 3.6, az: 30, el: 38, castShadow: true }, fill: { color: '#5468a8', intensity: 1.2 }, rim: { color: '#ff9b5c', intensity: 3.4 }, exposure: 1.06 }
        const oA = mk('character', '', 0, -2.6, { name: '天台飞人', humanKey: 'm_jacket', rotY: 0, anim: 'mocap_sprint' })
        objects = [oA, mk('prop', 'building', -8.5, -6, { scale: 1.4 }), mk('prop', 'building', 8.5, -5, { scale: 1.6 }), mk('prop', 'pillar', -4.5, -4.2), mk('prop', 'lamp', -3.5, 2.5), mk('prop', 'lamp', 3.5, 2.5), mk('prop', 'barrier', -2.6, -4.2)]
        shotDefs = [
          { name: '高台边缘跟拍', pose: { pos: [-4.2, 3.8, -6.5], target: [0, 2.5, -1.5], fov: 38 } },
          { name: '侧面垂直追拍', pose: { pos: [7.8, 2.5, 0.5], target: [0, 1.6, 0.5], fov: 40 } },
          { name: '地面仰拍落点', pose: { pos: [-3.2, 0.6, 7.2], target: [0, 1.1, 2.5], fov: 38 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 3, 'push', 'fs', 'low', oA.id, 'shot0'), cm(3, 7, 'follow', 'fs', 'side', oA.id, 'shot1'), cm(7, 12, 'orbitR', 'fs', 'low', oA.id, 'shot2')], charTracks: {
          [oA.id]: [kf(0, 0, 0, -3.5, 0, 'mocap_sprint'), kf(1.6, 0, 2.0, -0.6, 0, 'mocap_jump'), kf(3.2, 0, 3.2, 1.0, 0, 'mocap_jump'), kf(4.8, 0, 0, 2.4, 0, 'mocap_land'), kf(6.5, 0, 0, 3.0, 0, 'mocap_roll'), kf(8.0, 0.5, 0, 3.5, 0, 'mocap_sprint'), kf(10.5, 0.5, 0, 5.5, 0, 'mocap_sprint')],
        } }
        fxInit = [fx('shockwave', 4.8, 1.5, '', [0, 0, 2.4], 0.9)]
      } else if (K === 'reunionRun') {
        label = '久别重逢奔向你'; env = 'day'; extra = { bg: '#342b2c', ground: '#3b332f', groundOpacity: 90, key: { color: '#ffd8a8', intensity: 4.2, az: -45, el: 28, castShadow: true }, fill: { color: '#b69ab8', intensity: 1.3 }, rim: { color: '#ffc078', intensity: 3.2 }, exposure: 1.08 }
        const oA = mk('character', '', 0, 5.5, { name: '奔赴的她', humanKey: 'f_white_pony', rotY: 180, anim: 'mocap_sprint' })
        const oB = mk('character', '', 0, -2.0, { name: '等待的他', humanKey: 'm_suit', rotY: 0, anim: 'mocap_talk' })
        objects = [oA, oB, mk('prop', 'tree', -3.5, -2.5), mk('prop', 'tree', 3.5, -1.5), mk('prop', 'tree', -4.2, 3.5), mk('prop', 'bench', 2.8, -2.8), mk('prop', 'lamp', -2.8, 1.5), mk('prop', 'lamp', 2.8, 3.5)]
        shotDefs = [
          { name: '暖光纵深缓推', pose: { pos: [1.2, 1.7, 11.5], target: [0, 1.2, 1.5], fov: 36 } },
          { name: '奔跑侧面跟拍', pose: { pos: [6.5, 1.5, 2.5], target: [0, 1.1, 1.5], fov: 38 } },
          { name: '双人近景交流', pose: { pos: [-2.8, 1.55, 2.8], target: [0, 1.25, -0.6], fov: 32 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 4, 'push', 'fs', 'front', oB.id, 'shot0'), cm(4, 8, 'slideR', 'ms', 'side', oA.id, 'shot1'), cm(8, 12, 'pull', 'ms', 'quarter', '', 'shot2')], charTracks: {
          [oA.id]: [kf(0, 0, 0, 5.5, 180, 'mocap_sprint'), kf(3.6, 0, 0, -0.8, 180, 'mocap_talk'), kf(5.6, 0, 0, -0.8, 180, 'mocap_push'), kf(7.5, 0, 0, -0.8, 180, 'mocap_dance'), kf(10.5, 0, 0, -0.8, 180, 'mocap_talk')],
          [oB.id]: [kf(0, 0, 0, -2.0, 0, 'mocap_talk'), kf(3.8, 0, 0, -1.4, 0, 'mocap_push'), kf(6.0, 0, 0, -1.6, 0, 'mocap_talk'), kf(8.5, 0, 0, -1.6, 0, 'mocap_sword_idle')],
        } }
      } else if (K === 'danceStage') {
        label = '霓虹舞台独舞'; env = 'night'; extra = { bg: '#170d2c', ground: '#24163d', groundOpacity: 94, key: { color: '#e8d8ff', intensity: 4.0, az: 0, el: 50, castShadow: true }, fill: { color: '#ff6ad5', intensity: 1.6 }, rim: { color: '#5ce1ff', intensity: 4.5 }, exposure: 1.1 }
        const oA = mk('character', '', 0, 0, { name: '舞台领舞', humanKey: 'f_white_pony', rotY: 0, anim: 'mocap_dance' })
        objects = [oA, mk('prop', 'pillar', -4.2, -3.5), mk('prop', 'pillar', 4.2, -3.5), mk('prop', 'lamp', -3.5, 2.5), mk('prop', 'lamp', 3.5, 2.5), mk('prop', 'statue', -5.5, 1)]
        shotDefs = [
          { name: '舞台正面中景', pose: { pos: [0, 1.5, 6.8], target: [0, 1.1, 0], fov: 38 } },
          { name: '霓虹环绕机位', pose: { pos: [4.8, 1.8, 5.2], target: [0, 1.1, 0], fov: 36 } },
          { name: '全景拉远机位', pose: { pos: [0, 3.2, 11.5], target: [0, 1.2, 0], fov: 40 } },
        ]
        tlInit = { duration: 12, camMoves: [cm(0, 4, 'orbitL', 'ms', 'front', oA.id, 'shot0'), cm(4, 8, 'orbitR', 'fs', 'quarter', oA.id, 'shot1'), cm(8, 12, 'pull', 'ws', 'front', '', 'shot2')], charTracks: {
          [oA.id]: [kf(0, 0, 0, 0, 0, 'mocap_dance'), kf(2.5, -0.6, 0, 0.2, -30, 'mocap_dance'), kf(4.2, 0.4, 0, 0, 20, 'mocap_push'), kf(6.2, 0, 0, -0.3, 0, 'mocap_dance'), kf(8.2, 0, 0, 0, 0, 'mocap_spell'), kf(9.8, 0, 0, 0, 0, 'mocap_dance')],
        } }
        fxInit = [fx('shockwave', 1.2, 1.4, '', [0, 0, 0], 0.8), fx('shockwave', 4.2, 1.5, '', [0, 0, 0], 1.0), fx('shockwave', 8.2, 1.6, '', [0, 0, 0], 1.2), fx('beam', 5.0, 2.4, oA.id)]
      }
      wantStyle = '电影级动作大片质感，真实物理光影与人物运动，紧张紧凑的戏剧节奏，高细节场景'
    }
    if (key === 'fxSwordQi' || key === 'fxBlastRun' || key === 'fxStormGod') {
      fxInit = []
      const kf = (time, x, y, z, rotY, anim) => ({ id: uid('kf'), time, pos: [x, y, z], rotY, anim })
      const cm = (start, end, move, sizeKey, angleKey, subjectId, camId) => ({ id: uid('cm'), start, end, move, sizeKey, angleKey, subjectId: subjectId || '', camId: camId || 'shot0' })
      const fx = (type, start, duration, bindCharId, pos, scale) => ({ id: uid('fx'), type, start, duration, bindCharId: bindCharId || '', pos: pos || [0, 0, 0], rotY: 0, scale: scale || 1, followRot: true })
      if (key === 'fxSwordQi') {
        label = '剑气纵横（真动捕+剑气万剑）'; env = 'night'
        extra = { bg: '#121722', ground: '#262b36', groundOpacity: 88, key: { color: '#d8e8ff', intensity: 3.6, az: -35, el: 42, castShadow: true }, fill: { color: '#6c82c8', intensity: 1.2 }, rim: { color: '#8fb8ff', intensity: 3.6 }, exposure: 1.06 }
        const oA = mk('character', '', -1.8, 0, { name: '持剑剑客', humanKey: 'm_suit', color: '#6c8cff', rotY: 90, anim: 'mocap_sword_idle' })
        const oB = mk('character', '', 2.4, 0, { name: '对手侠士', humanKey: 'm_shirt', color: '#ff6b7a', rotY: -90, anim: 'mocap_sword_idle' })
        objects = [oA, oB, mk('prop', 'pillar', -4.6, -3.2), mk('prop', 'pillar', 4.8, -3.2), mk('prop', 'pillar', -5.2, 1.2), mk('prop', 'pillar', 5.4, 1.4), mk('prop', 'rock', -3.4, 2.6), mk('prop', 'lantern', -3.2, -1.6, { scale: 1.3 }), mk('prop', 'lantern', 3.6, -1.6, { scale: 1.3 })]
        shotDefs = [
          { name: '全景交代机位', pose: { pos: [0.4, 2.1, 10.2], target: [0.4, 1.2, 0], fov: 40 } },
          { name: '侧面交锋跟拍', pose: { pos: [0.4, 1.6, 8.6], target: [0.4, 1.2, 0], fov: 40 } },
          { name: '低机位仰拍', pose: { pos: [-0.5, 0.75, 4.2], target: [0.5, 1.35, 0], fov: 36 } },
        ]
        wantStyle = '超写实仙侠武侠电影，侠客真气外放，凌厉剑气斩破长空，漫天飞剑齐射，尘土碎石飞溅，电影级光效与运动模糊'
        tlInit = { duration: 12, camMoves: [
          cm(0, 4, 'push', 'fs', 'front', '', 'shot0'), cm(4, 8, 'orbitR', 'fs', 'quarter', oA.id, 'shot1'), cm(8, 12, 'pull', 'ws', 'low', '', 'shot0'),
        ], charTracks: {
          [oA.id]: [kf(0, -1.8, 0, 0, 90, 'mocap_spell_idle'), kf(1.5, -1.8, 0, 0, 90, 'mocap_spell'), kf(3.3, -1.8, 0, 0, 90, 'mocap_sword_idle'), kf(4.2, -1.8, 0, 0, 90, 'mocap_sword'), kf(5.8, -1.8, 0, 0, 90, 'mocap_spell'), kf(8.5, -1.8, 0, 0, 90, 'mocap_sword_idle')],
          [oB.id]: [kf(0, 2.4, 0, 0, -90, 'mocap_sword_idle'), kf(1.8, 2.8, 1.2, 0.3, -90, 'mocap_jump'), kf(3.4, 2.8, 0, 0.4, -90, 'mocap_land'), kf(5.0, 2.0, 0, 0.1, -90, 'mocap_sword'), kf(6.8, 3.0, 0, 0, -90, 'mocap_hit'), kf(8.0, 4.2, 0, 0, -90, 'mocap_death')],
        } }
        fxInit = [fx('swordQi', 1.4, 1.8, oA.id), fx('swordQi', 3.9, 1.8, oA.id), fx('swordRain', 5.6, 3.8, oA.id), fx('shockwave', 7.2, 1.6, oA.id)]
      } else if (key === 'fxBlastRun') {
        label = '爆裂突围（翻滚+爆破雷电）'; env = 'night'
        extra = { bg: '#0c101c', ground: '#1b2130', groundOpacity: 92, key: { color: '#bcd2ff', intensity: 3.2, az: -45, el: 40, castShadow: true }, fill: { color: '#4c5c88', intensity: 1.1 }, rim: { color: '#ff9b50', intensity: 3.4 }, exposure: 1.06 }
        const oA = mk('character', '', 0, -4, { name: '突围主角', humanKey: 'm_jacket', color: '#6c8cff', rotY: 0, anim: 'mocap_sprint' })
        objects = [oA, mk('prop', 'lamp', -3.6, -5), mk('prop', 'lamp', 3.6, -3), mk('prop', 'lamp', -3.6, 2), mk('prop', 'lamp', 3.6, 4), mk('prop', 'barrier', -2.4, -0.8), mk('prop', 'barrier', 2.8, 1.5), mk('prop', 'car', -4.2, 4.5, { rotY: 25 }), mk('prop', 'building', -9, -6), mk('prop', 'building', 9, -4), mk('prop', 'building', -10, 5), mk('prop', 'building', 10, 6)]
        shotDefs = [
          { name: '侧向追逐跟拍', pose: { pos: [6.2, 1.6, 0], target: [0, 1.2, 0], fov: 38 } },
          { name: '正面迎拍突围', pose: { pos: [0, 1.4, 8.5], target: [0, 1.2, 0], fov: 36 } },
          { name: '高位俯视全场', pose: { pos: [4.5, 6.5, 4.5], target: [0, 0.8, 0], fov: 40 } },
        ]
        wantStyle = '超写实好莱坞动作大片，街头爆破突围，气浪冲击波与碎石飞溅，天雷轰击，紧张高速运动镜头'
        tlInit = { duration: 12, camMoves: [
          cm(0, 4, 'follow', 'fs', 'side', oA.id, 'shot0'), cm(4, 8, 'push', 'fs', 'front', oA.id, 'shot1'), cm(8, 12, 'orbitL', 'ws', 'over', oA.id, 'shot0'),
        ], charTracks: {
          [oA.id]: [kf(0, 0, 0, -4, 0, 'mocap_sprint'), kf(2.0, 0, 0, -1.5, 0, 'mocap_roll'), kf(3.5, 0, 0, 1.2, 0, 'mocap_sprint'), kf(5.4, 0, 0, 3.4, 0, 'mocap_cross'), kf(6.8, 0, 0, 4.0, 0, 'mocap_spell'), kf(9.2, 0, 0, 4.2, 0, 'mocap_aim')],
        } }
        fxInit = [fx('explosion', 0.6, 2.5, '', [2.6, 0, -3.2], 1.1), fx('shockwave', 2.2, 1.8, '', [0, 0, -1.5], 1), fx('explosion', 4.2, 2.5, '', [-3.0, 0, 2.2], 1.2), fx('lightning', 6.6, 2.2, '', [0, 0, 8], 1.1)]
      } else {
        label = '风暴法相（浮空御雷+光柱）'; env = 'night'
        extra = { bg: '#14112a', ground: '#252240', groundOpacity: 88, key: { color: '#dcd0ff', intensity: 3.5, az: 30, el: 48, castShadow: true }, fill: { color: '#6c5cb8', intensity: 1.3 }, rim: { color: '#7de8ff', intensity: 3.8 }, exposure: 1.08 }
        const oA = mk('character', '', 0, 0, { name: '法相宗师', humanKey: 'f_white_pony', color: '#7de8ff', rotY: 0, anim: 'mocap_spell_idle' })
        objects = [oA, mk('prop', 'pillar', -4.4, -3.6, { scale: 1.2 }), mk('prop', 'pillar', 4.4, -3.6, { scale: 1.2 }), mk('prop', 'pillar', -4.8, 3.6, { scale: 1.2 }), mk('prop', 'pillar', 4.8, 3.6, { scale: 1.2 }), mk('prop', 'statue', -3.2, -4.5, { scale: 1.2 }), mk('prop', 'statue', 3.2, -4.5, { scale: 1.2 })]
        shotDefs = [
          { name: '法相全景正面', pose: { pos: [-7.6, 2.8, 11.2], target: [0.5, 1.9, 0], fov: 38 } },
          { name: '低角度环绕仰拍', pose: { pos: [-6.4, 1.3, 9.2], target: [0, 1.9, 0], fov: 38 } },
          { name: '近景手部特写位', pose: { pos: [1.8, 1.9, 3.2], target: [0, 1.9, 0], fov: 32 } },
        ]
        wantStyle = '超写实仙侠史诗大片，宗师凌空悬浮施法，护体罡气罩与龙卷风暴环绕，高能真气光柱轰击与九天神雷劈落，电影级特效'
        tlInit = { duration: 12, camMoves: [
          cm(0, 4, 'orbitL', 'fs', 'quarter', '', 'shot0'), cm(4, 8, 'push', 'fs', 'low', oA.id, 'shot0'), cm(8, 12, 'pull', 'ws', 'front', '', 'shot2'),
        ], charTracks: {
          [oA.id]: [kf(0, 0, 0.2, 0, 0, 'mocap_spell_idle'), kf(2.2, 0, 1.15, 0, 0, 'mocap_spell_idle'), kf(4.8, 0, 1.15, 0, 0, 'mocap_spell'), kf(7.0, 0, 1.15, 0, 0, 'mocap_spell'), kf(9.2, 0, 0, 0, 0, 'mocap_land')],
        } }
        fxInit = [fx('shield', 0.2, 5.2, oA.id), fx('tornado', 1.4, 6.6, '', [0, 0, 0], 1), Object.assign(fx('beam', 4.7, 2.3, oA.id), { rotY: 38 }), fx('lightning', 6.8, 2.4, '', [0, 0, 6.5], 1.1)]
      }
    }
    if (!shotDefs.length) return
    const pr = D3_ENV_PRESETS[env]
    const cameras = shotDefs.map(s => ({ id: uid('c'), name: s.name, ...s.pose }))
    const tlResolved = tlInit ? { ...tlInit, camMoves: tlInit.camMoves.map(m => ({ ...m, camId: (typeof m.camId === 'string' && m.camId.indexOf('shot') === 0) ? ((cameras[Number(m.camId.slice(4))] || cameras[0] || {}).id || '') : m.camId })) } : null
    const next = { ...sc, env, bg: extra.bg || pr.bg, ground: extra.ground || pr.ground, groundOpacity: extra.groundOpacity !== undefined ? extra.groundOpacity : sc.groundOpacity, key: { ...(sc.key || {}), color: extra.key?.color || pr.key, intensity: extra.key?.intensity || pr.keyI, az: extra.key?.az ?? pr.keyAz, el: extra.key?.el ?? pr.keyEl, castShadow: extra.key?.castShadow !== false }, fill: extra.fill || { color: pr.fill, intensity: pr.fillI }, rim: extra.rim || { color: pr.rim, intensity: pr.rimI }, objects, cameras, activeCam: cameras[0].id, ...extra, timeline: tlResolved || { duration: 10, camMoves: [], charTracks: {} }, fxEvents: fxInit || [], ...(wantStyle ? { stylePrompt: wantStyle } : {}) }
    // extra 里的 key/fill/rim 已完整给出，确保浅合并后不被 ...extra 中的部分字段覆盖缺失
    next.key = extra.key || next.key; next.fill = extra.fill || next.fill; next.rim = extra.rim || next.rim
    update(next)
    setSel(null); setLTab(tlInit ? 'scene' : 'camera')
    if (tlInit) {
      setMode('static')
      setTlOpen(true); setTlCamView(true); setPlaying(false); setPlayT(0); setSelMoveId(''); setSelKf(null)
      tlLiveRef.current = { playing: false, t: 0, preview: true, camPreview: true }
      setView('director')
      setStatus('已套用「' + label + '」：场景、灯光与 ' + tlInit.duration + ' 秒预演时间轴已就绪！点底部「▶ 播放」看整场戏，点「按时间轴出分镜段」一键拆成带运镜提示词的视频镜头到画布')
    } else {
      setView(cameras[0].id)
      setStatus('已套用「' + label + '」：自动摆好了 ' + objects.length + ' 个对象与 ' + cameras.length + ' 个经典机位')
    }
  }

  /* ---------------- 时间轴与运镜系统（人物关键帧 + 运镜片段 + 实时预演 + 按段导出视频分镜） ---------------- */
  const [clayMode, setClayMode] = useState(false)
  const [mocapReady, setMocapReady] = useState(false)
  useEffect(() => { ensureMocapPack().then(() => setMocapReady(true)) }, [])
  const [actCat, setActCat] = useState('all')
  const [selFxId, setSelFxId] = useState('')
  const [fxAddSec, setFxAddSec] = useState(0)
  const [fxBindId, setFxBindId] = useState('')
  const [mp4Modal, setMp4Modal] = useState(false)
  const [noviceMode, setNoviceMode] = useState(true)
  const [guideStep, setGuideStep] = useState(1)
  const [tplCat, setTplCat] = useState('all')
  const [guideAnimSec, setGuideAnimSec] = useState(0)
  const [guideAnimDur, setGuideAnimDur] = useState(3)
  const [sbOpen, setSbOpen] = useState(false)
  const [sbList, setSbList] = useState([])
  const [sbBusy, setSbBusy] = useState(false)
  const [sbMinimize, setSbMinimize] = useState(false)
  const [sbOnlyImage, setSbOnlyImage] = useState(false)
  const [sbProg, setSbProg] = useState('')
  const [mp4Dur, setMp4Dur] = useState(6)
  const [mp4Mode, setMp4Mode] = useState('white')
  const [exportProg, setExportProg] = useState(null)
  const exportBusyRef = useRef(false)
  const [tlOpen, setTlOpen] = useState(false)
  const [recTl, setRecTl] = useState(false)
  const recTlRef = useRef(null)
  const [tlCamView, setTlCamView] = useState(true)   // 预览运镜时镜头是否按时间轴机位取景
  const [playing, setPlaying] = useState(false)
  const [playT, setPlayT] = useState(0)
  const [selMoveId, setSelMoveId] = useState('')
  const [selKf, setSelKf] = useState(null)           // { oid, id }
  const [tlCharId, setTlCharId] = useState('')
  const tlData = d3GetTl(sc)
  const activeMoveSeg = tlData.camMoves.find(m => playT >= m.start && playT < m.end)
  const tlTrackCharId = (tlCharId && curObjs.some(o => o.id === tlCharId && o.kind === 'character')) ? tlCharId : ((sel && sel.kind === 'object' && curObjs.some(o => o.id === sel.id && o.kind === 'character')) ? sel.id : (curObjs.find(o => o.kind === 'character') || {}).id || '')
  const tlTrackChar = curObjs.find(o => o.id === tlTrackCharId)
  const exitTlToFreeCam = (nextView) => {
    tlLiveRef.current = { ...tlLiveRef.current, playing: false, preview: false, camPreview: false }
    setPlaying(false)
    setTlCamView(false)
    setView(nextView)
    if (nextView === 'director') setSel(null)
  }
  const tlTrackRef = useRef(null)

  useEffect(() => {
    if (!tlOpen) return
    const id = setInterval(() => {
      const r = tlLiveRef.current
      setPlayT(prev => (Math.abs(prev - r.t) > 0.015 ? r.t : prev))
    }, 70)
    return () => clearInterval(id)
  }, [tlOpen])

  useEffect(() => {
    // 组件卸载或关闭导演台时确保时间轴循环不残留状态
    if (!tlOpen) { tlLiveRef.current.playing = false; tlLiveRef.current.preview = false; setPlaying(false) }
  }, [tlOpen])

  useEffect(() => {
    const E = engineRef.current
    if (E && E.setClayMode) E.setClayMode(clayMode)
  }, [clayMode])

  const saveTl = (nextTl) => update(s => ({ ...s, timeline: nextTl }))

  const openTimeline = () => {
    setMode('static')
    setTlOpen(true); setTlCamView(true)
    tlLiveRef.current = { ...tlLiveRef.current, preview: true, camPreview: true, t: playT, playing: false }
    setPlaying(false)
  }
  const closeTimeline = () => {
    tlLiveRef.current = { ...tlLiveRef.current, playing: false, preview: false, camPreview: false, t: 0 }
    setPlaying(false); setPlayT(0); setTlOpen(false); setSelMoveId(''); setSelKf(null)
  }
  const seekTo = (tSec) => {
    const nt = Math.max(0, Math.min(tlData.duration, Number(tSec) || 0))
    tlLiveRef.current = { ...tlLiveRef.current, t: nt, preview: true }
    setPlayT(nt)
  }
  const togglePlay = () => {
    if (!tlOpen) openTimeline()
    setMode('static')
    const tl = d3GetTl(scRef.current)
    let nt = tlLiveRef.current.t
    if (!tlLiveRef.current.playing && nt >= tl.duration - 0.05) nt = 0
    const nextP = !tlLiveRef.current.playing
    tlLiveRef.current = { ...tlLiveRef.current, playing: nextP, preview: true, camPreview: true, t: nt }
    setPlayT(nt); setPlaying(nextP); setTlCamView(true)
  }
  const resetPlay = () => {
    tlLiveRef.current = { ...tlLiveRef.current, playing: false, t: 0, preview: false, camPreview: false }
    setPlaying(false); setPlayT(0)
  }

  const patchMove = (id, patch) => {
    saveTl({ ...tlData, camMoves: tlData.camMoves.map(m => {
      if (m.id !== id) return m
      const nm = { ...m, ...patch }
      nm.start = Math.max(0, Math.min(tlData.duration - 0.5, Number(nm.start) || 0))
      nm.end = Math.max(nm.start + 0.5, Math.min(tlData.duration, Number(nm.end) || (nm.start + 3)))
      return nm
    }) })
  }
  const delMove = (id) => { saveTl({ ...tlData, camMoves: tlData.camMoves.filter(m => m.id !== id) }); if (selMoveId === id) setSelMoveId('') }
  const addMoveAt = (startSec, moveType, lenSec = 3) => {
    const dur = tlData.duration
    let st = Math.max(0, Math.min(dur - 0.5, Number(startSec) || 0))
    // 若落点已在某段内部，自动顺延到最后一段末尾，避免重叠
    for (let pass = 0; pass < 12; pass++) {
      const hit = tlData.camMoves.find(m => st >= m.start - 0.01 && st < m.end - 0.05)
      if (!hit) break
      st = hit.end
    }
    if (st >= dur - 0.2) { setStatus('当前时间点附近运镜段已排满：可调大总时长，或把游标移到前面空白处再加'); return }
    const en = Math.min(dur, st + Math.max(0.5, Number(lenSec) || 3))
    const nm = { id: uid('cm'), start: +st.toFixed(1), end: +en.toFixed(1), move: D3_MOVE_INFO[moveType] ? moveType : 'push', sizeKey: 'ms', angleKey: 'quarter', subjectId: tlTargetCharId() || '', camId: '' }
    saveTl({ ...tlData, camMoves: [...tlData.camMoves, nm].sort((a, b) => a.start - b.start) })
    setSelMoveId(nm.id); seekTo(nm.start)
    setStatus(`已添加运镜「${(D3_MOVE_INFO[nm.move] || {}).zh}」（${nm.start}s ~ ${nm.end.toFixed(1)}s），下方可改景别与角度`)
  }

  const tlTargetCharId = () => {
    const curChars = (sc.objects || []).filter(o => o.kind === 'character')
    if (selObj && selObj.kind === 'character') return selObj.id
    if (tlCharId && curChars.some(o => o.id === tlCharId)) return tlCharId
    return curChars.length ? curChars[0].id : ''
  }
  const recordKeyframe = (tSec, customPos) => {
    const oid = tlTargetCharId()
    const o = curObjs.find(x => x.id === oid)
    if (!o) { setStatus('请先添加一个角色再记录关键帧'); return }
    const t = Math.max(0, Math.min(tlData.duration, +Number(tSec || 0).toFixed(2)))
    const pos = customPos ? [...customPos] : [Number(o.pos?.[0]) || 0, Number(o.pos?.[1]) || 0, Number(o.pos?.[2]) || 0]
    const kf = { id: uid('kf'), time: t, pos, rotY: Number(o.rotY) || 0, anim: o.anim || 'idle' }
    const oldArr = (tlData.charTracks[oid] || []).filter(k => Math.abs(k.time - t) >= 0.05)
    saveTl({ ...tlData, charTracks: { ...tlData.charTracks, [oid]: [...oldArr, kf].sort((a, b) => a.time - b.time) } })
    setTlCharId(oid); setSelKf({ oid, id: kf.id })
    setStatus(`已在第 ${t}s 记录「${o.name}」的关键帧（位置 + 动作：${(CHAR_ANIMS.find(a => a[0] === kf.anim) || [])[1] || kf.anim}）`)
  }
  const patchKeyframe = (oid, kfId, patch) => {
    const arr = (tlData.charTracks[oid] || []).map(k => {
      if (k.id !== kfId) return k
      const nk = { ...k, ...patch }
      nk.time = Math.max(0, Math.min(tlData.duration, Number(nk.time) || 0))
      return nk
    }).sort((a, b) => a.time - b.time)
    saveTl({ ...tlData, charTracks: { ...tlData.charTracks, [oid]: arr } })
  }
  const delKeyframe = (oid, kfId) => {
    saveTl({ ...tlData, charTracks: { ...tlData.charTracks, [oid]: (tlData.charTracks[oid] || []).filter(k => k.id !== kfId) } })
    if (selKf && selKf.id === kfId) setSelKf(null)
  }
  const applyFrameToScene = () => {
    const t = tlLiveRef.current.t
    const chars = curObjs.filter(o => o.kind === 'character' || o.kind === 'model')
    let changed = 0
    const nextObjs = curObjs.map(o => {
      if (o.kind !== 'character' && o.kind !== 'model') return o
      const st = d3EvalCharPose(o, (tlData.charTracks || {})[o.id], t)
      if (!st) return o
      changed++
      return { ...o, pos: st.pos.map(v => +v.toFixed(2)), rotY: +Number(st.rotY).toFixed(1), anim: st.anim }
    })
    if (!changed) { setStatus('当前秒数还没有角色关键帧可应用（先在轨道上记录几个关键帧吧）'); return }
    update(s => ({ ...s, objects: nextObjs }))
    resetPlay()
    setStatus(`已把第 ${t.toFixed(1)} 秒的人物站位与动作应用为场景当前摆放，现在可直接「出镜头到画布」`)
  }

  const autoDemoTimeline = () => {
    const chars = curObjs.filter(o => o.kind === 'character')
    if (!chars.length) { setStatus('先添加角色，再用一键排戏'); return }
    const basePos = chars.map(o => [Number(o.pos?.[0]) || 0, Number(o.pos?.[1]) || 0, Number(o.pos?.[2]) || 0])
    const tracks = {}
    chars.slice(0, 4).forEach((o, idx) => {
      const bp = basePos[idx]
      const dir = idx % 2 === 0 ? 1 : -1
      tracks[o.id] = [
        { id: uid('kf'), time: 0, pos: [bp[0], bp[1], bp[2]], rotY: Number(o.rotY) || 0, anim: 'idle' },
        { id: uid('kf'), time: 3.5, pos: [+(bp[0] + dir * 1.2).toFixed(2), bp[1], +(bp[2] + 0.6).toFixed(2)], rotY: Number(o.rotY) || 0, anim: chars.length > 1 ? 'punch' : 'walk' },
        { id: uid('kf'), time: 7, pos: [+(bp[0] + dir * 0.8).toFixed(2), bp[1], +(bp[2] + 1.1).toFixed(2)], rotY: Number(o.rotY) || 0, anim: chars.length > 1 ? 'kick' : 'arms' },
        { id: uid('kf'), time: 11, pos: [bp[0], bp[1], bp[2]], rotY: Number(o.rotY) || 0, anim: 'idle' },
      ]
    })
    const cm = [
      { id: uid('cm'), start: 0, end: 4, move: 'push', sizeKey: 'ms', angleKey: 'quarter', subjectId: '', camId: '' },
      { id: uid('cm'), start: 4, end: 8, move: 'orbitR', sizeKey: 'fs', angleKey: 'side', subjectId: '', camId: '' },
      { id: uid('cm'), start: 8, end: 12, move: 'pull', sizeKey: 'ws', angleKey: 'front', subjectId: '', camId: '' },
    ]
    saveTl({ duration: 12, camMoves: cm, charTracks: tracks })
    setTlOpen(true); setTlCamView(true); tlLiveRef.current = { playing: false, t: 0, preview: true, camPreview: true }
    setPlayT(0); setPlaying(false); setSelMoveId('')
    setStatus('已生成 12 秒示例时间轴（3 段运镜 + 角色走位与动作），点「▶ 播放」看效果，再按你的想法改时间或动作')
  }

  // 按时间轴拆成镜头段批量输出到画布（带该段起始参考图、运镜英文提示词、分段动作剧本与对应视频时长）
  const doExportTimeline = async () => {
    const E = engineRef.current
    if (!E || busy) return
    resetPlay()
    setBusy(true)
    try {
      const [W, H] = outSize()
      const tl = d3GetTl(scRef.current)
      const scNow = scRef.current
      let segs = []
      if (tl.camMoves.length) {
        tl.camMoves.forEach(m => {
          const span = m.end - m.start
          if (span <= 10) segs.push({ s0: m.start, s1: m.end, moveKey: m.move })
          else { for (let x = m.start; x < m.end - 0.1; x += 5) segs.push({ s0: x, s1: Math.min(m.end, x + 5), moveKey: m.move }) }
        })
      } else {
        const step = 4
        for (let x = 0; x < tl.duration - 0.05; x += step) segs.push({ s0: x, s1: Math.min(tl.duration, x + step), moveKey: 'fixed' })
      }
      segs = segs.slice(0, 30)
      const baseCam = (curCams.find(c => c.id === (view !== 'director' ? view : '')) || curCams[0] || { pos: [4.5, 2, 5.5], target: [0, 1.1, 0], fov: 35 })
      let ok = 0
      for (let i = 0; i < segs.length; i++) {
        const sg = segs[i]
        const durSec = Math.max(3, Math.min(15, Math.round(sg.s1 - sg.s0)))
        const tRef = sg.s0 + Math.min(0.08, (sg.s1 - sg.s0) * 0.1)
        const charStates = {}
        curObjs.forEach(o => {
          if (o.kind === 'character' || o.kind === 'model') {
            const st = d3EvalCharPose(o, (tl.charTracks || {})[o.id], tRef)
            if (st) charStates[o.id] = st
          }
        })
        const scSnap = { ...scNow, objects: scNow.objects.map(o => charStates[o.id] ? { ...o, pos: charStates[o.id].pos, rotY: charStates[o.id].rotY, anim: charStates[o.id].anim } : o) }
        const mPose = tl.camMoves.length ? d3ComputeMovePose(scSnap, tl, tRef, d3ComputeCameraPose, charStates) : null
        const camPose = mPose ? { pos: mPose.pos, target: mPose.target, fov: mPose.fov } : { pos: baseCam.pos, target: baseCam.target, fov: baseCam.fov || 35 }
        const info = d3AnalyzeShot(scSnap, camPose, aspect, scNow.stylePrompt || '')
        const moveInfo = D3_MOVE_INFO[sg.moveKey] || D3_MOVE_INFO.fixed
        const actDesc = d3DescribeSegmentActions(scNow, tl, sg.s0, sg.s1)
        const actionEn = actDesc.enText || 'characters perform subtle natural motion consistent with the reference pose'
        let enPrompt = info.en.replace('Keep the exact framing, camera perspective and character placement matching the reference layout.', 'Start from the reference first-frame composition, then smoothly perform the specified camera movement and timed character actions. Keep character faces, outfits and scene layout consistent throughout.')
        enPrompt += `. Camera movement (${sg.s0.toFixed(1)}s-${sg.s1.toFixed(1)}s): ${moveInfo.en}. Timed character actions: ${actionEn}. Smooth natural motion, 24fps cinematic motion blur.`
        const zhPrompt = [
          `时间轴镜头段 ${i + 1}/${segs.length}（第 ${sg.s0.toFixed(1)}~${sg.s1.toFixed(1)} 秒 · 建议时长 ${durSec}s）`,
          `运镜方式：${moveInfo.zh}`,
          actDesc.zhLines.length ? `人物动作时间表：\n${actDesc.zhLines.join('\n')}` : '人物动作：按参考图姿态做自然微动',
          '—— 以下为画面构图与光影分析 ——',
          info.zh,
        ].join('\n')
        const dataUrl = (E.renderPoseAt && E.renderPoseAt(camPose, charStates, tRef, W, H)) || E.renderShot(camPose, W, H)
        ok++
        if (onOutput) await onOutput(dataUrl, {
          name: `${moveInfo.zh} ${sg.s0.toFixed(0)}-${sg.s1.toFixed(0)}s`, aspect,
          prompt: enPrompt, promptZh: zhPrompt,
          createShotNode: !onlyImage, batchIndex: i, duration: durSec,
        })
        await new Promise(r => setTimeout(r, 180))
      }
      setStatus(`已按时间轴拆出 ${ok} 个镜头段到画布！每段已自动配好「起始构图参考图 + 运镜英文提示词 + 分秒动作剧本 + ${onlyImage ? '' : '对应视频时长'}」，关闭导演台即可逐个生成视频`)
    } catch (e) { setStatus('时间轴导出失败：' + (e.message || e)) }
    setBusy(false)
  }

  /* 录制时间轴运镜与人物动作视频（WebM），用于动作参考视频或视频生视频 */
  const stopRecordTimeline = () => {
    const r = recTlRef.current
    if (r && r.rec && r.rec.state !== 'inactive') { try { r.rec.stop() } catch (e) {} }
  }
  const startRecordTimeline = () => {
    if (recTlRef.current) { stopRecordTimeline(); return }
    const cv = mountRef.current && mountRef.current.querySelector('canvas')
    if (!cv || typeof MediaRecorder === 'undefined') { setStatus('当前浏览器不支持画布视频录制'); return }
    const dur = d3GetTl(scRef.current).duration
    setMode('static'); setSplit(false)
    setTlOpen(true); setTlCamView(true)
    tlLiveRef.current = { ...tlLiveRef.current, playing: true, t: 0, preview: true, camPreview: true }
    setPlayT(0); setPlaying(true)
    const stream = cv.captureStream(30)
    const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
    const mime = types.find(tp => MediaRecorder.isTypeSupported(tp)) || ''
    let rec
    try { rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8000000 } : undefined) }
    catch (e) { setStatus('启动录制失败：' + (e.message || e)); return }
    const chunks = []
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data) }
    rec.onstop = () => {
      const st = recTlRef.current
      if (st && st.timer) clearInterval(st.timer)
      if (st && st.t0timer) clearInterval(st.t0timer)
      recTlRef.current = null
      setRecTl(false)
      try { tlLiveRef.current.playing = false; setPlaying(false) } catch (e) {}
      const blob = new Blob(chunks, { type: mime || 'video/webm' })
      if (blob.size < 1024) { setStatus('录制的视频为空，请重试'); return }
      const ext = mime.includes('mp4') ? 'mp4' : 'webm'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `导演台${clayMode ? '白模' : '真人'}动作运镜-${dur}s.${ext}`
      document.body.appendChild(a); a.click()
      setTimeout(() => { try { document.body.removeChild(a); URL.revokeObjectURL(url) } catch (e) {} }, 4000)
      setStatus(`已录好 ${dur} 秒${clayMode ? '白模' : '动作'}运镜视频（约 ${(blob.size / 1024 / 1024).toFixed(1)}MB）并开始下载！可直接拖入画布或作为「动作参考/参考视频」使用`)
    }
    recTlRef.current = { rec }
    setRecTl(true)
    setStatus(`开始录制 0~${dur} 秒${clayMode ? '白模' : ''}时间轴画面…录制期间请保持窗口在前台不要切走，播完一遍自动保存下载（也可随时点「停止并保存」）`)
    rec.start(200)
    const timer = setInterval(() => {
      if (tlLiveRef.current.t >= dur - 0.06 || tlLiveRef.current.t < 0.15) {
        // 播完一轮（t 回到开头说明循环了一次）
        if (tlLiveRef.current.t < 0.15 && performance.now() - (recTlRef.current?._startTs || 0) > 800) stopRecordTimeline()
        else if (tlLiveRef.current.t >= dur - 0.06) stopRecordTimeline()
      }
    }, 80)
    recTlRef.current._startTs = performance.now()
    recTlRef.current.timer = timer
  }

  /* ---------------- 3D 特效预演时间轨管理 + 逐帧精确导出标准白模/特效视频 ---------------- */
  const curFxList = sc.fxEvents || []
  const selFx = curFxList.find(e => e.id === selFxId) || null
  const addFxEvent = (typeKey, atSec) => {
    const spec = D3_FX_TYPES.find(x => x.key === typeKey) || D3_FX_TYPES[0]
    const start = Math.max(0, Number(atSec !== undefined ? atSec : fxAddSec) || 0)
    const bindId = fxBindId || ''
    let pos = [0, 0, 0]
    if (!bindId && selObj && selObj.kind === 'character') pos = [Number(selObj.pos?.[0]) || 0, 0, Number(selObj.pos?.[2]) || 0]
    const ev = { id: uid('fx'), type: typeKey, start: +start.toFixed(2), duration: spec.dur, pos, rotY: 0, scale: 1, bindCharId: bindId, followRot: true }
    update(s => ({ ...s, fxEvents: [...(s.fxEvents || []), ev] }))
    setTlOpen(true)
    setSelFxId(ev.id); setSelMoveId(''); setSelKf(null)
    tlLiveRef.current = { ...tlLiveRef.current, t: start, preview: true, playing: false, camPreview: true }
    setPlayT(start)
    setStatus('已添加「' + spec.label + '」到第 ' + start.toFixed(1) + ' 秒（时长 ' + spec.dur + 's），可在底部「✦ 特效」轨道下方调整秒数、位置与绑定角色')
  }
  const patchFx = (id, patch) => {
    update(s => ({ ...s, fxEvents: (s.fxEvents || []).map(e => e.id === id ? { ...e, ...patch } : e) }), true)
  }
  const delFx = (id) => {
    update(s => ({ ...s, fxEvents: (s.fxEvents || []).filter(e => e.id !== id) }))
    if (selFxId === id) setSelFxId('')
  }

  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = filename
    document.body.appendChild(a); a.click()
    setTimeout(() => { try { document.body.removeChild(a); URL.revokeObjectURL(url) } catch (e) {} }, 5000)
  }

  const doExportFrameVideo = async () => {
    const E = engineRef.current
    if (!E || exportBusyRef.current) return
    exportBusyRef.current = true
    setMp4Modal(false)
    setExportProg(0)
    setBusy(true)
    const wantClay = mp4Mode === 'white'
    try {
      if (E.setClayMode) E.setClayMode(wantClay)
      setMode('static'); setSplit(false)
      const dur = Math.max(1, Math.min(60, Number(mp4Dur) || 6))
      const [W, H] = outSize()
      const tlD = d3GetTl(scRef.current)
      const scNow = scRef.current
      const baseCam = (curCams.find(c => c.id === (view !== 'director' ? view : '')) || curCams[0] || { pos: E.directorPose().pos, target: E.directorPose().target, fov: E.directorPose().fov || 35 })
      const fps = 24
      const nFrames = Math.max(1, Math.round(dur * fps))

      const renderAtFrame = (i) => {
        const t = i / fps
        const charStates = {}
        curObjs.forEach(o => {
          if (o.kind !== 'character') return
          const st = d3EvalCharPose(o, (tlD.charTracks || {})[o.id], t)
          if (st) charStates[o.id] = st
          else {
            const mMeta = D3_MOCAP_MAP[o.anim || ''] || { dur: 1.6, loop: true }
            const rawT = t % (mMeta.loop ? mMeta.dur : (mMeta.dur + 0.8))
            charStates[o.id] = { pos: o.pos || [0, 0, 0], rotY: Number(o.rotY) || 0, anim: o.anim || 'idle', animT: rawT }
          }
        })
        const mPose = tlD.camMoves.length ? d3ComputeMovePose(scNow, tlD, t, d3ComputeCameraPose, charStates) : null
        const camPose = mPose ? { pos: mPose.pos, target: mPose.target, fov: mPose.fov } : { pos: baseCam.pos, target: baseCam.target, fov: baseCam.fov || 35 }
        return E.renderPoseAt(camPose, charStates, t, W, H, t, true)
      }

      // 纯离线 OpenH264 WASM 编码：固定 24fps 标准 H.264 MP4，不依赖浏览器编码器与实时墙钟，永不跳帧
      const mod = await import('../vendor/h264-mp4-encoder.esm.js')
      const createEnc = (mod.default || mod).createH264MP4Encoder
      const encoder = await createEnc()
      encoder.width = W; encoder.height = H
      encoder.frameRate = fps
      encoder.kbps = 12000
      encoder.speed = 5
      encoder.quantizationParameter = 22
      encoder.groupOfPictures = 24
      encoder.initialize()
      try {
        E.beginExportRender(W, H)
        for (let i = 0; i < nFrames; i++) {
          const t = i / fps
          const charStates = {}
          curObjs.forEach(o => {
            if (o.kind !== 'character') return
            const st = d3EvalCharPose(o, (tlD.charTracks || {})[o.id], t)
            if (st) charStates[o.id] = st
            else {
              const mMeta = D3_MOCAP_MAP[o.anim || ''] || { dur: 1.6, loop: true }
              charStates[o.id] = { pos: o.pos || [0, 0, 0], rotY: Number(o.rotY) || 0, anim: o.anim || 'idle', animT: t % (mMeta.loop ? mMeta.dur : (mMeta.dur + 0.8)) }
            }
          })
          const mPose = tlD.camMoves.length ? d3ComputeMovePose(scNow, tlD, t, d3ComputeCameraPose, charStates) : null
          const camPose = mPose ? { pos: mPose.pos, target: mPose.target, fov: mPose.fov } : { pos: baseCam.pos, target: baseCam.target, fov: baseCam.fov || 35 }
          const rgba = E.stepExportRender(camPose, charStates, t)
          encoder.addFrameRgba(rgba)
          if (i % 4 === 0) {
            setExportProg(Math.round(((i + 1) / nFrames) * 100))
            await new Promise(r => setTimeout(r, 0))
          }
        }
      } finally {
        E.endExportRender()
      }
      encoder.finalize()
      const outBytes = encoder.FS.readFile(encoder.outputFilename)
      encoder.delete()
      const blob = new Blob([outBytes.buffer.slice(outBytes.byteOffset, outBytes.byteOffset + outBytes.byteLength)], { type: 'video/mp4' })
      const tag = wantClay ? '白模预演' : '特效预演'
      const fname = '导演台' + tag + '_' + dur + 's_24fps_H264.mp4'
      downloadBlob(blob, fname)
      setStatus('已导出 ' + dur + ' 秒标准 H.264 MP4 参考视频（24fps 逐帧精确，共 ' + nFrames + ' 帧，约 ' + (blob.size / 1024 / 1024).toFixed(1) + 'MB），可直接拖入画布作为「参考视频/动作参考」驱动视频生成')
    } catch (e) {
      setStatus('导出视频失败：' + (e.message || e))
    }
    try { if (E.setClayMode) E.setClayMode(!!clayMode); E.applyScene(scRef.current) } catch (e) {}
    exportBusyRef.current = false
    setExportProg(null)
    setBusy(false)
  }

  /* 拖动时间标尺移动游标 */
  const startScrub = (ev) => {
    ev.preventDefault(); ev.stopPropagation()
    const el = tlTrackRef.current
    if (!el) return
    const moveTo = (clientX) => {
      const r = el.getBoundingClientRect()
      const ratio = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)))
      seekTo(((ratio - 0.02) / 0.96 < 0 ? 0 : (ratio - 0.02) / 0.96) * tlData.duration)
    }
    moveTo(ev.clientX)
    const mm = (e2) => moveTo(e2.clientX)
    const mu = () => { window.removeEventListener('pointermove', mm); window.removeEventListener('pointerup', mu) }
    window.addEventListener('pointermove', mm); window.addEventListener('pointerup', mu)
  }

  const faceTowards = (obj, tx, tz) => {
    const dx = tx - (Number(obj.pos?.[0]) || 0), dz = tz - (Number(obj.pos?.[2]) || 0)
    let deg = Math.round(Math.atan2(dx, dz) / D3_RAD)
    deg = ((deg % 360) + 360) % 360
    patchSel({ rotY: deg })
  }
  const applyLightStyle = (k) => {
    const ls = D3_LIGHT_STYLES.find(x => x[0] === k); if (!ls) return
    const p = ls[3]
    update(s => ({
      ...s,
      key: { ...(s.key || {}), color: p.keyColor, intensity: p.keyI, az: p.keyAz, el: p.keyEl, castShadow: true },
      fill: { ...(s.fill || {}), intensity: p.fillI },
      rim: { ...(s.rim || {}), intensity: p.rimI, color: p.rimColor },
      exposure: p.exp,
    }))
    setStatus('已切换光效「' + ls[1] + '」')
  }

  /* 快捷键：撤销 / 删除 / 复制 / 取消 */
  useEffect(() => {
    const onKey = (e) => {
      const tg = e.target
      if (tg && tg.closest && tg.closest('input,textarea,select')) return
      const ck = (e.ctrlKey || e.metaKey)
      if (ck && String(e.key).toLowerCase() === 'z') { e.preventDefault(); undo() }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (sel) { e.preventDefault(); delSel() } }
      else if (ck && String(e.key).toLowerCase() === 'd') { if (sel) { e.preventDefault(); dupSel() } }
      else if (e.key === 'Escape') { setSel(null); setPropOpen(false); setSrcOpen(false); setModelsOpen(false); setTplOpen(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const copyText = (txt, tag) => {
    try { navigator.clipboard.writeText(txt); setCopied(tag); setTimeout(() => setCopied(''), 1800) } catch (e) { setStatus('复制失败，可手动全选复制') }
  }

  const selObj = sel && sel.kind === 'object' ? curObjs.find(o => o.id === sel.id) : null
  const selCam = sel && sel.kind === 'camera' ? curCams.find(c => c.id === sel.id) : null
  const viewCam = view !== 'director' ? (curCams.find(c => c.id === view) || null) : null
  const infoCam = viewCam || (selCam || editCam || curCams[0] || null)
  const shotInfo = infoCam ? d3AnalyzeShot(sc, infoCam, aspect, sc.stylePrompt || '') : null
  const frameRect = computeD3FrameRect(vpSize.w, vpSize.h, aspect)
  const charsForSubj = curObjs.filter(o => o.kind === 'character' || o.kind === 'model' || o.kind === 'billboard')
  const ql = q.trim().toLowerCase()
  const filteredProps = PROP_MODELS.filter(([k, lb]) => !ql || lb.toLowerCase().includes(ql))

  /* 2D 俯视站位小地图（点击角色圆点选中，点击机位三角切入该机位） */
  const renderMiniMap = () => {
    const W = 280, H = 138, cx = W / 2, cz = H / 2 + 4, k = 10.5
    const mx = (x) => cx + x * k
    const mz = (z) => cz + z * k
    return (
      <svg className="d3x-map-svg" viewBox={`0 0 ${W} ${H}`}>
        <line x1={cx} y1={6} x2={cx} y2={H - 6} stroke="rgba(255,255,255,.06)" strokeDasharray="3 3" />
        <line x1={8} y1={cz} x2={W - 8} y2={cz} stroke="rgba(255,255,255,.06)" strokeDasharray="3 3" />
        {curObjs.filter(o => o.kind === 'prop').map(o => (
          <rect key={o.id} x={mx(o.pos?.[0] || 0) - 3} y={mz(o.pos?.[2] || 0) - 3} width={6} height={6} rx={1} fill="rgba(255,255,255,.22)" />
        ))}
        {curCams.map((c) => {
          const px = mx(Number(c.pos?.[0]) || 0), py = mz(Number(c.pos?.[2]) || 0)
          const tx = mx(Number(c.target?.[0]) || 0), ty = mz(Number(c.target?.[2]) || 0)
          const on = view === c.id
          const ang = Math.atan2(ty - py, tx - px)
          const a1 = ang - 0.36, a2 = ang + 0.36, L = 26
          const onSide = view !== 'director' && c.id === infoCam?.id
          return (
            <g key={c.id} onClick={(e) => { e.stopPropagation(); setView(c.id); setSel({ kind: 'camera', id: c.id }) }} style={{ cursor: 'pointer' }}>
              <polygon points={`${px},${py} ${px + Math.cos(a1) * L},${py + Math.sin(a1) * L} ${px + Math.cos(a2) * L},${py + Math.sin(a2) * L}`} fill={on ? 'rgba(124,140,255,.32)' : 'rgba(255,196,90,.14)'} stroke={on ? '#8c9aff' : 'rgba(255,196,90,.35)'} strokeWidth="1" />
              <circle cx={px} cy={py} r={onSide ? 5.2 : 4.2} fill={onSide ? '#8c9aff' : '#f5b84c'} stroke="#15161b" strokeWidth="1.5" />
              <text x={px + 7} y={py + 3.5} fontSize="8.5" fill="#d7dcff">{(c.name || '机位').slice(0, 5)}</text>
            </g>
          )
        })}
        {curObjs.filter(o => o.kind !== 'prop').map(o => {
          const px = mx(Number(o.pos?.[0]) || 0), py = mz(Number(o.pos?.[2]) || 0)
          const r = (Number(o.rotY) || 0) * D3_RAD
          const fx = Math.sin(r), fz = Math.cos(r)
          const on = sel && sel.kind === 'object' && sel.id === o.id
          return (
            <g key={o.id} onClick={(e) => { e.stopPropagation(); setSel({ kind: 'object', id: o.id }) }} style={{ cursor: 'pointer' }}>
              <line x1={px} y1={py} x2={px + fx * 11} y2={py + fz * 11} stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
              <circle cx={px} cy={py} r={on ? 6.8 : 5.4} fill={o.color || '#6c8cff'} stroke={on ? '#ffffff' : 'rgba(0,0,0,.5)'} strokeWidth={on ? 2 : 1.2} />
              <text x={px - 11} y={py - 9} fontSize="8.5" fill="rgba(255,255,255,.78)">{(o.name || '角色').slice(0, 4)}</text>
            </g>
          )
        })}
      </svg>
    )
  }

  /* ---------------- 新手四步向导：排动作 / 预览 / 出片 辅助函数 ---------------- */
  const assignAnimToTimeline = (oid, animKey, startSec, durSec) => {
    const o = curObjs.find(x => x.id === oid)
    if (!o || !animKey) { setStatus('请先选择一个角色再点动作'); return }
    if (!tlOpen) openTimeline(); else setTlOpen(true)
    setMode('static')
    const tlCur = d3GetTl(scRef.current)
    const start = Math.max(0, Math.min(Math.max(0, tlCur.duration - 0.6), Number(startSec) || 0))
    const end = Math.min(tlCur.duration, start + Math.max(0.8, Number(durSec) || 2.5))
    const track = (tlCur.charTracks || {})[oid] || []
    const sA = d3EvalCharPose(o, track, start) || { pos: o.pos || [0, 0, 0], rotY: Number(o.rotY) || 0 }
    const sB = d3EvalCharPose(o, track, end) || sA
    const kept = track.filter(k => Number(k.time) < start - 0.06 || Number(k.time) > end + 0.06)
    const nextArr = [...kept, { id: uid('kf'), time: +start.toFixed(2), pos: [sA.pos[0], sA.pos[1], sA.pos[2]], rotY: sA.rotY, anim: animKey }]
    if (end < tlCur.duration - 0.06) nextArr.push({ id: uid('kf'), time: +end.toFixed(2), pos: [sB.pos[0], sB.pos[1], sB.pos[2]], rotY: sB.rotY, anim: 'idle' })
    nextArr.sort((a, b) => a.time - b.time)
    saveTl({ ...tlCur, charTracks: { ...tlCur.charTracks, [oid]: nextArr } })
    setSel({ kind: 'object', id: oid }); setTab('prop'); setTlCharId(oid)
    if (engineRef.current) engineRef.current._sbCamPose = null
    setPlayT(start)
    tlLiveRef.current = { ...tlLiveRef.current, t: start, playing: true, preview: true, camPreview: true }
    setPlaying(true)
    const zhName = (D3_MOCAP_MAP[animKey] && D3_MOCAP_MAP[animKey].zh) || (D3_CHAR_ANIM_MAP[animKey] && D3_CHAR_ANIM_MAP[animKey].zh) || animKey
    setStatus('已让「' + (o.name || '角色') + '」从第 ' + start.toFixed(1) + ' 秒开始做「' + zhName + '」，正在为你播放预览（不想自动播点底部暂停即可）')
  }

  const playMoveFrom = (startSec) => {
    seekTo(startSec)
    tlLiveRef.current = { ...tlLiveRef.current, t: startSec, playing: true, preview: true, camPreview: true }
    setPlaying(true); setMode('static')
  }

  /* ---------------- 分镜编排（类似专业导演分镜台：自动拆分 + 可视化卡片编辑 + 一键出到画布） ---------------- */
  const SB_SIZE_OPTS = [['ws', '远景'], ['fs', '全景'], ['ms', '中景'], ['mcu', '近景'], ['cu', '特写']]
  const SB_ANGLE_OPTS = [['front', '正面机位'], ['quarter', '斜侧 3/4'], ['side', '侧面机位'], ['ots', '过肩视角'], ['low', '低角度仰拍'], ['over', '高位俯拍'], ['back34', '背面斜侧']]
  const SB_PLAN = [
    { sizeKey: 'fs', angleKey: 'front', tag: '全景交代' },
    { sizeKey: 'ms', angleKey: 'quarter', tag: '斜侧中景' },
    { sizeKey: 'mcu', angleKey: 'ots', tag: '过肩交锋' },
    { sizeKey: 'ms', angleKey: 'side', tag: '侧面动作' },
    { sizeKey: 'mcu', angleKey: 'low', tag: '仰拍张力' },
    { sizeKey: 'cu', angleKey: 'front', tag: '情绪特写' },
    { sizeKey: 'ms', angleKey: 'over', tag: '俯拍调度' },
    { sizeKey: 'ws', angleKey: 'quarter', tag: '远景收势' },
  ]
  const sbFovFor = (sk) => sk === 'cu' ? 25 : (sk === 'mcu' ? 31 : (sk === 'ms' ? 35 : (sk === 'ws' ? 42 : 38)))

  const calcSbCharStates = (tSec) => {
    const tlCur = d3GetTl(scRef.current)
    const cs = {}
    curObjs.forEach(o => {
      if (o.kind === 'character' || o.kind === 'model') {
        const st = d3EvalCharPose(o, (tlCur.charTracks || {})[o.id], tSec)
        cs[o.id] = st || { pos: o.pos || [0, 0, 0], rotY: Number(o.rotY) || 0, anim: o.anim || 'idle', animT: 0 }
      }
    })
    return cs
  }
  const calcSbCamPose = (item, tSec, charStates) => {
    const scEff = { ...scRef.current, objects: scRef.current.objects.map(o => charStates[o.id] ? { ...o, pos: charStates[o.id].pos, rotY: charStates[o.id].rotY } : o) }
    const subj = item.subjectId || ((curObjs.find(o => o.kind === 'character') || {}).id || '')
    const p = d3ComputeCameraPose(scEff, { fov: sbFovFor(item.sizeKey) }, { sizeKey: item.sizeKey || 'ms', angleKey: item.angleKey || 'front', subjectId: subj })
    return { pos: p.pos, target: p.target, fov: sbFovFor(item.sizeKey) }
  }
  const renderSbThumb = (item) => {
    const E = engineRef.current
    if (!E || !E.renderPoseAt) return ''
    try {
      const cs = calcSbCharStates(item.s0)
      const cp = calcSbCamPose(item, item.s0, cs)
      const cv = E.renderPoseAt(cp, cs, item.s0, 320, 180, item.s0, true)
      return cv && cv.toDataURL ? cv.toDataURL('image/jpeg', 0.86) : ''
    } catch (e) { try { window.__d3SbErr = (window.__d3SbErr || '') + String((e && e.stack) || e) + '\n' } catch (_) {} return '' }
  }

  const generateStoryboard = async () => {
    const E = engineRef.current
    if (!E || sbBusy) return
    setSbBusy(true)
    const prevSbCam = E._sbCamPose
    E._sbCamPose = null
    const tlCur = d3GetTl(scRef.current)
    const segs = []
    if (tlCur.camMoves.length) {
      tlCur.camMoves.forEach(m => {
        const span = m.end - m.start
        const n = span > 6.5 ? 3 : (span > 3.6 ? 2 : 1)
        for (let k = 0; k < n; k++) segs.push({ s0: +(m.start + span * k / n).toFixed(2), s1: +(m.start + span * (k + 1) / n).toFixed(2), moveKey: m.move || 'fixed' })
      })
      // 若段数仍少于 6，把最长的段继续对半拆到 6 段（更紧凑的电影分镜节奏）
      let guard = 0
      while (segs.length < 6 && segs.length < 8 && guard++ < 20) {
        let bi = 0
        segs.forEach((sg, idx) => { if ((sg.s1 - sg.s0) > (segs[bi].s1 - segs[bi].s0)) bi = idx })
        const b = segs[bi]
        const mid = +((b.s0 + b.s1) / 2).toFixed(2)
        segs.splice(bi, 1, { s0: b.s0, s1: mid, moveKey: b.moveKey }, { s0: mid, s1: b.s1, moveKey: b.moveKey })
      }
    } else {
      const n = Math.max(6, Math.min(8, Math.round(tlCur.duration / 1.8)))
      for (let k = 0; k < n; k++) segs.push({ s0: +(tlCur.duration * k / n).toFixed(2), s1: +(tlCur.duration * (k + 1) / n).toFixed(2), moveKey: k % 2 ? 'push' : 'fixed' })
    }
    const cut = segs.slice(0, 8)
    const firstChar = curObjs.find(o => o.kind === 'character') || curObjs[0] || {}
    const items = cut.map((sg, i) => {
      const plan = SB_PLAN[i % SB_PLAN.length]
      return { id: uid('sb'), name: `镜头 ${i + 1} · ${plan.tag}`, s0: sg.s0, s1: sg.s1, sizeKey: plan.sizeKey, angleKey: plan.angleKey, moveKey: sg.moveKey || 'fixed', subjectId: firstChar.id || '', thumb: '' }
    })
    for (let i = 0; i < items.length; i++) {
      items[i].thumb = renderSbThumb(items[i])
      setSbProg(`正在生成分镜预览 ${i + 1}/${items.length}`)
      setSbList(items.slice())
      await new Promise(r => setTimeout(r, 20))
    }
    E._sbCamPose = prevSbCam
    setSbProg('')
    setSbList(items)
    setSbMinimize(false); setSbOpen(true)
    setSbBusy(false)
    setStatus(`已智能编排 ${items.length} 个分镜卡片！每张卡片都能换景别/角度/运镜、改时间、调顺序，满意后点底部「一键出全部分镜到画布」`)
  }

  const patchSbItem = (id, patch, regen) => {
    const base = sbList.map(it => it.id === id ? { ...it, ...patch } : it)
    if (regen) {
      const found = base.find(it => it.id === id)
      if (found) { const th = renderSbThumb(found); base.forEach(it => { if (it.id === id) it.thumb = th }) }
    }
    setSbList(base)
  }
  const moveSbItem = (id, dir) => {
    setSbList(prev => {
      const i = prev.findIndex(x => x.id === id)
      const j = i + dir
      if (i < 0 || j < 0 || j >= prev.length) return prev
      const arr = prev.slice(); const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp
      return arr
    })
  }
  const duplicateSbItem = (id) => {
    setSbList(prev => {
      const i = prev.findIndex(x => x.id === id)
      if (i < 0) return prev
      const copy = { ...prev[i], id: uid('sb'), name: (prev[i].name || '镜头') + ' 副本' }
      const arr = prev.slice(); arr.splice(i + 1, 0, copy); return arr
    })
  }
  const addManualSbItem = () => {
    const last = sbList[sbList.length - 1]
    const s0 = last ? Math.min(Math.max(0, tlData.duration - 2), last.s1) : 0
    const plan = SB_PLAN[sbList.length % SB_PLAN.length]
    const it = { id: uid('sb'), name: `镜头 ${sbList.length + 1} · ${plan.tag}`, s0: +s0.toFixed(1), s1: +(s0 + 3).toFixed(1), sizeKey: plan.sizeKey, angleKey: plan.angleKey, moveKey: 'push', subjectId: (curObjs.find(o => o.kind === 'character') || {}).id || '', thumb: '' }
    it.thumb = renderSbThumb(it)
    setSbList(prev => [...prev, it])
  }
  const previewSbOnCanvas = (item) => {
    const E = engineRef.current
    if (!E) return
    seekTo(item.s0)
    const cs = calcSbCharStates(item.s0)
    E._sbCamPose = calcSbCamPose(item, item.s0, cs)
    setSbMinimize(true)
  }
  const closeSbPanel = () => {
    setSbOpen(false); setSbMinimize(false)
    if (engineRef.current) engineRef.current._sbCamPose = null
  }

  const exportStoryboard = async () => {
    const E = engineRef.current
    if (!E || sbBusy || !sbList.length) return
    setSbBusy(true)
    setBusy(true)
    const prevSbCam = E._sbCamPose
    E._sbCamPose = null
    try {
      const [W, H] = outSize()
      const tlCur = d3GetTl(scRef.current)
      const scNow = scRef.current
      let ok = 0
      for (let i = 0; i < sbList.length; i++) {
        const item = sbList[i]
        setSbProg(`正在输出分镜 ${i + 1}/${sbList.length} 到画布…`)
        const s0 = Math.max(0, Number(item.s0) || 0), s1 = Math.max(s0 + 0.5, Number(item.s1) || s0 + 3)
        const durSec = Math.max(2, Math.min(15, Math.round(s1 - s0)))
        const tRef = s0 + Math.min(0.25, (s1 - s0) * 0.12)
        const charStates = calcSbCharStates(tRef)
        const scSnap = { ...scNow, objects: scNow.objects.map(o => charStates[o.id] ? { ...o, pos: charStates[o.id].pos, rotY: charStates[o.id].rotY, anim: charStates[o.id].anim } : o) }
        const camPose = calcSbCamPose(item, tRef, charStates)
        const info = d3AnalyzeShot(scSnap, camPose, aspect, scNow.stylePrompt || '')
        const moveInfo = D3_MOVE_INFO[item.moveKey] || D3_MOVE_INFO.fixed
        const actDesc = d3DescribeSegmentActions(scNow, tlCur, s0, s1)
        const actionEn = actDesc.enText || 'characters perform subtle natural motion consistent with the reference pose'
        let enPrompt = info.en.replace('Keep the exact framing, camera perspective and character placement matching the reference layout.', 'Start from the reference first-frame composition, then smoothly perform the specified camera movement and timed character actions. Keep character faces, outfits and scene layout consistent throughout.')
        enPrompt += `. Camera movement: ${moveInfo.en}. Timed character actions: ${actionEn}. Smooth natural motion, 24fps cinematic motion blur.`
        const zhPrompt = [
          `分镜 ${i + 1}/${sbList.length}（${item.name || '镜头'} · 对应预演第 ${s0.toFixed(1)}~${s1.toFixed(1)} 秒 · 建议时长 ${durSec}s）`,
          `运镜方式：${moveInfo.zh}`,
          actDesc.zhLines.length ? `人物动作时间表：\n${actDesc.zhLines.join('\n')}` : '人物动作：按参考图姿态做自然微动',
          '—— 以下为画面构图与光影分析 ——',
          info.zh,
        ].join('\n')
        const dataUrl = E.renderPoseAt(camPose, charStates, tRef, W, H, tRef, false)
        ok++
        if (onOutput) await onOutput(dataUrl, {
          name: item.name || `分镜镜头 ${i + 1}`, aspect,
          prompt: enPrompt, promptZh: zhPrompt,
          createShotNode: !sbOnlyImage, batchIndex: i, duration: durSec,
        })
        await new Promise(r => setTimeout(r, 150))
      }
      setStatus(`已把 ${ok} 个编排好的分镜${sbOnlyImage ? '参考图' : '「参考图 + 提示词 + 运镜 + 分秒动作 + 时长」视频镜头节点'}输出到画布！关闭导演台即可在画布逐个生成`)
      setSbProg('')
    } catch (e) { setSbProg(''); setStatus('分镜导出失败：' + (e.message || e)) }
    E._sbCamPose = prevSbCam
    setBusy(false); setSbBusy(false)
  }

  /* 新手向导四步主渲染 */
  const renderNoviceGuide = () => {
    const chars = curObjs.filter(o => o.kind === 'character')
    const curCharId = (selObj && chars.find(c => c.id === selObj.id) ? selObj.id : '') || (chars[0] && chars[0].id) || ''
    const mocapList = D3_MOCAP_CLIPS.slice(0, 12)
    const fxTips = { swordQi: '刀光剑影向外飞出', swordRain: '漫天飞剑一齐落下', shockwave: '脚下一圈气浪震开', explosion: '炸开一团火球碎石', tornado: '狂风卷着碎石转圈', lightning: '天上掉下一道闪电', shield: '角色周围撑起保护罩', beam: '从手掌向前轰出光柱' }
    return (
      <div className="d3x-guide-wrap">
        <div className="d3x-guide-steps">
          {[['1', '选场景'], ['2', '做动作'], ['3', '特效镜头'], ['4', '出片分镜']].map(([num, label], idx) => {
            const st = idx + 1
            return (
              <React.Fragment key={st}>
                {st > 1 && <span className="g-line" />}
                <button type="button" className={'g-step' + (guideStep === st ? ' on' : '') + (guideStep > st ? ' done' : '')} onClick={() => setGuideStep(st)}>
                  <i>{guideStep > st ? '✓' : num}</i><span>{label}</span>
                </button>
              </React.Fragment>
            )
          })}
        </div>

        {guideStep === 1 && (
          <div className="d3x-guide-pane">
            <div className="g-lead"><b>第 1 步 · 选一个喜欢的剧情场景，一键开拍</b><p>不用自己摆人、不用调灯！点下面任意卡片，场景、人物、动作时间表、运镜会自动全部排好。</p></div>
            <div className="g-cat-row">
              {D3_TPL_CATS.map(c => <button key={c.key} type="button" className={'g-cat' + (tplCat === c.key ? ' on' : '')} onClick={() => setTplCat(c.key)}>{c.label}</button>)}
            </div>
            <div className="g-tpl-grid">
              {D3_STORY_TEMPLATES.filter(t => tplCat === 'all' || t.cat === tplCat).map(t => (
                <button key={t.key} type="button" className="g-tpl-card" onClick={() => applyQuickTemplate(t.key)} title={'点击一键开拍：' + t.name}>
                  <div className="g-tpl-im"><img src={`/models/tpl_thumbs/${t.key}.jpg`} alt={t.name} loading="lazy" onError={e => { e.currentTarget.style.display = 'none' }} /><span className="g-tpl-ic">{t.icon}</span>{t.isNew && <em className="g-new">新</em>}</div>
                  <b>{t.name}</b><span>{t.sub}</span>
                </button>
              ))}
            </div>
            <div className="g-tip">模板都带底部「时间轴」和「运镜」，套用后直接点底部「▶ 播放」就能看整段戏；想自己改动作点下一步。</div>
            <button type="button" className="g-next-btn" onClick={() => setGuideStep(2)}>下一步：让人物做指定动作 →</button>
          </div>
        )}

        {guideStep === 2 && (
          <div className="d3x-guide-pane">
            <div className="g-lead"><b>第 2 步 · 第几秒，谁做什么动作？</b><p>先点选角色名字，再选「从第几秒开始」，最后点一个动作图片，人物就会在那个时间自动做动作。</p></div>
            {chars.length ? (
              <>
                <div className="g-sub-t">① 选要动的角色：</div>
                <div className="g-chip-wrap">
                  {chars.map(c => <button key={c.id} type="button" className={'g-char-chip' + (curCharId === c.id ? ' on' : '')} onClick={() => { setSel({ kind: 'object', id: c.id }); setTab('prop') }}>👤 {c.name}</button>)}
                </div>
              </>
            ) : (
              <div className="g-card-mini">当前场景还没有真人角色 <button type="button" className="d3x-btn sm on" onClick={addHumanPair}>＋ 一键加一男一女</button></div>
            )}
            <div className="g-sub-t">② 从第几秒开始？持续几秒？</div>
            <div className="g-chip-wrap">
              {[0, 2, 4, 6, 8].map(t => <button key={t} type="button" className={'g-mini-chip' + (guideAnimSec === t ? ' on' : '')} onClick={() => setGuideAnimSec(t)}>第 {t} 秒</button>)}
              <label className="g-inline-num">自定义 <input type="number" min="0" max="58" step="0.5" value={guideAnimSec} onChange={e => setGuideAnimSec(Math.max(0, Number(e.target.value) || 0))} /> s</label>
            </div>
            <div className="g-chip-wrap" style={{ marginTop: 6 }}>
              <span className="g-muted">时长：</span>
              {[1.5, 2.5, 4, 6].map(d => <button key={d} type="button" className={'g-mini-chip' + (guideAnimDur === d ? ' on' : '')} onClick={() => setGuideAnimDur(d)}>{d} 秒</button>)}
            </div>
            <div className="g-sub-t" style={{ marginTop: 12 }}>③ 点一下动作，立即排进时间表并播放：</div>
            <div className="g-act-grid">
              {mocapList.map(m => (
                <button key={m.key} type="button" className="g-act-card" disabled={!curCharId} onClick={() => assignAnimToTimeline(curCharId, m.key, guideAnimSec, guideAnimDur)} title={m.sub}>
                  <img src={`/models/anim_thumbs/${m.key}.jpg`} alt={m.label} /><span>{m.label}</span>
                </button>
              ))}
            </div>
            <div className="g-sub-t" style={{ marginTop: 10 }}>常用基础动作：</div>
            <div className="g-chip-wrap">
              {[['walk', '走路'], ['run', '奔跑'], ['wave', '挥手'], ['punch', '出拳'], ['kick', '踢腿'], ['jump', '跳跃'], ['fly', '飞行悬浮']].map(([k, nm]) => (
                <button key={k} type="button" className="g-mini-chip" disabled={!curCharId} onClick={() => assignAnimToTimeline(curCharId, k, guideAnimSec, guideAnimDur)}>{nm}</button>
              ))}
            </div>
            <div className="g-tip">小技巧：在 3D 画面里直接用鼠标拖人物也能改站位；点右键还有更多操作。想看全部 18 个动捕动作可切右上角「全部专业面板」。</div>
            <div className="g-nav-row"><button type="button" className="d3x-btn" onClick={() => setGuideStep(1)}>← 上一步</button><button type="button" className="g-next-btn" style={{ margin: 0, flex: 1 }} onClick={() => setGuideStep(3)}>下一步：加特效和镜头 →</button></div>
          </div>
        )}

        {guideStep === 3 && (
          <div className="d3x-guide-pane">
            <div className="g-lead"><b>第 3 步 · 加特效，再加镜头运动</b><p>特效会出现在底部「✦ 特效」轨道，在哪个秒开始都能改；镜头运动在「运镜」轨道。</p></div>
            <div className="g-chip-wrap" style={{ marginBottom: 8 }}>
              <span className="g-muted">触发时间：第 </span>
              <input type="number" min="0" max="58" step="0.5" value={guideAnimSec} onChange={e => setGuideAnimSec(Math.max(0, Number(e.target.value) || 0))} style={{ width: 56 }} />
              <span className="g-muted"> 秒开始</span>
            </div>
            <div className="g-sub-t">① 点一个特效加到画面：</div>
            <div className="g-fx-grid">
              {D3_FX_TYPES.map(f => (
                <button key={f.key} type="button" className="g-fx-card" onClick={() => { addFxEvent(f.key, guideAnimSec); playMoveFrom(guideAnimSec) }}>
                  <b><i style={{ color: f.color }}>{f.icon}</i> {f.label}</b><span>{fxTips[f.key] || f.sub}</span>
                </button>
              ))}
            </div>
            <div className="g-sub-t" style={{ marginTop: 12 }}>② 点一个镜头运动（在第 {guideAnimSec} 秒起加 3 秒）：</div>
            <div className="g-mv-grid">
              {[['push', '🔍 镜头拉近', '靠近人物看细节'], ['pull', '↔ 镜头拉远', '展示更大场景'], ['orbitL', '🔄 环绕人物', '围着主角转一圈'], ['follow', '🎥 跟着人跑', '人物到哪镜头到哪'], ['rise', '⬆ 镜头升高', '航拍上升视角'], ['slideL', '⬅ 横移扫过', '平移展示环境']].map(([mk2, nm, sub]) => (
                <button key={mk2} type="button" className="g-fx-card" onClick={() => { addMoveAt(guideAnimSec, mk2, 3); playMoveFrom(guideAnimSec) }}><b>{nm}</b><span>{sub}</span></button>
              ))}
            </div>
            <div className="g-nav-row"><button type="button" className="d3x-btn" onClick={() => setGuideStep(2)}>← 上一步</button><button type="button" className="g-next-btn" style={{ margin: 0, flex: 1 }} onClick={() => setGuideStep(4)}>下一步：分镜与导出 →</button></div>
          </div>
        )}

        {guideStep === 4 && (
          <div className="d3x-guide-pane">
            <div className="g-lead"><b>第 4 步 · 分镜编排 & 导出到画布</b><p>可以把整场戏拆成一张张分镜卡片慢慢挑镜头，也可以直接导出白模动作视频当 AI 参考。</p></div>
            <button type="button" className="g-out-big primary" onClick={() => { setSbOpen(true); setSbMinimize(false); if (!sbList.length) generateStoryboard() }}>
              <b>🎬 分镜编排（拆成多个镜头卡片）</b><span>自动拆好全景/中景/特写分镜，可换机位改顺序，一键出到画布生成</span>
            </button>
            <button type="button" className="g-out-big" onClick={() => { setMp4Mode('white'); setClayMode(true); setMp4Modal(true) }}>
              <b>◐ 导出纯白模动作视频 MP4</b><span>人物特效统一白模、24fps 不丢帧，最适合当 AI 动作与运镜参考</span>
            </button>
            <button type="button" className="g-out-big" onClick={() => doOutput()}>
              <b>🖼 把当前画面出图到画布</b><span>输出当前视角构图参考图{onlyImage ? '' : '并自动配好提示词镜头节点'}，关掉导演台即可点生成</span>
            </button>
            <div className="g-nav-row"><button type="button" className="d3x-btn" onClick={() => setGuideStep(3)}>← 返回上一步</button></div>
          </div>
        )}
      </div>
    )
  }

  /* 分镜编排弹窗渲染 */
  const renderStoryboardModal = () => {
    if (!sbOpen) return null
    if (sbMinimize) {
      return (
        <div className="d3x-sb-mini">
          <span>🎬 正在预览分镜视角（共 {sbList.length} 镜）</span>
          <button type="button" onClick={() => { setSbMinimize(false); if (engineRef.current) engineRef.current._sbCamPose = null }}>返回分镜编排</button>
          <button type="button" onClick={() => { closeSbPanel() }}>×</button>
        </div>
      )
    }
    return (
      <div className="d3x-sb-mask" onClick={closeSbPanel}>
        <div className="d3x-sb-box" onClick={e => e.stopPropagation()}>
          <div className="d3x-sb-head">
            <div><b>🎬 分镜编排</b><span>把整场戏拆成镜头卡片：可换景别/机位/运镜、改起止秒、调顺序，满意后一键输出到画布</span></div>
            <div className="d3x-sb-head-ops">
              <button type="button" className="d3x-btn sm" disabled={sbBusy} onClick={generateStoryboard}>✦ 重新自动分镜</button>
              <button type="button" className="d3x-btn sm" onClick={addManualSbItem}>＋ 加分镜</button>
              <button type="button" className="d3x-btn sm" onClick={closeSbPanel}>关闭 ×</button>
            </div>
          </div>
          <div className="d3x-sb-tipbar">提示：分镜参考图按当前色彩模式渲染（要纯白模分镜图先开顶部「◐ 白模预览」再重新分镜）；每张卡片点「预览」可在 3D 画面里直接看效果。</div>
          <div className="d3x-sb-body">
            {!sbList.length && !sbBusy && <div className="d3x-sb-empty">还没有分镜卡片，点右上角「✦ 重新自动分镜」一键按当前动作和运镜智能拆分！</div>}
            <div className="d3x-sb-grid">
              {sbList.map((it, idx) => (
                <div key={it.id} className="d3x-sb-card">
                  <div className="d3x-sb-imwrap">
                    {it.thumb ? <img src={it.thumb} alt={it.name} /> : <div className="d3x-sb-noimg">渲染中…</div>}
                    <span className="d3x-sb-no">#{idx + 1}</span>
                    <span className="d3x-sb-time">{Number(it.s0).toFixed(1)}s ~ {Number(it.s1).toFixed(1)}s</span>
                  </div>
                  <input className="d3x-sb-name" value={it.name} onChange={e => patchSbItem(it.id, { name: e.target.value })} placeholder="分镜名称" />
                  <div className="d3x-sb-srow">
                    <label>第<input type="number" step="0.5" min="0" value={it.s0} onChange={e => patchSbItem(it.id, { s0: Math.max(0, Number(e.target.value) || 0) }, true)} />s</label>
                    <span>~</span>
                    <label>第<input type="number" step="0.5" min="0" value={it.s1} onChange={e => patchSbItem(it.id, { s1: Math.max(0.5, Number(e.target.value) || 0) })} />s</label>
                  </div>
                  <div className="d3x-sb-sels">
                    <select value={it.sizeKey} onChange={e => patchSbItem(it.id, { sizeKey: e.target.value }, true)} title="景别">{SB_SIZE_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                    <select value={it.angleKey} onChange={e => patchSbItem(it.id, { angleKey: e.target.value }, true)} title="机位角度">{SB_ANGLE_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                    <select value={it.moveKey} onChange={e => patchSbItem(it.id, { moveKey: e.target.value })} title="运镜方式">{Object.keys(D3_MOVE_INFO).map(k => <option key={k} value={k}>{D3_MOVE_INFO[k].zh}</option>)}</select>
                  </div>
                  <div className="d3x-sb-ops">
                    <button type="button" onClick={() => previewSbOnCanvas(it)} title="在导演台主画面看这一镜">🎯 预览</button>
                    <button type="button" onClick={() => moveSbItem(it.id, -1)} disabled={idx === 0} title="上移">↑</button>
                    <button type="button" onClick={() => moveSbItem(it.id, 1)} disabled={idx === sbList.length - 1} title="下移">↓</button>
                    <button type="button" onClick={() => duplicateSbItem(it.id)} title="复制一张">⧉</button>
                    <button type="button" className="del" onClick={() => setSbList(prev => prev.filter(x => x.id !== it.id))} title="删除此分镜">🗑</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="d3x-sb-foot">
            {sbProg && <span className="d3x-sb-prog">{sbProg}</span>}
            <label className="d3x-sb-chk"><input type="checkbox" checked={sbOnlyImage} onChange={e => setSbOnlyImage(e.target.checked)} /> 只出参考图（不出视频节点）</label>
            <button type="button" className="d3x-btn" disabled={sbBusy || !sbList.length} onClick={() => { setSbMinimize(false); if (engineRef.current) engineRef.current._sbCamPose = null }}>还原导演视角</button>
            <button type="button" className="d3x-btn pri" disabled={sbBusy || !sbList.length} onClick={exportStoryboard}>{sbBusy ? '导出中…' : `⇪ 一键出全部分镜到画布（${sbList.length} 镜）`}</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="cxe-d3wrap" onMouseDown={e => e.stopPropagation()}>
      {/* 顶栏：大白话功能，一键直达 */}
      <div className="cxe-d3-top" style={{ height: 52 }}>
        <button className="cxe-d3-close" title="返回画布（自动保存）" onClick={onClose}>‹</button>
        <b className="cxe-d3-title">◈ 3D导演台</b>
        <span className="cxe-d3x-sub">既能摆拍导出作图参考，也能排时间轴与运镜、一键拆成视频镜头段</span>
        <div className="cxe-d3-seg" style={{ marginLeft: 16 }}>
          <button className={mode === 'static' ? 'on' : ''} onClick={() => setMode('static')}>单镜头摆拍</button>
          <button className={mode === 'dynamic' ? 'on' : ''} onClick={() => { resetPlay(); setMode('dynamic'); setView('director') }} title="自动在所有机位之间平滑切换预览">▶ 多机位连播</button>
        </div>
        <button className={'cxe-d3-btn' + (tlOpen ? ' on' : '')} onClick={() => (tlOpen ? closeTimeline() : openTimeline())} title="按第几秒安排角色动作走位与镜头运镜，实时预演整场戏并拆成视频分镜段">⏱ 时间轴排戏</button>
        <button className={'cxe-d3-btn' + (sbOpen ? ' on' : '')} onClick={() => { if (!sbOpen) { setSbOpen(true); setSbMinimize(false); if (!sbList.length) generateStoryboard() } else setSbOpen(false) }} title="把整场戏智能拆成可编辑的分镜卡片（景别/机位/运镜/时间可调），一键批量出到画布">🎬 分镜编排</button>
        <button className={'cxe-d3-btn' + (split ? ' on' : '')} title="左边看导演视角，右边看当前机位取景" onClick={() => { resetPlay(); setSplit(v => !v); setView(v => v === 'director' ? (curCams[0]?.id || 'director') : v) }}>双机位对比</button>
        <span className="cxe-gp-spacer" />
        <button className="cxe-d3-btn" disabled={!histRef.current.length} onClick={undo} title="撤销上一步（Ctrl+Z）">↩ 撤销</button>
        <select className="cxe-d3-sel" value={aspect} onChange={e => setAspect(e.target.value)} title="镜头画幅比例（取景框内即为最终输出画面）">
          <option value="16:9">横屏 16:9</option>
          <option value="9:16">竖屏 9:16</option>
          <option value="1:1">方图 1:1</option>
        </select>
        <button className={'cxe-d3-btn' + (clayMode ? ' on' : '')} onClick={() => setClayMode(v => !v)} title="开启后人物与道具全部变成统一哑光浅灰白模（去掉服装颜色与发色干扰，仅保留体积光影），专门用来录动作/运镜参考视频；关闭即恢复彩色真人">◐ 白模预览</button>
        <label className="cxe-d3-btn" style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', userSelect: 'none' }} title="勾选后只把 3D 参考截图放到画布；不勾会同时生成带提示词与参考图连线的视频镜头节点">
          <input type="checkbox" checked={onlyImage} onChange={e => setOnlyImage(e.target.checked)} style={{ margin: 0 }} /> 只出参考图
        </label>
        <button className="cxe-d3-btn pri" disabled={busy} onClick={() => doOutput()} title="把当前机位渲染成图并输出到画布，自动配好镜头提示词与参考图连线">{busy ? '输出中…' : (mode === 'dynamic' ? '输出全部机位' : '出镜头到画布')}</button>
        <button className="cxe-d3-btn" disabled={busy} title="一次性把每个机位各输出一套镜头到画布" onClick={() => doOutput({ allCams: true })}>全部机位</button>
        <button className="cxe-d3-btn" onClick={onClose}>保存返回</button>
      </div>

      <div className="cxe-d3-main">
        {/* 左栏：俯视站位图 + 三步骤引导 */}
        <div className="d3x-left">
          <div className="d3x-mapbox">
            <div className="d3x-map-h">
              <span><b>俯视站位图</b> · 蓝紫圆点=机位，白线=角色朝向</span>
              <button onClick={() => { const E = engineRef.current; if (E) E.resetView(); setView('director') }} title="回到默认全景视角">复位视角</button>
            </div>
            {renderMiniMap()}
          </div>
          <div className="d3x-mode-switch">
            <button type="button" className={noviceMode ? 'on' : ''} onClick={() => setNoviceMode(true)}>🧭 新手四步开拍</button>
            <button type="button" className={!noviceMode ? 'on' : ''} onClick={() => setNoviceMode(false)}>🛠 全部专业面板</button>
          </div>
          {noviceMode ? renderNoviceGuide() : (<React.Fragment>
          <div className="d3x-steps">
            <button className={lTab === 'scene' ? 'on' : ''} onClick={() => setLTab('scene')}>① 摆角色道具</button>
            <button className={lTab === 'camera' ? 'on' : ''} onClick={() => setLTab('camera')}>② 选镜头构图</button>
            <button className={lTab === 'light' ? 'on' : ''} onClick={() => setLTab('light')}>③ 灯光氛围</button>
            <button className={lTab === 'fx' ? 'on' : ''} onClick={() => setLTab('fx')}>④ 特效</button>
          </div>

          {lTab === 'scene' && (
            <div className="d3x-pane">
              <div className="d3x-card">
                <div className="d3x-sec-t"><span>一句话搭景 <em>新手最省心</em></span></div>
                <textarea className="d3x-agent-ta" value={agent} onChange={e => setAgent(e.target.value)} placeholder="直接说人话，例如：雨夜街头，两人面对面，来一个过肩特写"
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runAgent() } }} />
                <button className="d3x-btn pri block" disabled={!agent.trim()} onClick={runAgent}>✦ 按描述帮我搭好</button>
                <div className="d3x-chip-row">
                  {['两人面对面，过肩特写', '单人逆光特写，夜景冷调', '雨夜街头两人对峙加中景', '森林全身全景'].map(ex => (
                    <button key={ex} className="d3x-chip" onClick={() => { setAgent(ex); setTimeout(() => {}, 0) }}>{ex}</button>
                  ))}
                </div>
                <div className="d3x-tip">点上面示例只是填入文字，再点「帮我搭好」即可执行。</div>
              </div>

              <div className="d3x-sec-t"><span>剧情动作场景一键开拍 <em>含时间轴+运镜预演</em></span></div>
              <div className="d3x-tpl-grid" style={{ marginBottom: 6 }}>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('martial')} title="古风石柱阵，两人出拳踢腿对决，含推拉环绕三段运镜"><b>⚔ 武戏对打</b><span>出拳踢腿 · 推/环绕运镜</span></button>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('streetChase')} title="现代雨夜霓虹街头追逐奔跑，含跟拍与俯拍横移"><b>🏃 街头追逐</b><span>奔跑追逐 · 跟拍/俯拍</span></button>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('skyFlight')} title="仙侠御空飞行，人物悬空起飞、升空拉升与环绕运镜"><b>🕊 飞天入地 · 御空</b><span>悬浮飞行 · 升镜/环绕</span></button>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('innStory')} title="中式客栈室内：茶桌太师椅立柜灯笼，暖光对话戏"><b>🏮 客栈江湖</b><span>中式布景 · 缓推/横移</span></button>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('bambooFight')} title="松林剑影轻功对决：跃起、踢腿、穿林侧移跟拍"><b>🌲 松林剑影</b><span>轻功跃起 · 滑轨/环绕</span></button>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('rooftop')} title="现代夜景高楼天台，铁网与远处亮灯楼宇，冷暖逆光对峙"><b>🌃 天台决战</b><span>城市夜景 · 手持/推镜</span></button>
              </div>
              <div className="d3x-tip" style={{ marginBottom: 12 }}>点上方任一剧情场景：自动配好写实布景、灯光、人物动作时间表与 3 段运镜，打开后点底部「▶ 播放」即可看整段戏！</div>

              <div className="d3x-sec-t"><span>✦ 高难动捕 + 3D 特效大片 <em>一键开拍</em></span></div>
              <div className="d3x-tpl-grid" style={{ marginBottom: 6 }}>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('fxSwordQi')} title="真动捕法术蓄力、剑术斩击、腾空闪避、倒地，配合月牙剑气与万剑齐发"><b>☾ 剑气纵横</b><span>剑气斩 · 万剑齐发</span></button>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('fxBlastRun')} title="真动捕全速冲刺、前滚翻突围、重拳反击，配合爆炸碎石、冲击波与落雷"><b>✸ 爆裂突围</b><span>前滚翻 · 爆破冲击波</span></button>
                <button className="d3x-tpl hot" onClick={() => applyQuickTemplate('fxStormGod')} title="真动捕聚气蓄力、浮空悬浮、法术轰击，配合护体罡气罩、龙卷风与真气光柱"><b>⚡ 风暴法相</b><span>浮空施法 · 真气光柱</span></button>
              </div>
              <div className="d3x-tip" style={{ marginBottom: 12 }}>全新 CC0 真动捕动作与 3D 特效已排好时间轴！开启顶部「◐ 白模预览」再导出逐帧视频，即可作为纯白模参考喂给视频模型生成大片。</div>

              <div className="d3x-sec-t"><span>经典场景一键开拍 <em>静态摆拍机位</em></span></div>
              <div className="d3x-tpl-grid" style={{ marginBottom: 14 }}>
                <button className="d3x-tpl" onClick={() => applyQuickTemplate('solo')}><b>◎ 单人质感人像</b><span>主角站位 + 特写/中景</span></button>
                <button className="d3x-tpl" onClick={() => applyQuickTemplate('duo')}><b>◎ 双人对话</b><span>面对面坐 + 过肩/双机位</span></button>
                <button className="d3x-tpl" onClick={() => applyQuickTemplate('confront')}><b>◎ 夜戏冲突对峙</b><span>冷暖灯光 + 低机位仰拍</span></button>
                <button className="d3x-tpl" onClick={() => applyQuickTemplate('chase')}><b>◎ 林间追逐动作</b><span>奔跑动作 + 侧面跟拍</span></button>
              </div>

              <div className="d3x-sec-t"><span>添加真人角色 <em>真实五官 · 带骨骼动作</em></span></div>
              <div className="d3x-human-grid">
                {HUMAN_MODEL_PRESETS.map(p => (
                  <button key={p.key} className="d3x-human-card" title={'点击添加：' + p.label + '（' + p.sub + '）'} onClick={() => addHumanObject(p.key)}>
                    <img src={p.thumb} alt={p.label} loading="lazy" />
                    <b>{p.label}</b><span>{p.sub.split(' · ')[0]}</span>
                  </button>
                ))}
              </div>
              <div className="d3x-row" style={{ margin: '8px 0 6px' }}>
                <button className="d3x-btn on" onClick={addHumanPair}>＋ 一男一女双人</button>
                <button className="d3x-btn" title="添加旧版简易色块小人（仅用于临时占位）" onClick={() => addObject('character', 'capsule')}>几何小人占位</button>
              </div>
              <div className="d3x-tip" style={{ marginBottom: 12 }}>点上方卡片直接加入真人；添加后在 3D 画面里直接拖动站位，右侧可一键换形象、换动作。</div>

              <div className="d3x-sec-t"><span>把真人图放进场景当立牌 <em>辅助构图</em></span></div>
              <div className="d3x-row" style={{ marginBottom: 8 }}>
                <button className="d3x-btn" onClick={() => { setSrcOpen(v => !v); setPropOpen(false); setModelsOpen(false) }}>{srcOpen ? '收起画布图片' : '选画布里的图片'}</button>
                <button className="d3x-btn" onClick={() => fileRef.current && fileRef.current.click()}>⇪ 上传本地图片</button>
              </div>
              {srcOpen && ((sources || []).length ? <div className="cxe-d3-srcgrid" style={{ marginBottom: 12 }}>{(sources || []).map((s, i) => <button key={i} title={s.name} onClick={() => addBillboard(s)}><img src={s.url} alt="" /></button>)}</div> : <div className="d3x-tip">画布里还没有图片，可点上方上传本地图片。</div>)}

              <div className="d3x-sec-t">
                <span>添加道具布景</span>
                <small onClick={() => setPropOpen(v => !v)}>{propOpen ? '收起分组' : '全部分类'}</small>
              </div>
              <input className="d3x-obj-in" style={{ marginBottom: 8 }} placeholder="搜索道具，如 桌 / 树 / 车" value={q} onChange={e => setQ(e.target.value)} />
              {(ql ? [{ g: '', arr: filteredProps.map(p => p[0]) }] : PROP_GROUPS.map(([g, arr]) => ({ g, arr }))).map(grp => (
                <div key={grp.g || 'all'} style={{ marginBottom: 10 }}>
                  {grp.g && <div className="d3x-tip" style={{ margin: '4px 0 6px', color: 'rgba(255,255,255,.62)' }}>{grp.g} · 写实模型</div>}
                  {!ql && grp.arr.length === 0 ? null : (
                    <div className="d3x-pcard-grid">
                      {grp.arr.map(k => {
                        const lb = (PROP_MODELS.find(p => p[0] === k) || ['', k])[1]
                        const pm = PROP_GLB_MAP[k]
                        const isOn = selObj?.kind === 'prop' && selObj?.model === k
                        return (
                          <button key={k} type="button" className={'d3x-pcard' + (isOn ? ' on' : '')} onClick={() => addObject('prop', k)} title={'点击添加：' + lb}>
                            {pm ? <img src={pm.thumb} alt={lb} loading="lazy" /> : <div className="d3x-pball" />}
                            <span>{lb}</span>
                          </button>
                        )
                      })}
                      {ql && !grp.arr.length && <div className="d3x-tip">没找到「{q}」相关道具</div>}
                    </div>
                  )}
                </div>
              ))}

              <div className="d3x-sec-t" style={{ marginTop: 10 }}><span>3D 模型（GLB，可带动画）</span><small onClick={() => modelFileRef.current && modelFileRef.current.click()}>上传</small></div>
              <div className="d3x-row">
                <button className="d3x-btn" onClick={() => modelFileRef.current && modelFileRef.current.click()}>⇪ 上传模型</button>
              </div>
              {recentModels.length > 0 && <div style={{ marginTop: 7 }}>{recentModels.slice(0, 4).map((m, i) => <button key={i} className="cxe-d3-recent" style={{ width: '100%', marginBottom: 4 }} title={m.url} onClick={() => addModel(m)}><i>◈</i>{m.name}</button>)}</div>}

              <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => {
                const f = e.target.files && e.target.files[0]; if (!f) return
                const fr = new FileReader(); fr.onload = () => { addBillboard({ url: String(fr.result || ''), name: f.name }); }; fr.readAsDataURL(f)
                e.target.value = ''
              }} />
              <input ref={modelFileRef} type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" style={{ display: 'none' }} onChange={e => {
                const f = e.target.files && e.target.files[0]; if (f) uploadModel(f)
                e.target.value = ''
              }} />
            </div>
          )}

          {lTab === 'fx' && (
            <div className="d3x-pane">
              <div className="d3x-card">
                <div className="d3x-sec-t" style={{ marginTop: 0 }}><span>✦ 添加 3D 特效到时间轴</span></div>
                <div className="d3x-tip" style={{ lineHeight: 1.6, marginBottom: 8 }}>设定「第几秒触发」和「跟着谁动」，点击下面卡片即可排到时间轴。配合动作里的「法术轰击 / 挥剑斩击 / 前翻滚」效果最震撼！</div>
                <div className="d3x-row" style={{ marginBottom: 8 }}>
                  <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>第
                    <input type="number" min="0" max="60" step="0.5" value={fxAddSec} onChange={e => setFxAddSec(Math.max(0, Number(e.target.value) || 0))} style={{ width: 58, background: '#1a1f30', border: '1px solid rgba(124,140,255,.3)', color: '#fff', borderRadius: 6, padding: '4px 6px' }} />
                  秒触发</label>
                  <button type="button" className="d3x-btn sm" onClick={() => setFxAddSec(+Number(playT.toFixed(2)))}>取游标 {playT.toFixed(1)}s</button>
                </div>
                <div className="d3x-fld-l"><span>跟随目标（移动特效中心或跟随角色）</span></div>
                <select className="d3x-sel" value={fxBindId} onChange={e => setFxBindId(e.target.value)}>
                  <option value="">固定位置（落在下方坐标或选中角色处）</option>
                  {curObjs.filter(o => o.kind === 'character').map(o => <option key={o.id} value={o.id}>跟随角色：{o.name}（含朝向）</option>)}
                </select>
                {!fxBindId && (
                  <div className="d3x-row" style={{ marginTop: 6 }}>
                    <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,.55)' }}>中心坐标 x / z：</span>
                    <input type="number" step="0.5" defaultValue="0" id="d3x-fx-posx" style={{ width: 56, background: '#1a1f30', border: '1px solid rgba(124,140,255,.3)', color: '#fff', borderRadius: 6, padding: '3px 5px' }} />
                    <input type="number" step="0.5" defaultValue="0" id="d3x-fx-posz" style={{ width: 56, background: '#1a1f30', border: '1px solid rgba(124,140,255,.3)', color: '#fff', borderRadius: 6, padding: '3px 5px' }} />
                  </div>
                )}
              </div>

              <div className="d3x-fx-grid">
                {D3_FX_TYPES.map(f => (
                  <button key={f.key} type="button" className="d3x-fx-card" onClick={() => {
                    if (!fxBindId) {
                      const ex = document.getElementById('d3x-fx-posx'), ez = document.getElementById('d3x-fx-posz')
                      if (ex && ez) window.__d3LastFxPos = [Number(ex.value) || 0, 0, Number(ez.value) || 0]
                    }
                    addFxEvent(f.key, fxAddSec)
                    if (!fxBindId && window.__d3LastFxPos) {
                      setTimeout(() => {
                        const list = scRef.current.fxEvents || []
                        const last = list[list.length - 1]
                        if (last && last.type === f.key) update(s2 => ({ ...s2, fxEvents: (s2.fxEvents || []).map(e => e.id === last.id ? { ...e, pos: window.__d3LastFxPos } : e) }), true)
                        window.__d3LastFxPos = null
                      }, 30)
                    }
                  }} title={f.sub + '（默认持续 ' + f.dur + ' 秒）'}>
                    <span className="ic" style={{ background: f.color + '26', color: f.color, borderColor: f.color + '55' }}>{f.icon}</span>
                    <span className="tx"><b>{f.label}</b><small>{f.sub}</small></span>
                    <em>+{f.dur}s</em>
                  </button>
                ))}
              </div>

              <div className="d3x-sec-t" style={{ marginTop: 14 }}><span>已排入时间轴的特效 <em>{curFxList.length} 个</em></span></div>
              {curFxList.length ? curFxList.map(ev => {
                const spec = D3_FX_TYPES.find(x => x.key === ev.type) || D3_FX_TYPES[0]
                const ch = curObjs.find(o => o.id === ev.bindCharId)
                return (
                  <div key={ev.id} className={'d3x-fx-item' + (selFxId === ev.id ? ' on' : '')} onClick={() => { setSelFxId(ev.id); setSelMoveId(''); setSelKf(null); seekTo(Number(ev.start) || 0) }}>
                    <span className="badge" style={{ color: spec.color }}>{spec.icon}</span>
                    <div className="info">
                      <b>{spec.label}</b>
                      <small>第 {Number(ev.start).toFixed(1)}s ~ {(Number(ev.start) + Number(ev.duration)).toFixed(1)}s · {ch ? '跟随 ' + ch.name : '固定位置'}</small>
                    </div>
                    <button type="button" className="d3x-btn sm" onClick={e => { e.stopPropagation(); delFx(ev.id) }}>删</button>
                  </div>
                )
              }) : <div className="d3x-tip">还没有排特效，点上方卡片立即添加。开启顶部「◐ 白模预览」后，特效也会自动变成纯浅灰白模几何体。</div>}
            </div>
          )}

          {lTab === 'camera' && (
            <div className="d3x-pane">
              <div className="d3x-card">
                <div className="d3x-sec-t"><span>当前操控镜头</span><small onClick={() => editCam && addCamera()}>＋ 新机位</small></div>
                <select className="d3x-sel" value={editCam ? editCam.id : ''} onChange={e => { setView(e.target.value); setSel({ kind: 'camera', id: e.target.value }) }}>
                  {!editCam && <option value="">暂无机位</option>}
                  {curCams.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <div className="d3x-fld-l"><span>拍摄主体（镜头围着谁转）</span></div>
                <select className="d3x-sel" value={subjId} onChange={e => setSubjId(e.target.value)}>
                  <option value="">自动选主要角色</option>
                  {charsForSubj.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>

              <div className="d3x-sec-t"><span>景别（人物在画面里多大）</span><em style={{ fontStyle: 'normal', fontSize: 11, color: '#9fb0ff' }}>当前画面：{shotInfo ? shotInfo.shotZh : '-'}</em></div>
              <div className="d3x-grid6" style={{ marginBottom: 12 }}>
                {D3_SHOT_SIZES.map(([k, lb, sub]) => <button key={k} className={'d3x-cell' + (sizeKeyUi === k ? ' on' : '')} onClick={() => applyCamShot(k, angleKeyUi)}><b>{lb}</b><span>{sub}</span></button>)}
              </div>

              <div className="d3x-sec-t"><span>机位角度（从哪个方向拍）</span></div>
              <div className="d3x-grid6" style={{ marginBottom: 12 }}>
                {D3_ANGLE_PRESETS.map(([k, lb, sub]) => <button key={k} className={'d3x-cell' + (angleKeyUi === k ? ' on' : '')} onClick={() => applyCamShot(sizeKeyUi, k)}><b style={{ fontSize: 12 }}>{lb}</b><span>{sub}</span></button>)}
              </div>

              <div className="d3x-sec-t"><span>镜头焦段（透视与压缩感）</span><em style={{ fontStyle: 'normal', fontSize: 11, color: '#9fb0ff' }}>等效约 {D3_FOV_MM(editCam?.fov)}mm</em></div>
              <div className="d3x-lens-row">
                {D3_LENS_PRESETS.map(([k, lb, fov, sub]) => <button key={k} className={'d3x-lens' + (Math.abs((editCam?.fov || 35) - fov) < 4 ? ' on' : '')} onClick={() => changeFovKeepSize(fov)}><b>{lb} · {D3_FOV_MM(fov)}mm</b><span>{sub}</span></button>)}
              </div>
              <input className="d3x-range" type="range" min="16" max="78" value={Number(editCam?.fov) || 35} onChange={e => changeFovKeepSize(Number(e.target.value))} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'rgba(255,255,255,.65)', marginTop: 5, cursor: 'pointer' }}>
                <input type="checkbox" checked={keepSizeOnZoom} onChange={e => setKeepSizeOnZoom(e.target.checked)} /> 变焦时保持人物大小不变（只改背景压缩感）
              </label>

              <div className="d3x-row" style={{ marginTop: 10, marginBottom: 14 }}>
                <button className="d3x-btn" onClick={aimAtSubject} title="把镜头看点移回主角身上">◎ 镜头对准主角</button>
                <button className="d3x-btn" onClick={() => { const E = engineRef.current; if (E && editCam) { E.setOrbitFromCamera(editCam); setView('director') } }}>用导演视角微调</button>
              </div>

              <div className="d3x-sec-t"><span>机位列表 <em>{curCams.length} 个 · 连播按此顺序</em></span><small onClick={() => addCamera()}>＋ 把当前视角存为机位</small></div>
              <div className="d3x-camlist">
                {curCams.map((c, i) => {
                  const info = d3AnalyzeShot(sc, c, aspect, '')
                  const on = infoCam && infoCam.id === c.id
                  return (
                    <div key={c.id} className={'d3x-camcard' + (on ? ' on' : '')} onClick={() => { setView(c.id); setSel({ kind: 'camera', id: c.id }) }}>
                      <div className="d3x-camcard-t"><b>{i + 1}. {c.name}</b><span>{info.shotZh}</span></div>
                      <div className="d3x-camcard-m">{info.mm}mm · {info.heightZh}{c.runnable === false ? '' : ''}</div>
                      <div className="d3x-row" style={{ marginTop: 6 }} onClick={e => e.stopPropagation()}>
                        <button className="d3x-btn sm" onClick={() => { setView(c.id); setSel(null) }}>看画面</button>
                        <button className="d3x-btn sm" onClick={() => {
                          const nn = window.prompt('给这个机位起个好认的名字', c.name || '')
                          if (nn && nn.trim()) update(s => ({ ...s, cameras: (s.cameras || []).map(x => x.id === c.id ? { ...x, name: nn.trim().slice(0, 20) } : x) }))
                        }}>改名</button>
                        <button className="d3x-btn sm" onClick={() => {
                          const nc = { ...c, id: uid('c'), name: (c.name || '机位') + ' 副本', pos: [+(Number(c.pos?.[0]) || 0 + 1).toFixed(2), c.pos?.[1] || 2, c.pos?.[2] || 4] }
                          const ncPos = [(Number(c.pos?.[0]) || 0) + 1.1, c.pos?.[1] || 2, c.pos?.[2] || 4].map(v => +Number(v).toFixed(2))
                          update(s => ({ ...s, cameras: [...(s.cameras || []), { ...nc, pos: ncPos }] }))
                          setView(nc.id)
                        }}>复制</button>
                        <button className="d3x-btn sm" disabled={curCams.length <= 1} onClick={() => {
                          const rest = curCams.filter(x => x.id !== c.id)
                          update(s => ({ ...s, cameras: (s.cameras || []).filter(x => x.id !== c.id), activeCam: rest[0] ? rest[0].id : s.activeCam }))
                          if (view === c.id) setView('director')
                          if (sel && sel.id === c.id) setSel(null)
                        }}>删除</button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {lTab === 'light' && (
            <div className="d3x-pane">
              <div className="d3x-sec-t"><span>电影光效预设 <em>一键出质感</em></span></div>
              <div className="d3x-light-grid" style={{ marginBottom: 14 }}>
                {D3_LIGHT_STYLES.map(([k, lb, sub]) => <button key={k} className="d3x-light-card" onClick={() => applyLightStyle(k)}><b>{lb}</b><span>{sub}</span></button>)}
              </div>

              <div className="d3x-sec-t"><span>时间与背景</span></div>
              <div className="d3x-grid6" style={{ marginBottom: 10 }}>
                {Object.keys(D3_ENV_PRESETS).map(k => <button key={k} className={'d3x-cell' + (sc.env === k ? ' on' : '')} onClick={() => applyPreset(k)}><b style={{ fontSize: 12.5 }}>{D3_ENV_PRESETS[k].label}</b></button>)}
              </div>
              <div className="d3x-card">
                <label className="cxe-d3-f row" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}><span>显示地面</span><input type="checkbox" checked={sc.showGround !== false} onChange={e => update({ showGround: e.target.checked })} /></label>
                <label className="cxe-d3-f row" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}><span>显示网格线</span><input type="checkbox" checked={sc.showGrid !== false} onChange={e => update({ showGrid: e.target.checked })} /></label>
                <div className="d3x-row" style={{ marginTop: 8 }}>
                  <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,.6)' }}>背景色</span>
                  <div className="d3x-swatch"><input type="color" value={sc.bg || '#171717'} onChange={e => update({ bg: e.target.value }, true)} /></div>
                  <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,.6)', marginLeft: 8 }}>地面色</span>
                  <div className="d3x-swatch"><input type="color" value={sc.ground || '#242424'} onChange={e => update({ ground: e.target.value }, true)} /></div>
                </div>
              </div>

              <div className="d3x-sec-t"><span>整体明暗与主光强度</span></div>
              <div className="d3x-card">
                <div className="d3x-fld-l"><span>画面亮度（曝光）</span><b>{Number(sc.exposure || 1).toFixed(2)}</b></div>
                <input className="d3x-range" type="range" min="0.4" max="2.2" step="0.02" value={Number(sc.exposure) || 1} onChange={e => update({ exposure: Number(e.target.value) }, true)} />
                <div className="d3x-fld-l"><span>主光亮度</span><b>{Number(sc.key?.intensity || 0).toFixed(1)}</b></div>
                <input className="d3x-range" type="range" min="0" max="8" step="0.1" value={Number(sc.key?.intensity) || 0} onChange={e => update(s => ({ ...s, key: { ...(s.key || {}), intensity: Number(e.target.value) } }), true)} />
                <div className="d3x-row" style={{ marginTop: 8 }}>
                  <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,.6)' }}>主光颜色</span>
                  <input type="color" value={sc.key?.color || '#ffffff'} onChange={e => update(s => ({ ...s, key: { ...(s.key || {}), color: e.target.value } }), true)} />
                  <label style={{ fontSize: 11.5, color: 'rgba(255,255,255,.65)', marginLeft: 'auto', cursor: 'pointer' }}><input type="checkbox" checked={sc.key?.castShadow !== false} onChange={e => update(s => ({ ...s, key: { ...(s.key || {}), castShadow: e.target.checked } }))} /> 投影阴影</label>
                </div>
              </div>

              <div className="d3x-sec-t"><span>专业参数微调</span><small onClick={() => setAdvLightOpen(v => !v)}>{advLightOpen ? '收起' : '展开高级项'}</small></div>
              {advLightOpen && (
                <div className="d3x-card">
                  <div className="d3x-fld-l"><span>主光水平方位</span><b>{Number(sc.key?.az) || 0}°</b></div>
                  <input className="d3x-range" type="range" min="-180" max="180" value={Number(sc.key?.az) || 0} onChange={e => update(s => ({ ...s, key: { ...(s.key || {}), az: Number(e.target.value) } }), true)} />
                  <div className="d3x-fld-l"><span>主光仰角</span><b>{Number(sc.key?.el) || 45}°</b></div>
                  <input className="d3x-range" type="range" min="5" max="90" value={Number(sc.key?.el) || 45} onChange={e => update(s => ({ ...s, key: { ...(s.key || {}), el: Number(e.target.value) } }), true)} />
                  <div className="d3x-fld-l"><span>补光强度</span><b>{Number(sc.fill?.intensity || 0).toFixed(1)}</b></div>
                  <input className="d3x-range" type="range" min="0" max="6" step="0.1" value={Number(sc.fill?.intensity) || 0} onChange={e => update(s => ({ ...s, fill: { ...(s.fill || {}), intensity: Number(e.target.value) } }), true)} />
                  <div className="d3x-fld-l"><span>轮廓光强度</span><b>{Number(sc.rim?.intensity || 0).toFixed(1)}</b></div>
                  <input className="d3x-range" type="range" min="0" max="6" step="0.1" value={Number(sc.rim?.intensity) || 0} onChange={e => update(s => ({ ...s, rim: { ...(s.rim || {}), intensity: Number(e.target.value) } }), true)} />
                  <div className="d3x-fld-l"><span>地面不透明度</span><b>{Number(sc.groundOpacity) || 0}%</b></div>
                  <input className="d3x-range" type="range" min="0" max="100" value={Number(sc.groundOpacity) || 0} onChange={e => update({ groundOpacity: Number(e.target.value) }, true)} />
                </div>
              )}
            </div>
          )}
          </React.Fragment>)}
        </div>

        {/* 中间：3D 视口 + 取景框遮幅 + 底部视角切换胶囊 */}
        <div className="cxe-d3-view" ref={viewWrapRef} style={{ '--d3-tl-h': tlOpen ? '252px' : '0px' }} onContextMenu={handleViewContextMenu}>
          <div className="cxe-d3-mount" ref={mountRef} />

          {/* 人物头顶名称标签 + 选中时周围圆形快捷按钮（图三/图五参考） */}
          <div className="d3x-ov-layer">
            {curObjs.filter(o => (o.kind === 'character' || o.kind === 'model')).map(o => {
              const isS = sel && sel.kind === 'object' && sel.id === o.id
              return (
                <div key={o.id} ref={el => { if (el) charTagElsRef.current[o.id] = el; else delete charTagElsRef.current[o.id] }} className="d3x-char-tag" style={{ display: 'none' }}>
                  <div className="d3x-char-name">{o.name || '角色'}</div>
                  {isS && (
                    <div className="d3x-quick-btns">
                      <button type="button" className="qb" title="动作与静态姿势" onClick={(e) => { e.stopPropagation(); openActionPanelFor(o.id) }}>♟</button>
                      <button type="button" className="qb" title="镜头聚焦该角色" onClick={(e) => { e.stopPropagation(); focusObjInScene(o.id) }}>◎</button>
                      <button type="button" className="qb" title="为TA绘制移动轨迹" onClick={(e) => { e.stopPropagation(); startDrawFor(o.id) }}>∿</button>
                    </div>
                  )}
                </div>
              )
            })}
            {curCams.map(c => (
              <React.Fragment key={'cl_' + c.id}>
                <div ref={el => { if (el) camLabelElsRef.current[c.id] = el; else delete camLabelElsRef.current[c.id] }} className={'d3x-cam-name' + (sel && sel.kind === 'camera' && sel.id === c.id ? ' on' : '')} style={{ display: 'none' }} onClick={(e) => { e.stopPropagation(); setSel({ kind: 'camera', id: c.id, part: 'pos' }); setTab('prop') }}>{c.name}</div>
                <div ref={el => { if (el) camHeightElsRef.current[c.id] = el; else delete camHeightElsRef.current[c.id] }} className="d3x-cam-h" style={{ display: 'none' }}>1.62m</div>
              </React.Fragment>
            ))}
          </div>

          {/* 左侧悬浮工具条：移动/旋转/缩放下拉 + 眼睛开关 + 新增机位 + 绘制轨迹（图四/图五参考） */}
          <div className="d3x-left-tools" onMouseDown={e => e.stopPropagation()}>
            <div className="d3x-tf-dd">
              <button type="button" className={'d3x-lt-btn' + (tfMenuOpen ? ' on' : '')} onClick={() => setTfMenuOpen(v => !v)} title="切换鼠标变换模式：移动 / 旋转 / 缩放">
                <span className="ic">{transformMode === 'translate' ? '✥' : (transformMode === 'rotate' ? '↻' : '⤢')}</span>
                <span>{transformMode === 'translate' ? '移动' : (transformMode === 'rotate' ? '旋转' : '缩放')}</span>
                <small>▾</small>
              </button>
              {tfMenuOpen && (
                <div className="d3x-tf-menu" ref={(node) => {
                  if (!node) return
                  const btn = node.parentElement && node.parentElement.querySelector('.d3x-lt-btn')
                  if (!btn) return
                  const br = btn.getBoundingClientRect(), mr = node.getBoundingClientRect()
                  const vh = window.innerHeight, vw = window.innerWidth
                  const belowOk = br.bottom + mr.height + 8 <= vh
                  const top = belowOk ? br.bottom + 6 : Math.max(56, br.top - mr.height - 6)
                  const left = Math.max(8, Math.min(br.left, vw - mr.width - 8))
                  node.style.position = 'fixed'; node.style.left = left + 'px'; node.style.top = top + 'px'; node.style.right = 'auto'; node.style.bottom = 'auto'; node.style.margin = 0; node.style.zIndex = 9990
                }}>
                  {[['rotate', '旋转', '↻'], ['scale', '缩放', '⤢'], ['translate', '移动', '➤']].map(([mk, ml, mi]) => (
                    <button key={mk} type="button" className={'d3x-tf-item' + (transformMode === mk ? ' on' : '')} onClick={() => { setTransformMode(mk); transformModeRef.current = mk; setTfMenuOpen(false); if (view !== 'director') setView('director') }}>
                      <span>{mk === transformMode ? '✓' : ''}</span><span className="mi">{mi}</span><span>{ml}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button type="button" className={'d3x-lt-btn icon' + (showHelpers ? ' on-sub' : '')} title={showHelpers ? '隐藏辅助标记（人物名字、机位线框与三轴手柄）' : '显示辅助标记'} onClick={() => setShowHelpers(v => !v)}>
              {showHelpers ? '👁' : '🚫'}
            </button>
            <button type="button" className="d3x-lt-btn icon" title="新增机位（放在当前导演视角）" onClick={() => addCamera()}>
              🎥<small>新机位</small>
            </button>
            <button type="button" className={'d3x-lt-btn' + (drawMode ? ' on-draw' : '')} title="为选中角色在地面单击绘制移动路径，自动生成时间轴行走/奔跑关键帧" onClick={() => drawMode ? cancelDraw() : startDrawFor(sel && sel.kind === 'object' ? sel.id : null)}>
              <span className="ic">∿</span><span>{drawMode ? '退出绘制' : '绘制轨迹'}</span>
            </button>
          </div>

          {/* 绘制轨迹浮动提示条（居中偏上，绝不超底部屏幕） */}
          {drawMode && (
            <div className="d3x-draw-bar" onMouseDown={e => e.stopPropagation()}>
              <span className="t">正在为「{selObj ? selObj.name : '角色'}」绘制轨迹 · 地面单击加点（已 {pathCount} 点）· 双击结束</span>
              <button type="button" className={'mini' + (drawSpeed === 'walk' ? ' on' : '')} onClick={() => setDrawSpeed('walk')}>行走</button>
              <button type="button" className={'mini' + (drawSpeed === 'run' ? ' on' : '')} onClick={() => setDrawSpeed('run')}>奔跑</button>
              <button type="button" className="mini ok" onClick={commitDrawnPath}>✓ 完成</button>
              <button type="button" className="mini" onClick={cancelDraw}>取消 Esc</button>
            </div>
          )}

          {/* 隐藏对象恢复胶囊（确保隐藏后随时一键找回，绝不误丢） */}
          {curObjs.filter(o => o.hidden).length > 0 && (
            <div className="d3x-hidden-pill" onMouseDown={e => e.stopPropagation()}>
              <span>{curObjs.filter(o => o.hidden).length} 个对象已隐藏</span>
              <button type="button" onClick={() => update(s => ({ ...s, objects: (s.objects || []).map(o => ({ ...o, hidden: false })) }))}>全部显示</button>
            </div>
          )}

          {/* 右键菜单（图一/图二参考，自适应上下显示） */}
          {ctxMenu && (
            <div ref={(node) => {
              if (node) {
                const wrap = viewWrapRef.current
                if (wrap) {
                  const r = node.getBoundingClientRect(), wr = wrap.getBoundingClientRect()
                  let ny = ctxMenu.y, nx = ctxMenu.x
                  if (r.bottom > wr.bottom - 8) ny = Math.max(8, Math.min(ctxMenu.y, wr.bottom - 8 - r.height - wr.top))
                  if (ny < 4) ny = Math.max(8, wr.height - r.height - 8)
                  if (r.right > wr.right - 6) nx = Math.max(8, wr.width - r.width - 8)
                  if (Math.abs(ny - ctxMenu.y) > 1 || Math.abs(nx - ctxMenu.x) > 1) setCtxMenu(prev => prev ? { ...prev, x: nx, y: ny } : null)
                }
              }
            }} className="d3x-ctx-menu" style={{ left: ctxMenu.x, top: ctxMenu.y }} onMouseDown={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
              {(() => {
                const canPaste = !!getClipData()
                const o = ctxMenu.oid ? curObjs.find(x => x.id === ctxMenu.oid) : null
                const act = (fn) => (e) => { e.stopPropagation(); setCtxMenu(null); fn() }
                if (!o) return (
                  <>
                    <button type="button" className="mi-btn" disabled={!canPaste} onClick={act(() => pasteObjectAt(ctxMenu.groundPoint))}><span>📋 粘贴到此处</span><small>Ctrl+V</small></button>
                    <div className="divi" />
                    <button type="button" className="mi-btn" onClick={act(() => addHumanObject(null, ctxMenu.groundPoint || [0, 0, 0]))}><span>👤 新增角色</span></button>
                    <button type="button" className="mi-btn" onClick={act(() => addCamera())}><span>🎥 新增机位</span></button>
                    <button type="button" className="mi-btn" onClick={act(() => { setSel(null) })}><span>⌫ 清空选择</span></button>
                    <button type="button" className="mi-btn" onClick={act(() => { setView('director'); const E = engineApi(); if (E && E.resetView) E.resetView() })}><span>⟳ 重置视角</span></button>
                  </>
                )
                return (
                  <>
                    <button type="button" className="mi-btn" onClick={act(() => { openActionPanelFor(o.id); if (o.kind !== 'character') setStatus('已打开右侧属性面板') })}><span>♟ 姿势调节</span></button>
                    <div className="divi" />
                    <button type="button" className="mi-btn" onClick={act(() => duplicateObject(o.id))}><span>❏ 创建副本</span><small>Ctrl+D</small></button>
                    <button type="button" className="mi-btn" disabled={!canPaste} onClick={act(() => pasteObjectAt(ctxMenu.groundPoint))}><span>📋 粘贴到此处</span><small>Ctrl+V</small></button>
                    <button type="button" className="mi-btn" onClick={act(() => focusObjInScene(o.id))}><span>◎ 聚焦选区</span><small>F</small></button>
                    <div className="divi" />
                    <button type="button" className="mi-btn" onClick={act(() => { patchObjById(o.id, { hidden: !o.hidden }); setStatus(o.hidden ? '已恢复显示「' + o.name + '」' : '已隐藏「' + o.name + '」') })}><span>{o.hidden ? '👁 显示' : '🚫 隐藏'}</span><small>H</small></button>
                    <button type="button" className="mi-btn" onClick={act(() => { patchObjById(o.id, { locked: !o.locked }); setStatus(o.locked ? '已解锁「' + o.name + '」' : '已锁定「' + o.name + '」') })}><span>{o.locked ? '🔓 解锁' : '🔒 锁定'}</span><small>L</small></button>
                    <button type="button" className="mi-btn" onClick={act(() => { if (viewWrapRef.current) setRenameBox({ x: ctxMenu.x, y: Math.max(8, Math.min(ctxMenu.y, viewWrapRef.current.clientHeight - 110)), value: o.name || '', id: o.id }) })}><span>✎ 重命名</span><small>F2</small></button>
                    <div className="divi" />
                    <button type="button" className="mi-btn danger" onClick={act(() => { update(s => ({ ...s, objects: (s.objects || []).filter(x => x.id !== o.id) })); setSel(null) })}><span>🗑 删除</span><small>Delete</small></button>
                  </>
                )
              })()}
            </div>
          )}

          {/* 重命名小浮窗 */}
          {renameBox && (
            <div className="d3x-rename-box" style={{ left: renameBox.x, top: renameBox.y }} onMouseDown={e => e.stopPropagation()}>
              <div className="t">重命名对象</div>
              <input autoFocus value={renameBox.value} onChange={e => setRenameBox({ ...renameBox, value: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') submitRename(); if (e.key === 'Escape') setRenameBox(null) }} />
              <div className="r">
                <button type="button" className="d3x-btn sm" onClick={() => setRenameBox(null)}>取消</button>
                <button type="button" className="d3x-btn sm on" onClick={submitRename}>确定</button>
              </div>
            </div>
          )}

          <div className="d3x-view-ops">
            <button className={view === 'director' ? 'on' : ''} onClick={() => exitTlToFreeCam('director')}>自由导演视角</button>
            {infoCam && view !== 'director' && !(tlOpen && tlCamView) && <span className="d3x-view-camname">正在看：{infoCam.name}</span>}
            {tlOpen && tlCamView && <span className="d3x-tl-tag" title="当前时间轴播放头所处的运镜状态">⏱ {activeMoveSeg ? (D3_MOVE_INFO[activeMoveSeg.move] || {}).zh : '当前机位画面'} · {playT.toFixed(1)}s</span>}
            <button onClick={() => setHelp(v => !v)} title="操作说明">? 操作说明</button>
          </div>

          {/* 机位取景框 DOM 覆盖层（与 WebGL scissor 精确对齐） */}
          {view !== 'director' && mode !== 'dynamic' && !split && !(tlOpen && tlCamView) && infoCam && (
            <div className="d3x-frame-border" style={{ left: frameRect.x, top: frameRect.y, width: frameRect.w, height: frameRect.h }}>
              {sc.showThirds !== false && (
                <>
                  <div className="d3x-frame-third-v" style={{ left: '33.33%' }} />
                  <div className="d3x-frame-third-v" style={{ left: '66.66%' }} />
                  <div className="d3x-frame-third-h" style={{ top: '33.33%' }} />
                  <div className="d3x-frame-third-h" style={{ top: '66.66%' }} />
                </>
              )}
              <div className="d3x-frame-tag">{infoCam.name} · {shotInfo?.shotZh} · {shotInfo?.mm}mm · 框内即出图画面</div>
            </div>
          )}
          {split && mode !== 'dynamic' && <div className="cxe-d3-splithint"><span>左：导演视角参考</span><span>右：当前机位画面</span></div>}
          {mode === 'dynamic' && <div className="cxe-d3-dyn">多机位连播中：{curCams.map(c => c.name).join(' → ')}</div>}

          {help && (
            <div className="cxe-d3-help" style={{ top: 54, bottom: 'auto', left: 12, right: 'auto', maxWidth: 340 }}>
              <div className="cxe-d3-help-h"><b>三步做出电影镜头（超简单）</b><button onClick={() => setHelp(false)}>×</button></div>
              <div className="cxe-d3-help-g" style={{ lineHeight: 1.75, fontSize: 12 }}>
                <span>1. 左侧「摆角色道具」：点角色或模板，在画面里直接拖动小人站位；右上角小地图能一眼看清谁面朝谁。</span>
                <span>2. 左侧「选镜头构图」：点一下「特写 / 中景」「正面 / 过肩拍」，镜头自动摆好，不需要算坐标！</span>
                <span>3. 自由视角下：按住鼠标拖动旋转方向、滚轮拉远拉近、WASD 平移；点对象选中后在右侧面板改朝向和动作。</span>
                <span>4. 点右上角「出镜头到画布」：自动在画布生成「构图参考图 + 写好提示词的镜头节点」，关掉导演台就能直接生成！</span>
                <span>5. 做视频点「⏱ 时间轴排戏」：在轨道上双击某秒加人物关键帧、点快捷按钮加运镜，点「▶ 播放」实时看整段戏；满意后点「按时间轴出分镜段」一键把每段变成画布上带运镜与动作提示词的视频镜头节点！</span>
              </div>
            </div>
          )}

          {/* 底部悬浮视角胶囊（编号从 1 开始，带景别名） */}
          {mode !== 'dynamic' && (
            <div className="cxe-d3-cams d3x-cams d3x-cams-bottom">
              <button className={view === 'director' && !(tlOpen && tlCamView) ? 'on' : ''} onClick={() => exitTlToFreeCam('director')}>导演视角</button>
              {curCams.map((c, i) => (
                <button key={c.id} className={view === c.id && !(tlOpen && tlCamView) ? 'on' : ''} onClick={() => exitTlToFreeCam(c.id)} title={c.name + '（点击查看该机位取景框）'}>{i + 1} · {c.name}</button>
              ))}
              <button className="add" onClick={() => { exitTlToFreeCam(view === 'director' ? 'director' : view); addCamera() }} title="把当前导演视角保存成机位">＋ 新机位</button>
            </div>
          )}
          {status && <div className="d3x-status-pill" title={status}>{status}</div>}

          {/* 时间轴排戏与运镜面板 */}
          {tlOpen && (
            <div className="d3x-tl" onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
              <div className="d3x-tl-head">
                <button type="button" className={'d3x-tl-play' + (playing ? ' on' : '')} onClick={togglePlay}>{playing ? '⏸ 暂停' : '▶ 播放'}</button>
                <button type="button" className="d3x-tl-b" onClick={resetPlay} title="停止播放并回到 0 秒恢复自由视角">⏹ 复位</button>
                <span className="d3x-tl-clock"><b>{playT.toFixed(1)}</b>s / {tlData.duration.toFixed(0)}s</span>
                <label className="d3x-tl-lab">总时长<input className="d3x-tl-num" type="number" min={4} max={60} value={tlData.duration} onChange={e => saveTl({ ...tlData, duration: Math.max(4, Math.min(60, Number(e.target.value) || 10)) })} />秒</label>
                <label className="d3x-tl-chk" title="勾选后画面实时按时间轴运镜镜头取景；取消勾选可一边看时间轴一边自由转视角看人物走位"><input type="checkbox" checked={tlCamView} onChange={e => { setTlCamView(e.target.checked); tlLiveRef.current.camPreview = e.target.checked }} />运镜取景</label>
                <button type="button" className="d3x-tl-b" onClick={autoDemoTimeline} title="一键生成 12 秒示范人物动作与三段连续运镜">✦ 一键排戏</button>
                <button type="button" className="d3x-tl-b" onClick={applyFrameToScene} title="把当前游标所在秒的人物位置与动作写回场景">◎ 应用此帧</button>
                <button type="button" className={'d3x-tl-b' + (recTl ? ' del' : '')} onClick={startRecordTimeline} title={recTl ? '点击提前停止并保存已录制的视频' : '把当前时间轴从 0 秒完整录制成视频文件下载（配合顶部「白模预览」即可录白模动作视频，用于动作参考或视频生视频）'}>{recTl ? '■ 停止并保存' : '⬇ 录视频'}</button>
                <button type="button" className="d3x-tl-b" style={{ borderColor: 'rgba(124,200,255,.45)', color: '#a8dcff' }} disabled={exportProg !== null} onClick={() => { setMp4Dur(Math.min(12, tlData.duration)); setMp4Modal(true) }} title="按 24fps 逐帧精确渲染时间轴（人物动作+运镜+特效），绝不跳帧卡顿，导出标准白模/特效参考视频">⬇ 逐帧导出</button>
                <button type="button" className="d3x-tl-exp" disabled={busy} onClick={doExportTimeline} title={onlyImage ? '按运镜段拆成参考图节点到画布' : '按运镜段拆成「参考图节点 → 视频镜头节点」到画布，自带运镜英文提示词、分秒动作时间表与对应时长'}>{busy ? '导出中…' : (onlyImage ? '⇪ 按时间轴出参考图' : '⇪ 按时间轴出分镜段')}</button>
                <button type="button" className="d3x-tl-close" onClick={closeTimeline} title="收起时间轴并恢复场景摆放">×</button>
              </div>

              <div className="d3x-tl-grid">
                <div className="d3x-tl-sides">
                  <div className="d3x-tl-side">秒刻度</div>
                  <div className="d3x-tl-side">🎥 运镜</div>
                  <div className="d3x-tl-side">✦ 特效</div>
                  <div className="d3x-tl-side char-side">
                    <select value={tlTrackCharId} onChange={e => setTlCharId(e.target.value)} title="选择要排动作时间表的表演角色">
                      {!tlTrackCharId && <option value="">选角色</option>}
                      {curObjs.filter(o => o.kind === 'character').map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </div>
                </div>
                <div className="d3x-tl-tracks" ref={tlTrackRef} onPointerDown={startScrub}>
                  <div className="d3x-tl-ruler">
                    {Array.from({ length: Math.floor(tlData.duration) + 1 }).map((_, i) => (
                      <span key={i} style={{ left: (2 + i / tlData.duration * 96) + '%' }}>{i % 2 === 0 || tlData.duration <= 15 ? i + 's' : ''}</span>
                    ))}
                  </div>
                  <div className="d3x-tl-lane cam-lane">
                    {tlData.camMoves.map(m => (
                      <button key={m.id} type="button" className={'d3x-tl-cblk' + (selMoveId === m.id ? ' on' : '')}
                        style={{ left: (2 + m.start / tlData.duration * 96) + '%', width: ((m.end - m.start) / tlData.duration * 96) + '%' }}
                        onPointerDown={e => { e.stopPropagation(); setSelMoveId(m.id); setSelKf(null); setSelFxId(''); seekTo(m.start) }}
                        title={`${(D3_MOVE_INFO[m.move] || {}).zh} · ${m.start}s ~ ${m.end}s（点击选中后可在下方修改）`}>
                        {(D3_MOVE_INFO[m.move] || {}).zh}
                      </button>
                    ))}
                    {!tlData.camMoves.length && <div className="d3x-tl-empty-tip">还没有运镜：点击下方快捷运镜按钮即可插入一段</div>}
                  </div>
                  <div className="d3x-tl-lane fx-lane">
                    {curFxList.map(ev => {
                      const spec = D3_FX_TYPES.find(x => x.key === ev.type) || D3_FX_TYPES[0]
                      return (
                        <button key={ev.id} type="button" className={'d3x-tl-cblk fx-blk' + (selFxId === ev.id ? ' on' : '')}
                          style={{ left: (2 + (Number(ev.start) || 0) / tlData.duration * 96) + '%', width: Math.max(4, (Number(ev.duration) || 1) / tlData.duration * 96) + '%', borderColor: spec.color + '99', background: spec.color + '38' }}
                          onPointerDown={e => { e.stopPropagation(); setSelFxId(ev.id); setSelMoveId(''); setSelKf(null); seekTo(Number(ev.start) || 0) }}
                          title={`${spec.label} · 第 ${Number(ev.start).toFixed(1)}s 起持续 ${Number(ev.duration).toFixed(1)}s（点下方改秒数）`}>
                          {spec.icon} {spec.label}
                        </button>
                      )
                    })}
                    {!curFxList.length && <div className="d3x-tl-empty-tip">还没有特效：点左侧「④ 特效」选择剑气 / 爆炸 / 落雷 / 万剑齐发等加入当前秒</div>}
                  </div>
                  <div className="d3x-tl-lane char-lane" onDoubleClick={e => {
                    e.stopPropagation()
                    if (!tlTrackChar) return
                    const r = e.currentTarget.getBoundingClientRect()
                    const rawRatio = (e.clientX - r.left) / Math.max(1, r.width)
                    const tSec = Math.max(0, Math.min(tlData.duration, (rawRatio - 0.02) / 0.96 * tlData.duration))
                    recordKeyframe(+tSec.toFixed(1))
                  }}>
                    {((tlData.charTracks || {})[tlTrackCharId] || []).map(k => (
                      <button key={k.id} type="button" className={'d3x-tl-kf' + (selKf && selKf.id === k.id ? ' on' : '')}
                        style={{ left: (2 + k.time / tlData.duration * 96) + '%' }}
                        onPointerDown={e => { e.stopPropagation(); setSelKf({ oid: tlTrackCharId, id: k.id }); setSelMoveId(''); setSelFxId(''); setTlCharId(tlTrackCharId); seekTo(k.time) }}
                        title={`第 ${k.time}s · ${(D3_MOCAP_MAP[k.anim] && D3_MOCAP_MAP[k.anim].label) || (CHAR_ANIMS.find(a => a[0] === k.anim) || [])[1] || k.anim}（点击定位编辑）`} />
                    ))}
                    {!((tlData.charTracks || {})[tlTrackCharId] || []).length && <div className="d3x-tl-empty-tip">双击此处任意秒位置，即可给「{tlTrackChar ? tlTrackChar.name : '角色'}」记一个动作关键帧</div>}
                  </div>
                  <div className="d3x-tl-cursor" style={{ left: (2 + playT / tlData.duration * 96) + '%' }}><i /></div>
                </div>
              </div>

              <div className="d3x-tl-edit">
                {selMoveId && tlData.camMoves.some(m => m.id === selMoveId) ? (() => {
                  const m = tlData.camMoves.find(x => x.id === selMoveId)
                  return (
                    <>
                      <span className="d3x-tl-etag cam">运镜段</span>
                      <select className="d3x-tl-sel wide" value={m.move} onChange={e => patchMove(m.id, { move: e.target.value })}>
                        {D3_MOVE_KEYS.map(k => <option key={k} value={k}>{D3_MOVE_INFO[k].zh}</option>)}
                      </select>
                      <select className="d3x-tl-sel" value={m.sizeKey} onChange={e => patchMove(m.id, { sizeKey: e.target.value })} title="景别">
                        {D3_SHOT_SIZES.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}
                      </select>
                      <select className="d3x-tl-sel" value={m.angleKey} onChange={e => patchMove(m.id, { angleKey: e.target.value })} title="拍摄角度">
                        {D3_ANGLE_PRESETS.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}
                      </select>
                      <select className="d3x-tl-sel subj" value={m.subjectId || ''} onChange={e => patchMove(m.id, { subjectId: e.target.value })} title="镜头围绕哪个主体">
                        <option value="">自动主体</option>
                        {charsForSubj.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </select>
                      <label className="d3x-tl-lab">从<input className="d3x-tl-num sm" type="number" step="0.5" value={m.start} onChange={e => patchMove(m.id, { start: Number(e.target.value) })} /></label>
                      <label className="d3x-tl-lab">到<input className="d3x-tl-num sm" type="number" step="0.5" value={m.end} onChange={e => patchMove(m.id, { end: Number(e.target.value) })} />秒</label>
                      <button type="button" className="d3x-tl-b del" onClick={() => delMove(m.id)}>删除此运镜</button>
                    </>
                  )
                })() : (selKf && curObjs.some(o => o.id === selKf.oid) && (tlData.charTracks[selKf.oid] || []).some(k => k.id === selKf.id)) ? (() => {
                  const o = curObjs.find(x => x.id === selKf.oid)
                  const k = (tlData.charTracks[selKf.oid] || []).find(x => x.id === selKf.id)
                  return (
                    <>
                      <span className="d3x-tl-etag kf">{o.name} · 关键帧</span>
                      <label className="d3x-tl-lab">第<input className="d3x-tl-num sm" type="number" step="0.5" min="0" value={k.time} onChange={e => patchKeyframe(selKf.oid, k.id, { time: Number(e.target.value) })} />秒</label>
                      <span className="d3x-tl-lab">动作</span>
                      <select className="d3x-tl-sel" value={k.anim} onChange={e => patchKeyframe(selKf.oid, k.id, { anim: e.target.value })}>
                        {CHAR_ANIMS.map(([ak, lb]) => <option key={ak} value={ak}>{lb}</option>)}
                      </select>
                      <label className="d3x-tl-lab">朝向<input className="d3x-tl-num sm" type="number" step="15" value={Math.round(k.rotY)} onChange={e => patchKeyframe(selKf.oid, k.id, { rotY: Number(e.target.value) })} />°</label>
                      <button type="button" className="d3x-tl-b" onClick={() => patchKeyframe(selKf.oid, k.id, { pos: [...(o.pos || [0, 0, 0])], rotY: Number(o.rotY) || 0 })} title="读取场景中该角色当前拖拽好的站位">抓取当前站位</button>
                      <button type="button" className="d3x-tl-b del" onClick={() => delKeyframe(selKf.oid, k.id)}>删除关键帧</button>
                    </>
                  )
                })() : (
                  selFx ? (
                    <>
                      <span className="d3x-tl-etag kf">✦ {((D3_FX_TYPES.find(x => x.key === selFx.type) || {}).label) || '特效'}</span>
                      <label className="d3x-tl-lab">第<input className="d3x-tl-num sm" type="number" step="0.2" min="0" value={selFx.start} onChange={e => patchFx(selFx.id, { start: Math.max(0, Number(e.target.value) || 0) })} />秒触发</label>
                      <label className="d3x-tl-lab">持续<input className="d3x-tl-num sm" type="number" step="0.2" min="0.3" value={selFx.duration} onChange={e => patchFx(selFx.id, { duration: Math.max(0.3, Number(e.target.value) || 1) })} />秒</label>
                      <label className="d3x-tl-lab">大小<input className="d3x-tl-num sm" type="number" step="0.1" min="0.3" max="4" value={selFx.scale || 1} onChange={e => patchFx(selFx.id, { scale: Math.max(0.3, Number(e.target.value) || 1) })} />×</label>
                      <label className="d3x-tl-lab">左右偏移<input className="d3x-tl-num sm" type="number" step="0.5" value={selFx.pos?.[0] || 0} onChange={e => { const p = [...(selFx.pos || [0, 0, 0])]; p[0] = Number(e.target.value) || 0; patchFx(selFx.id, { pos: p }) }} /></label>
                      <label className="d3x-tl-lab">前后偏移<input className="d3x-tl-num sm" type="number" step="0.5" value={selFx.pos?.[2] || 0} onChange={e => { const p = [...(selFx.pos || [0, 0, 0])]; p[2] = Number(e.target.value) || 0; patchFx(selFx.id, { pos: p }) }} /></label>
                      <select className="d3x-tl-sel subj" value={selFx.bindCharId || ''} onChange={e => patchFx(selFx.id, { bindCharId: e.target.value })} title="绑定角色后特效跟着该角色走">
                        <option value="">固定位置</option>
                        {curObjs.filter(o => o.kind === 'character').map(o => <option key={o.id} value={o.id}>跟随：{o.name}</option>)}
                      </select>
                      <button type="button" className="d3x-tl-b" onClick={() => { tlLiveRef.current = { ...tlLiveRef.current, t: Number(selFx.start), preview: true, playing: false }; setPlayT(Number(selFx.start)) }} title="把时间轴游标定位到该特效触发瞬间查看效果">◎ 预览触发</button>
                      <button type="button" className="d3x-tl-b del" onClick={() => delFx(selFx.id)}>删除特效</button>
                    </>
                  ) : (
                  <>
                    <span className="d3x-tl-lab" style={{ marginRight: 2 }}>在 {playT.toFixed(1)}s 加运镜：</span>
                    {[['push', '缓推近'], ['pull', '拉远'], ['slideL', '左横移'], ['slideR', '右横移'], ['orbitL', '左环绕'], ['rise', '升镜'], ['follow', '跟随'], ['handheld', '手持感']].map(([mk2, ml]) => (
                      <button key={mk2} type="button" className="d3x-tl-chip" onClick={() => addMoveAt(playT, mk2, 3)}>+ {ml}</button>
                    ))}
                    {tlTrackChar && <button type="button" className="d3x-tl-chip kf" onClick={() => recordKeyframe(playT)} title={`把「${tlTrackChar.name}」当前在场景中的站位与动作记录到第 ${playT.toFixed(1)} 秒`}>◆ 记人物关键帧</button>}
                  </>
                )
                )}
              </div>
            </div>
          )}
        </div>

        {/* 右栏：选中对象时显示「人话属性」，否则显示「当前镜头提示词与构图自检」 */}
        <div className="d3x-right">
          {selObj ? (
            <>
              <div className="d3x-right-h"><span>正在调整：{selObj.name}</span><button className="d3x-btn sm" onClick={() => setSel(null)}>看镜头提示词</button></div>
              <div className="d3x-pane">
                <div className="d3x-card">
                  <div className="d3x-fld-l" style={{ marginTop: 0 }}><span>名字（方便区分角色）</span></div>
                  <input className="d3x-obj-in" value={selObj.name || ''} onChange={e => patchSel({ name: e.target.value })} />
                </div>

                <div className="d3x-sec-t"><span>朝向（角色脸朝哪边）</span></div>
                <div className="d3x-face-btns" style={{ marginBottom: 8 }}>
                  <button className="d3x-btn sm" onClick={() => {
                    const E = engineRef.current
                    const camDef = infoCam ? { pos: infoCam.pos } : { pos: E ? E.directorPose().pos : [4, 2, 5] }
                    faceTowards(selObj, camDef.pos[0], camDef.pos[2])
                  }}>面向镜头</button>
                  <button className="d3x-btn sm" onClick={() => {
                    const others = curObjs.filter(o => o.id !== selObj.id && (o.kind === 'character' || o.kind === 'model'))
                    if (!others.length) { setStatus('场景里还没有其他角色可面向'); return }
                    others.sort((a, b) => Math.hypot(a.pos[0] - selObj.pos[0], a.pos[2] - selObj.pos[2]) - Math.hypot(b.pos[0] - selObj.pos[0], b.pos[2] - selObj.pos[2]))
                    faceTowards(selObj, others[0].pos[0], others[0].pos[2])
                  }}>面向对手</button>
                  <button className="d3x-btn sm" onClick={() => patchSel({ rotY: ((Number(selObj.rotY) || 0) + 180) % 360 })}>转身180°</button>
                </div>
                <div className="d3x-fld-l"><span>旋转角度</span><b>{Math.round(Number(selObj.rotY) || 0)}°</b></div>
                <input className="d3x-range" type="range" min="0" max="360" value={Number(selObj.rotY) || 0} onChange={e => patchSel({ rotY: Number(e.target.value) })} />
                <div className="d3x-row" style={{ marginTop: 6 }}>
                  <button className="d3x-btn sm" onClick={() => patchSel({ rotY: ((Number(selObj.rotY) || 0) - 45 + 360) % 360 })}>↺ 左转45°</button>
                  <button className="d3x-btn sm" onClick={() => patchSel({ rotY: ((Number(selObj.rotY) || 0) + 45) % 360 })}>↻ 右转45°</button>
                  <span style={{ fontSize: 11, color: 'rgba(255,255,255,.45)', marginLeft: 'auto' }}>白线指示方向</span>
                </div>

                {selObj.kind === 'character' && (
                  <>
                    <div className="d3x-sec-t" style={{ marginTop: 14 }}><span>角色形象 <em>换人不换站位</em></span></div>
                    <div className="d3x-human-mini-grid">
                      {HUMAN_MODEL_PRESETS.map(p => (
                        <button key={p.key} className={'d3x-human-mini' + (selObj.modelUrl === p.url ? ' on' : '')} title={p.label + ' · ' + p.sub} onClick={() => patchSel({ modelUrl: p.url, humanKey: p.key, name: p.label })}>
                          <img src={p.thumb} alt={p.label} loading="lazy" />
                          <span>{p.label}</span>
                        </button>
                      ))}
                    </div>
                    <div className="d3x-row" style={{ marginTop: 6, marginBottom: 4 }}>
                      <button className={'d3x-btn sm' + (!selObj.modelUrl ? ' on' : '')} style={!selObj.modelUrl ? { borderColor: '#7c8cff', color: '#fff' } : {}} onClick={() => patchSel({ modelUrl: '', humanKey: '', name: '几何小人' })}>几何小人</button>
                      {!selObj.modelUrl && <span style={{ fontSize: 11, color: 'rgba(255,255,255,.5)' }}>点上方头像即可升级为真人</span>}
                    </div>
                    <div ref={actPanelRef} className="d3x-act-pro" style={{ marginTop: 12 }}>
                      <div className="d3x-ap-tabs">
                        <button type="button" className={actTab === 'action' ? 'on' : ''} onClick={() => setActTab('action')}>动作</button>
                        <button type="button" className={actTab === 'pose' ? 'on' : ''} onClick={() => setActTab('pose')}>静态姿势</button>
                      </div>
                      <div className="d3x-ap-search">
                        <span>⌕</span>
                        <input placeholder={actTab === 'action' ? '搜索动作，如 推掌 / 劈砍 / 跑' : '搜索姿势，如 抱臂 / 叉腰 / 打坐'} value={actQuery} onChange={e => setActQuery(e.target.value)} />
                        {actQuery && <i onClick={() => setActQuery('')}>×</i>}
                      </div>
                      <div className="d3x-ap-subbar">
                        <div className="l">
                          <button type="button" className={actScope === 'all' ? 'on' : ''} onClick={() => setActScope('all')}>全部预设</button>
                          <button type="button" className={actScope === 'fav' ? 'on' : ''} onClick={() => setActScope('fav')}>我的</button>
                        </div>
                        <span className="applied">应用到：{selObj.name}</span>
                      </div>
                      {actTab === 'action' && (
                        <div className="d3x-chip-row" style={{ marginTop: 6, marginBottom: 4 }}>
                          <button type="button" className={'d3x-chip' + (actCat === 'all' ? ' on' : '')} style={actCat === 'all' ? { borderColor: '#7c8cff', color: '#fff' } : {}} onClick={() => setActCat('all')}>全部动作</button>
                          <button type="button" className={'d3x-chip' + (actCat === 'mocap' ? ' on' : '')} style={actCat === 'mocap' ? { borderColor: '#7c8cff', background: 'rgba(124,140,255,.25)', color: '#fff' } : { borderColor: 'rgba(124,140,255,.35)', color: '#c9d2ff' }} onClick={() => setActCat('mocap')}>✦ 真动捕高难动作（{D3_MOCAP_CLIPS.length}）</button>
                        </div>
                      )}
                      {(() => {
                        const src = actTab === 'action' ? D3_ACTION_CARD_LIST : D3_POSE_CARD_LIST
                        const ql = actQuery.trim().toLowerCase()
                        const list = src.filter(it => {
                          if (actTab === 'action' && actCat === 'mocap' && !isMocapAnim(it.key)) return false
                          if (actScope === 'fav' && !favAnims.includes(it.key)) return false
                          if (ql && !(it.label.toLowerCase().includes(ql) || it.key.toLowerCase().includes(ql) || (it.sub || '').toLowerCase().includes(ql))) return false
                          return true
                        })
                        return list.length ? (
                          <div className="d3x-ap-grid">
                            {list.map(it => {
                              const on = (selObj.anim || 'idle') === it.key
                              const fav = favAnims.includes(it.key)
                              return (
                                <div key={it.key} role="button" tabIndex={0} className={'d3x-ap-card' + (on ? ' on' : '')} onClick={() => chooseAnim(it.key)} onKeyDown={e => { if (e.key === 'Enter') chooseAnim(it.key) }} title={it.sub || it.label}>
                                  <div className="thumb">
                                    <img src={it.thumb} alt={it.label} loading="lazy" />
                                    <span className="star" title={fav ? '移出我的常用' : '收藏到我的'} onClick={(e) => { e.stopPropagation(); toggleFavAnim(it.key) }}>{fav ? '★' : '☆'}</span>
                                    {on && <em className="check">✓</em>}
                                  </div>
                                  <div className="nm">{it.label}</div>
                                </div>
                              )
                            })}
                          </div>
                        ) : <div className="d3x-ap-empty">{actScope === 'fav' ? '「我的」里还没有匹配项，点卡片右上角 ☆ 收藏常用动作' : '没找到匹配的动作，换个关键词试试'}</div>
                      })()}
                      {agentActOpen && (
                        <div className="d3x-ap-agentbox">
                          <input placeholder="描述动作，如：白衣侠客挥剑劈砍 / 抱拳行礼 / 盘腿打坐" value={agentActText} onChange={e => setAgentActText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') runAgentAct() }} />
                          <div className="r"><button type="button" onClick={() => setAgentActOpen(false)}>取消</button><button type="button" className="ok" onClick={runAgentAct}>生成并应用</button></div>
                        </div>
                      )}
                      <button type="button" className="d3x-ap-agentbtn" onClick={() => setAgentActOpen(v => !v)}>✦ Agent生成</button>
                    </div>
                    <div style={{ marginTop: 8, marginBottom: 6, display: 'flex', gap: 6 }}>
                      <button type="button" className="d3x-btn sm" style={{ flex: 1 }} onClick={() => patchSel({ locked: !selObj.locked })}>{selObj.locked ? '🔒 已锁定(点我解锁)' : '🔓 锁定防拖动 L'}</button>
                      <button type="button" className="d3x-btn sm" style={{ flex: 1 }} onClick={() => patchSel({ hidden: true })}>🚫 暂时隐藏 H</button>
                    </div>
                    <button type="button" className="d3x-kf-quick" onClick={() => { if (!tlOpen) openTimeline(); recordKeyframe(playT) }}>⏱ 在 {playT.toFixed(1)}s 记时间轴关键帧</button>
                    {selObj.modelUrl && <div className="d3x-tip" style={{ marginTop: 6 }}>坐下臀部约在离地 0.5m 处（下方高度框可调）；飞行/跃起会自动离地悬浮。</div>}
                  </>
                )}
                {selObj.kind === 'model' && (
                  <div className="d3x-card" style={{ marginTop: 12 }}>
                    <div className="d3x-fld-l" style={{ marginTop: 0 }}><span>模型骨骼动作</span></div>
                    <select className="d3x-sel" value={selObj.anim || ''} onChange={e => patchSel({ anim: e.target.value })}>
                      <option value="">{(glbAnims[selObj.id] || []).length ? '默认动画' : '无内置动画'}</option>
                      {(glbAnims[selObj.id] || []).map(nm => <option key={nm} value={nm}>{nm}</option>)}
                    </select>
                  </div>
                )}

                <div className="d3x-card" style={{ marginTop: 12 }}>
                  <div className="d3x-fld-l" style={{ marginTop: 0 }}><span>人物/道具大小</span><b>{(Number(selObj.scale) || 1).toFixed(2)}×</b></div>
                  <input className="d3x-range" type="range" min="0.4" max="2.5" step="0.05" value={Number(selObj.scale) || 1} onChange={e => patchSel({ scale: Number(e.target.value) })} />
                  {selObj.kind !== 'billboard' && (
                    <>
                      <div className="d3x-fld-l"><span>{selObj.kind === 'character' && selObj.modelUrl ? '标记色（小地图圆点区分用）' : '外观颜色'}</span></div>
                      <div className="d3x-row">
                        {D3_CHAR_COLORS.map(([c]) => <button key={c} onClick={() => patchSel({ color: c })} style={{ width: 22, height: 22, borderRadius: 6, background: c, border: (selObj.color || '').toLowerCase() === c.toLowerCase() ? '2px solid #fff' : '1px solid rgba(255,255,255,.2)', cursor: 'pointer' }} />)}
                        <input type="color" value={selObj.color || '#9aa4b2'} onChange={e => patchSel({ color: e.target.value })} />
                      </div>
                    </>
                  )}
                  {selObj.kind === 'prop' && (
                    <>
                      <div className="d3x-fld-l"><span>替换造型</span></div>
                      <select className="d3x-sel" value={selObj.model || 'box'} onChange={e => patchSel({ model: e.target.value })}>{PROP_MODELS.map(([k, lb]) => <option key={k} value={k}>{lb}</option>)}</select>
                    </>
                  )}
                  <div className="d3x-fld-l"><span>位置微调（也可直接在 3D 画面里拖动）</span></div>
                  <div className="cxe-d3-xyz">
                    <input type="number" step="0.2" title="左右位置 X" value={Number(selObj.pos?.[0]) || 0} onChange={e => patchPos(0, Number(e.target.value))} />
                    <input type="number" step="0.2" title="离地高度 Y（大于 0 即悬空）" value={Number(selObj.pos?.[1]) || 0} onChange={e => patchPos(1, Number(e.target.value))} />
                    <input type="number" step="0.2" title="前后位置 Z" value={Number(selObj.pos?.[2]) || 0} onChange={e => patchPos(2, Number(e.target.value))} />
                  </div>
                  <div className="d3x-tip">左=左右 X，中=离地高度 Y（&gt;0 悬空），右=前后 Z；也可直接在 3D 画面里拖动站位。</div>
                </div>

                <div className="d3x-row">
                  <button className="d3x-btn" style={{ flex: 1 }} onClick={dupSel}>⧉ 复制一个</button>
                  <button className="d3x-btn" style={{ flex: 1, color: '#fca5a5' }} onClick={delSel}>删除</button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="d3x-right-h">
                <span>当前镜头分析 <small>{infoCam ? infoCam.name : ''}</small></span>
                <button className="d3x-btn sm" onClick={() => copyText(shotInfo?.en || '', 'en')}>{copied === 'en' ? '已复制 ✓' : '复制提示词'}</button>
              </div>
              <div className="d3x-pane">
                {infoCam ? (
                  <>
                    {sel && sel.kind === 'camera' && (
                      <div className="d3x-card" style={{ marginBottom: 12, borderColor: 'rgba(242,201,76,.35)' }}>
                        <div className="d3x-sec-t" style={{ marginTop: 0 }}><span>🎥 机位位置与朝向调节</span></div>
                        <div className="d3x-row" style={{ marginBottom: 6 }}>
                          <button type="button" className={'d3x-btn sm' + ((sel.part || 'pos') !== 'target' ? ' on' : '')} style={{ flex: 1 }} onClick={() => { setView('director'); setSel({ kind: 'camera', id: infoCam.id, part: 'pos' }) }}>✥ 拖动机身位置</button>
                          <button type="button" className={'d3x-btn sm' + (sel.part === 'target' ? ' on' : '')} style={{ flex: 1 }} onClick={() => { setView('director'); setSel({ kind: 'camera', id: infoCam.id, part: 'target' }) }}>◎ 拖动红点改看向</button>
                        </div>
                        <div className="d3x-tip" style={{ fontSize: 11, lineHeight: 1.6 }}>切到「自由导演视角」：画面中的机位线框可直接点选；用红绿蓝三轴手柄拖动位置/高度，或按住线框水平拖动；点击地面红点拖动可改变镜头注视点。</div>
                        <div className="d3x-row" style={{ marginTop: 6 }}>
                          <button type="button" className="d3x-btn sm" onClick={() => { const y = (Number(infoCam.pos?.[1]) || 1.6); update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === infoCam.id ? { ...c, pos: [c.pos[0], +Math.max(0.2, y - 0.3).toFixed(2), c.pos[2]] } : c) })) }}>机位降低 0.3m</button>
                          <button type="button" className="d3x-btn sm" onClick={() => { const y = (Number(infoCam.pos?.[1]) || 1.6); update(s => ({ ...s, cameras: (s.cameras || []).map(c => c.id === infoCam.id ? { ...c, pos: [c.pos[0], +Math.min(30, y + 0.3).toFixed(2), c.pos[2]] } : c) })) }}>机位升高 0.3m</button>
                        </div>
                      </div>
                    )}
                    <div className="d3x-sec-t"><span>切换机位</span><small onClick={() => setLTab('camera')}>去改构图 →</small></div>
                    <select className="d3x-sel" value={infoCam.id} onChange={e => setView(e.target.value)} style={{ marginBottom: 10 }}>
                      {curCams.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>

                    <div className="d3x-sec-t"><span>构图智能自检</span></div>
                    {(shotInfo?.checks || []).map((c, i) => <div key={i} className={'d3x-check ' + c.type}><span>{c.type === 'ok' ? '✔' : '⚠'}</span><span>{c.text}</span></div>)}
                    <button className="d3x-btn block" style={{ marginBottom: 12 }} onClick={aimAtSubject}>◎ 一键把镜头对准主角</button>

                    <div className="d3x-sec-t"><span>中文镜头说明</span><small onClick={() => copyText(shotInfo?.zh || '', 'zh')}>{copied === 'zh' ? '已复制 ✓' : '复制中文'}</small></div>
                    <div className="d3x-prompt-zh" style={{ marginBottom: 12 }}>{shotInfo?.zh}</div>

                    <div className="d3x-sec-t"><span>画风与角色补充 <em>自动拼进提示词</em></span></div>
                    <textarea className="d3x-ta" value={sc.stylePrompt || ''} placeholder="例：白衣古装侠客，超写实真人影视，冷白皮，精致五官，电影质感（保留人物长相与参考图一致）" onChange={e => update({ stylePrompt: e.target.value }, true)} />
                    <div className="d3x-tip" style={{ marginBottom: 10 }}>这里补充你项目的角色外观与画风，输出每个镜头时会自动带上，不用每个镜头重写一遍。</div>

                    <div className="d3x-sec-t"><span>英文镜头提示词（出图更稳）</span><small onClick={() => copyText(shotInfo?.en || '', 'en')}>{copied === 'en' ? '已复制 ✓' : '复制'}</small></div>
                    <div className="d3x-prompt-box">{shotInfo?.en}</div>
                  </>
                ) : <div className="cxe-d3-empty">还没有机位，点下方「＋」添加一个机位。</div>}
              </div>
            </>
          )}
        </div>
      </div>
      {mp4Modal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(5,7,14,.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setMp4Modal(false)}>
          <div style={{ width: 420, borderRadius: 14, background: '#161a28', border: '1px solid rgba(124,140,255,.4)', padding: 20, color: '#eef0ff', boxShadow: '0 20px 60px rgba(0,0,0,.6)' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>⬇ 逐帧精确导出预演视频（24fps 不丢帧）</div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,.62)', lineHeight: 1.6, marginBottom: 14 }}>按 LibTV 白模工作流逐帧离线渲染：每一帧的时间严格按 1/24 秒推进人物动作、运镜和 3D 特效，不受电脑卡顿影响，导出后可直接拖进画布作为「参考视频」驱动视频模型生成最终大片。</div>
            <div style={{ fontSize: 13, marginBottom: 8 }}>导出时长</div>
            <div className="d3x-chip-row" style={{ marginBottom: 14 }}>
              {[4, 6, 8, 12, Math.round(tlData.duration)].filter((v, i, arr) => arr.indexOf(v) === i).map(d => (
                <button key={d} type="button" className="d3x-chip" style={mp4Dur === d ? { borderColor: '#7c8cff', background: 'rgba(124,140,255,.25)', color: '#fff' } : {}} onClick={() => setMp4Dur(d)}>{d} 秒</button>
              ))}
            </div>
            <div style={{ fontSize: 13, marginBottom: 8 }}>画面模式</div>
            <div className="d3x-chip-row" style={{ marginBottom: 16 }}>
              <button type="button" className="d3x-chip" style={mp4Mode === 'white' ? { borderColor: '#d8d8d8', background: 'rgba(255,255,255,.18)', color: '#fff' } : {}} onClick={() => setMp4Mode('white')}>◐ 纯白模预演（推荐喂 AI）</button>
              <button type="button" className="d3x-chip" style={mp4Mode === 'color' ? { borderColor: '#7c8cff', background: 'rgba(124,140,255,.25)', color: '#fff' } : {}} onClick={() => setMp4Mode('color')}>✦ 彩色真人+彩色特效预览</button>
            </div>
            <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,.5)', marginBottom: 14, lineHeight: 1.5 }}>浏览器支持 H.264 硬编码时直接输出标准 MP4（LibTV 同款编码）；固定输出 24fps H.264 MP4（与 LibTV 白模视频编码规格一致）。</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="d3x-btn" onClick={() => setMp4Modal(false)}>取消</button>
              <button type="button" className="d3x-btn pri" onClick={doExportFrameVideo}>开始逐帧导出（{mp4Dur}s）</button>
            </div>
          </div>
        </div>
      )}
      {exportProg !== null && (
        <div style={{ position: 'fixed', left: '50%', top: 80, transform: 'translateX(-50%)', zIndex: 9998, padding: '12px 22px', borderRadius: 12, background: 'rgba(20,24,38,.95)', border: '1px solid rgba(124,140,255,.5)', color: '#fff', fontSize: 13, boxShadow: '0 12px 32px rgba(0,0,0,.45)' }}>
          正在逐帧精确渲染导出… <b style={{ color: '#a8dcff' }}>{exportProg}%</b>（请勿关闭导演台）
        </div>
      )}
      {renderStoryboardModal()}
    </div>
  )
}
