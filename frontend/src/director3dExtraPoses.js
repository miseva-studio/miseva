// 导演台扩展动作与静态姿势库：与 director3dTimeline.js 的 D3_CHAR_ANIM_MAP 配合提供中英文提示词
// 坐标约定（rig.innerRoot 局部系）：+Z 为角色正前方，+Y 向上，L(左)在 +X，R(右)在 -X

export const D3_EXTRA_ACTIONS = [
  { key: 'push', label: '双掌推击', sub: '弓步发力 · 正面推掌' },
  { key: 'slash', label: '挥臂劈砍', sub: '举臂下劈 · 躯干随动' },
  { key: 'parry', label: '交叉格挡', sub: '双臂上架 · 护头防身' },
  { key: 'bow', label: '抱拳行礼', sub: '抱拳于胸 · 欠身致意' },
  { key: 'point', label: '剑指前方', sub: '单臂指敌 · 眼神凌厉' },
  { key: 'throw', label: '投掷甩臂', sub: '后摆蓄力 · 向前抛出' },
  { key: 'kneel', label: '单膝跪地', sub: '右膝点地 · 抱拳领命' },
  { key: 'crouch', label: '半蹲蓄势', sub: '沉胯马步 · 蓄力待发' },
  { key: 'dodge', label: '侧身闪避', sub: '急撤重心 · 避让攻击' },
  { key: 'fall', label: '倒地仰卧', sub: '仰面平躺 · 倒地不起' },
]

export const D3_STATIC_POSES = [
  { key: 'poseStand', label: '挺拔立正', sub: '自然直立 · 微微挺胸' },
  { key: 'poseCross', label: '抱臂而立', sub: '双臂抱胸 · 沉稳审视' },
  { key: 'poseAkimb', label: '单手叉腰', sub: '左手叉腰 · 右手垂放' },
  { key: 'poseBack', label: '负手而立', sub: '双手背后 · 高手气质' },
  { key: 'poseChin', label: '托腮思考', sub: '一手托颌 · 凝神思索' },
  { key: 'poseBowHi', label: '鞠躬致意', sub: '上身前倾 · 礼貌欠身' },
  { key: 'poseMedit', label: '盘腿打坐', sub: '静坐调息 · 双手结印' },
]

export const D3_ALL_ANIM_CHOICES = (() => {
  const base = [['idle', '站立'], ['walk', '行走'], ['run', '奔跑'], ['punch', '出拳'], ['kick', '踢腿'], ['fly', '飞行'], ['jump', '跃起'], ['wave', '挥手'], ['arms', '举手'], ['sit', '坐下']]
  return [...base, ...D3_EXTRA_ACTIONS.map(a => [a.key, a.label]), ...D3_STATIC_POSES.map(a => [a.key, a.label])]
})()

export const D3_EXTRA_ANIM_EN_MAP = {
  push: { zh: '双掌推击', en: 'thrusting both palms forward in a powerful martial arts strike' },
  slash: { zh: '挥臂劈砍', en: 'swinging the right arm down in a fierce overhead sword slash arc' },
  parry: { zh: '交叉格挡', en: 'raising crossed forearms above the head to block an incoming strike' },
  bow: { zh: '抱拳行礼', en: 'holding hands clasped in a traditional fist-and-palm salute and bowing slightly' },
  point: { zh: '剑指前方', en: 'pointing one arm straight forward with two fingers extended in a sword-finger gesture' },
  throw: { zh: '投掷甩臂', en: 'winding up the right arm back and hurling an object forward' },
  kneel: { zh: '单膝跪地', en: 'kneeling down on one knee with head slightly bowed in respect' },
  crouch: { zh: '半蹲蓄势', en: 'sinking into a low martial arts horse stance gathering power' },
  dodge: { zh: '侧身闪避', en: 'leaning and stepping sideways sharply to dodge an attack' },
  fall: { zh: '倒地仰卧', en: 'lying flat on the back motionless on the ground' },
  poseStand: { zh: '挺拔立正', en: 'standing tall and upright with a confident posture' },
  poseCross: { zh: '抱臂而立', en: 'standing still with arms folded across the chest' },
  poseAkimb: { zh: '单手叉腰', en: 'standing with one hand on the hip and the other hanging naturally' },
  poseBack: { zh: '负手而立', en: 'standing calmly with both hands clasped behind the back' },
  poseChin: { zh: '托腮思考', en: 'resting one hand under the chin in deep thought' },
  poseBowHi: { zh: '鞠躬致意', en: 'bowing deeply from the waist in a polite salutation' },
  poseMedit: { zh: '盘腿打坐', en: 'sitting cross-legged in meditation with hands resting on knees' },
}

// H: { aimNaturalArm, curlHumanFingersNatural, R, lerp3, rootB, inner, bn }
export function applyExtraPose(rig, anim, t, H) {
  if (!H || !H.aimNaturalArm) return false
  const { aimNaturalArm, curlHumanFingersNatural, R, lerp3, rootB, inner } = H
  const tt = t + (rig.seed || 0)
  const wave = Math.sin(tt * 2.2)
  const isStatic = anim.indexOf('pose') === 0

  if (anim === 'push') {
    // 双掌推击：弓步向前，双臂猛推双掌，掌心朝前，节奏性发力前送
    const pulse = isStatic ? 0.5 : (Math.sin(tt * 3.4) * 0.5 + 0.5)
    const reach = 0.35 + pulse * 0.65 // 0.35 蓄收 -> 1 推出
    const uL = lerp3([0.38, -0.72, 0.36], [0.24, -0.22, 0.95], reach)
    const lL = lerp3([0.12, -0.05, 0.99], [0.04, 0.02, 1], reach)
    aimNaturalArm(rig, 'L', null, uL, lL, [0, 0.05, 1], 82, 0.14)
    aimNaturalArm(rig, 'R', null, [-uL[0], uL[1], uL[2]], [-lL[0], lL[1], lL[2]], [0, 0.05, 1], -82, 0.14)
    curlHumanFingersNatural(rig.byName, 0.12, false)
    R('spine01', 1, 0, 0, 12 + pulse * 8)
    R('spine01', 0, 1, 0, -6 + pulse * 10)
    R('upperleg01L', 1, 0, 0, -40); R('lowerleg01L', 1, 0, 0, 42)
    R('upperleg01R', 1, 0, 0, 26); R('lowerleg01R', 1, 0, 0, 18)
    if (rootB) { rootB.position.y -= 0.09 + pulse * 0.03; rootB.position.z += pulse * 0.08 }
    return true
  }
  if (anim === 'bow') {
    // 抱拳行礼：左掌覆右拳于胸前中线，身体微躬，头微低
    aimNaturalArm(rig, 'R', null, [-0.30, -0.78, 0.45], [0.62, -0.12, 0.78], [0.82, 0.18, 0.54], -18, 0.9)
    aimNaturalArm(rig, 'L', null, [0.26, -0.80, 0.48], [-0.55, -0.08, 0.80], [-0.8, 0.2, 0.55], 18, 0.22)
    curlHumanFingersNatural(rig.byName, 0.35, true)
    R('spine01', 1, 0, 0, 13 + wave * 1.5)
    R('spine02', 1, 0, 0, 9)
    R('head', 1, 0, 0, 9)
    return true
  }
  if (anim === 'point') {
    // 剑指前方：右臂伸直指向前方，左手背在身后，身体微侧
    const pulse = isStatic ? 0 : wave * 0.02
    aimNaturalArm(rig, 'R', null, [-0.08, -0.06 + pulse, 1], [0, 0.02, 1], [0, 0.03, 1], -88, 0.78)
    aimNaturalArm(rig, 'L', null, [0.24, -0.9, -0.34], [-0.2, -0.95, -0.22], [-0.25, -0.98, -0.1], 35, 0.7)
    // 伸直食指、中指（剑指），无名指小指弯曲
    const bn = rig.byName
    for (let f = 3; f <= 5; f++) {
      for (let s = 1; s <= 3; s++) {
        const b = bn['finger' + f + '-' + s + '.R'] || bn['finger' + f + '-' + s + 'R']
        if (b) b.rotateX(-0.85)
      }
    }
    R('spine01', 0, 1, 0, -10)
    R('head', 0, 1, 0, 8)
    R('spine01', 1, 0, 0, 3)
    return true
  }
  if (anim === 'kneel') {
    // 单膝跪地：右膝着地（右大腿向后沉、右小腿后折），左大腿前抬成直角，左手搭左膝、右手抱拳
    if (rootB) rootB.position.y -= 0.50
    R('upperleg01R', 1, 0, 0, 18)
    R('lowerleg01R', 1, 0, 0, 108)
    R('upperleg01L', 1, 0, 0, -86)
    R('lowerleg01L', 1, 0, 0, 88)
    aimNaturalArm(rig, 'L', null, [0.14, -0.78, 0.42], [0.0, -0.36, 0.92], [-0.08, -0.3, 0.94], 25, 0.2)
    aimNaturalArm(rig, 'R', null, [-0.26, -0.72, 0.46], [0.58, 0.26, 0.76], [0.78, 0.32, 0.54], -22, 0.85)
    curlHumanFingersNatural(rig.byName, 0.45, true)
    R('spine01', 1, 0, 0, 14)
    R('head', 1, 0, 0, 16)
    return true
  }
  if (anim === 'crouch') {
    // 半蹲马步蓄势：双膝外展下沉，双拳收于腰间两侧，随呼吸沉胯
    const b = isStatic ? 0 : wave * 0.018
    if (rootB) { rootB.position.y -= (0.34 + b); rootB.position.z -= 0.04 }
    R('upperleg01L', 1, 0, 0, -66); R('upperleg01R', 1, 0, 0, -66)
    R('upperleg01L', 0, 0, 1, 14); R('upperleg01R', 0, 0, 1, -14)
    R('lowerleg01L', 1, 0, 0, 84); R('lowerleg01R', 1, 0, 0, 84)
    aimNaturalArm(rig, 'L', null, [0.34, -0.85, 0.12], [0.05, -0.18, 0.98], [-0.15, 0.1, 0.98], 55, 0.92)
    aimNaturalArm(rig, 'R', null, [-0.34, -0.85, 0.12], [-0.05, -0.18, 0.98], [0.15, 0.1, 0.98], -55, 0.92)
    curlHumanFingersNatural(rig.byName, 0.92, true)
    R('spine01', 1, 0, 0, 16)
    R('head', 1, 0, 0, -10)
    return true
  }
  if (anim === 'throw') {
    // 投掷甩臂：右臂从后上方大幅甩向前下方，重心随之前压，循环完整投掷动作
    const ph = (tt * 0.95) % 1 // 0~1 周期
    const k = ph < 0.38 ? ph / 0.38 : (ph < 0.58 ? 1 : Math.max(0, 1 - (ph - 0.58) / 0.42))
    // k=0 手臂后摆蓄力，k=1 手臂前甩掷出
    const uR = lerp3([-0.45, 0.68, -0.68], [-0.12, -0.25, 1.0], k)
    const lR = lerp3([-0.2, 0.95, -0.25], [-0.04, -0.2, 1.0], k)
    const hR = lerp3([0, 0.9, -0.3], [0, -0.25, 1], k)
    aimNaturalArm(rig, 'R', null, uR, lR, hR, lerp3(-40, 40, [k])[0] || 10, 0.82)
    aimNaturalArm(rig, 'L', null, [0.35, -0.55, 0.55], [0.05, -0.05, 0.95], [0, -0.1, 1], 18, 0.35)
    curlHumanFingersNatural(rig.byName, 0.72, true)
    R('spine01', 0, 1, 0, -24 + k * 48)
    R('spine01', 1, 0, 0, -6 + k * 22)
    R('upperleg01L', 1, 0, 0, -28 * k); R('lowerleg01L', 1, 0, 0, 24 * k)
    R('upperleg01R', 1, 0, 0, 20 * k)
    return true
  }
  if (anim === 'slash') {
    // 挥臂劈砍：右臂由头顶后上方斜劈至前下方，左臂向后展开平衡，脚步弓步跟进
    const ph = (tt * 1.05) % 1
    const k = ph < 0.45 ? ph / 0.45 : (ph < 0.62 ? 1 : 1 - (ph - 0.62) / 0.38)
    const bz = (a, c, b, u) => [0, 1, 2].map(j => (1 - u) * (1 - u) * a[j] + 2 * (1 - u) * u * c[j] + u * u * b[j])
    const uR = bz([-0.38, 0.72, -0.45], [-0.45, 0.62, 0.95], [-0.24, -0.62, 0.75], k)
    const lR = bz([-0.1, 0.96, -0.25], [-0.14, 0.86, 0.55], [-0.08, -0.55, 0.83], k)
    const hR = bz([-0.05, 0.98, -0.3], [-0.1, 0.88, 0.6], [0, -0.55, 0.85], k)
    aimNaturalArm(rig, 'R', null, uR, lR, hR, lerp3(-20, 30, [k])[0], 0.92)
    aimNaturalArm(rig, 'L', null, lerp3([0.45, -0.5, 0.45], [0.72, 0.2, -0.62], k), lerp3([0.35, -0.3, 0.88], [0.65, 0.25, -0.72], k), [0.3, 0.3, -0.8], 25, 0.5)
    curlHumanFingersNatural(rig.byName, 0.88, true)
    R('spine01', 0, 1, 0, -20 + k * 42)
    R('spine01', 1, 0, 0, -8 + k * 28)
    R('upperleg01L', 1, 0, 0, -46 * k); R('lowerleg01L', 1, 0, 0, 36 * k)
    R('upperleg01R', 1, 0, 0, 24 * k); R('lowerleg01R', 1, 0, 0, 20 * k)
    if (rootB) rootB.position.y -= 0.06 + k * 0.08
    return true
  }
  if (anim === 'parry') {
    // 交叉格挡：双臂在头顶前上方交叉成 X 型硬抗，膝盖微屈，身体略后倾
    const shiver = isStatic ? 0 : Math.sin(tt * 22) * 0.012
    aimNaturalArm(rig, 'L', null, [0.25, -0.12 + shiver, 0.95], [-0.52, 0.82 + shiver, 0.28], [-0.8, 0.45, 0.2], 40, 0.9)
    aimNaturalArm(rig, 'R', null, [-0.25, -0.12 - shiver, 0.95], [0.52, 0.82 - shiver, 0.28], [0.8, 0.45, 0.2], -40, 0.9)
    curlHumanFingersNatural(rig.byName, 0.9, true)
    R('spine01', 1, 0, 0, -7)
    R('upperleg01L', 1, 0, 0, -24); R('lowerleg01L', 1, 0, 0, 28)
    R('upperleg01R', 1, 0, 0, -18); R('lowerleg01R', 1, 0, 0, 24)
    if (rootB) rootB.position.y -= 0.06
    R('head', 1, 0, 0, -12)
    return true
  }
  if (anim === 'dodge') {
    // 侧身闪避：身体向右后方急闪（局部 -X 为右），重心右移，双臂曲起护在胸前
    const sway = isStatic ? 0 : Math.sin(tt * 3.5) * 0.05
    aimNaturalArm(rig, 'L', null, [0.35, -0.72, 0.45], [-0.42, 0.15, 0.9], [-0.65, 0.3, 0.7], 35, 0.65)
    aimNaturalArm(rig, 'R', null, [-0.25, -0.8, 0.35], [0.48, 0.22, 0.86], [0.62, 0.35, 0.7], -35, 0.65)
    curlHumanFingersNatural(rig.byName, 0.65, true)
    R('spine01', 0, 0, 1, 20 + sway * 80)
    R('spine02', 0, 0, 1, 14)
    R('upperleg01L', 0, 0, 1, 18); R('lowerleg01L', 1, 0, 0, 30)
    R('upperleg01R', 1, 0, 0, -22); R('lowerleg01R', 1, 0, 0, 26)
    if (rootB) { rootB.position.y -= 0.08; rootB.position.x -= 0.12 }
    R('head', 0, 0, 1, -12)
    return true
  }
  if (anim === 'fall') {
    // 倒地仰卧：在站姿骨骼摆好四肢后，整体旋转 innerRoot 使背部贴地（在末尾执行）
    aimNaturalArm(rig, 'L', null, [0.55, -0.82, 0.05], [0.45, -0.88, 0.1], [0.4, -0.9, 0.1], 15, 0.12)
    aimNaturalArm(rig, 'R', null, [-0.45, -0.86, -0.04], [-0.4, -0.9, 0.06], [-0.35, -0.92, 0.06], -15, 0.12)
    curlHumanFingersNatural(rig.byName, 0.14, true)
    R('upperleg01L', 0, 0, 1, 10); R('upperleg01R', 0, 0, 1, -8)
    R('lowerleg01L', 1, 0, 0, 8); R('lowerleg01R', 1, 0, 0, 5)
    R('head', 0, 1, 0, 14)
    inner.rotation.x = -Math.PI / 2 + 0.04
    inner.position.y = (rig.baseInnerY || 0) + 0.12
    return true
  }

  // ---------------- 静态姿势 ----------------
  if (anim === 'poseStand') {
    aimNaturalArm(rig, 'L', null, [0.11, -1, 0], [0.05, -1, 0.08], [0.02, -1, 0.05], 20, 0)
    aimNaturalArm(rig, 'R', null, [-0.11, -1, 0], [-0.05, -1, 0.08], [-0.02, -1, 0.05], -20, 0)
    curlHumanFingersNatural(rig.byName, 0.05, true)
    R('spine01', 1, 0, 0, -2)
    R('spine02', 1, 0, 0, -2)
    R('head', 1, 0, 0, -3)
    return true
  }
  if (anim === 'poseCross') {
    // 抱臂而立：双臂在胸前交叠，右手搭左上臂，左手托右肘
    aimNaturalArm(rig, 'L', null, [0.30, -0.66, 0.56], [-0.88, 0.14, 0.46], [-0.92, 0.2, 0.3], 66, 0.28)
    aimNaturalArm(rig, 'R', null, [-0.30, -0.64, 0.58], [0.88, 0.22, 0.44], [0.92, 0.28, 0.28], -66, 0.28)
    curlHumanFingersNatural(rig.byName, 0.3, true)
    R('spine01', 1, 0, 0, -1)
    R('head', 0, 1, 0, Math.sin(tt * 0.4) * 3)
    return true
  }
  if (anim === 'poseAkimb') {
    // 单手叉腰：左手扶髋外侧（肘外张），右手自然垂放
    aimNaturalArm(rig, 'L', null, [0.62, -0.78, 0.02], [-0.28, -0.62, -0.2], [-0.65, -0.45, -0.18], 70, 0.78)
    aimNaturalArm(rig, 'R', null, [-0.1, -1, -0.02], [-0.05, -1, 0.08], [-0.02, -1, 0.05], -20, 0)
    curlHumanFingersNatural(rig.byName, 0.06, true)
    R('spine01', 0, 0, 1, 3)
    R('head', 0, 1, 0, -6 + Math.sin(tt * 0.5) * 2)
    return true
  }
  if (anim === 'poseBack') {
    // 负手而立：双手背于身后交叠，胸膛挺直，高手风范
    aimNaturalArm(rig, 'L', null, [0.2, -0.94, -0.24], [-0.48, -0.72, -0.5], [-0.7, -0.55, -0.45], -35, 0.45)
    aimNaturalArm(rig, 'R', null, [-0.2, -0.94, -0.24], [0.48, -0.72, -0.5], [0.7, -0.55, -0.45], 35, 0.45)
    curlHumanFingersNatural(rig.byName, 0.42, true)
    R('spine01', 1, 0, 0, -5)
    R('spine02', 1, 0, 0, -3)
    R('head', 1, 0, 0, 2)
    return true
  }
  if (anim === 'poseChin') {
    // 托腮思考：右手抬起手背托住下巴，左手抱在胸下托住右臂肘部
    aimNaturalArm(rig, 'R', null, [-0.26, -0.52, 0.64], [0.28, 0.94, 0.2], [0.14, 0.98, 0.08], -62, 0.3)
    aimNaturalArm(rig, 'L', null, [0.32, -0.82, 0.32], [-0.68, -0.15, 0.72], [-0.85, -0.05, 0.5], 60, 0.4)
    curlHumanFingersNatural(rig.byName, 0.22, true)
    R('spine01', 1, 0, 0, 5)
    R('head', 1, 0, 0, 12)
    R('head', 0, 1, 0, -6 + Math.sin(tt * 0.6) * 3)
    return true
  }
  if (anim === 'poseBowHi') {
    // 鞠躬致意：上身前屈约 38 度，双臂贴体侧自然下垂（随身体前倾方向跟随）
    aimNaturalArm(rig, 'L', null, [0.08, -0.78, 0.62], [0.04, -0.72, 0.7], [0, -0.72, 0.7], 18, 0.12)
    aimNaturalArm(rig, 'R', null, [-0.08, -0.78, 0.62], [-0.04, -0.72, 0.7], [0, -0.72, 0.7], -18, 0.12)
    curlHumanFingersNatural(rig.byName, 0.1, true)
    R('spine01', 1, 0, 0, 26)
    R('spine02', 1, 0, 0, 16)
    R('head', 1, 0, 0, -8)
    return true
  }
  if (anim === 'poseMedit') {
    // 盘腿打坐：骨盆下沉坐地，双腿外展盘叠，双手掌心向上轻放膝头
    if (rootB) { rootB.position.y -= 0.82; rootB.position.z -= 0.04 }
    R('upperleg01L', 1, 0, 0, -86); R('upperleg01R', 1, 0, 0, -86)
    R('upperleg01L', 0, 0, 1, 52); R('upperleg01R', 0, 0, 1, -52)
    R('lowerleg01L', 1, 0, 0, 108); R('lowerleg01R', 1, 0, 0, 108)
    R('lowerleg01L', 0, 1, 0, 52); R('lowerleg01R', 0, 1, 0, -52)
    aimNaturalArm(rig, 'L', null, [0.28, -0.92, 0.2], [0.36, -0.42, 0.86], [0.45, -0.2, 0.86], 75, 0.12)
    aimNaturalArm(rig, 'R', null, [-0.28, -0.92, 0.2], [-0.36, -0.42, 0.86], [-0.45, -0.2, 0.86], -75, 0.12)
    curlHumanFingersNatural(rig.byName, 0.12, true)
    R('spine01', 1, 0, 0, 3)
    R('head', 1, 0, 0, 4)
    return true
  }
  return false
}
