/* 3D 导演台 · 时间轴关键帧与运镜纯计算模块（零依赖、可单测、随场景 JSON 保存） */

export const D3_MOVE_INFO = {
  push:     { zh: '缓推近', en: 'slow cinematic dolly-in, camera smoothly pushes in toward the subject' },
  pull:     { zh: '缓拉远', en: 'slow dolly-out, camera smoothly pulls back to reveal more of the environment' },
  slideL:   { zh: '左横移', en: 'smooth lateral tracking shot, camera slides steadily toward the left of the frame' },
  slideR:   { zh: '右横移', en: 'smooth lateral tracking shot, camera slides steadily toward the right of the frame' },
  orbitL:   { zh: '左环绕', en: 'slow smooth orbital arc shot, camera circles counterclockwise around the subject' },
  orbitR:   { zh: '右环绕', en: 'slow smooth orbital arc shot, camera circles clockwise around the subject' },
  rise:     { zh: '升镜',   en: 'smooth crane shot rising upward, camera ascends gradually with majestic reveal' },
  drop:     { zh: '降镜',   en: 'smooth crane shot descending, camera lowers down from a higher angle to eye level' },
  follow:   { zh: '跟随',   en: 'continuous stabilized tracking shot following the subject movement closely' },
  handheld: { zh: '手持感', en: 'subtle handheld camera movement with slight organic breathing motion' },
  fixed:    { zh: '固定机位', en: 'static locked-off camera on a tripod, completely stable framing' },
}
export const D3_MOVE_KEYS = ['push', 'pull', 'slideL', 'slideR', 'orbitL', 'orbitR', 'rise', 'drop', 'follow', 'handheld', 'fixed']

export const D3_CHAR_ANIM_MAP = {
  idle:  { zh: '站立', en: 'standing naturally with subtle breathing and weight shift' },
  walk:  { zh: '行走', en: 'walking forward at a steady natural pace' },
  run:   { zh: '奔跑', en: 'running forward dynamically with fast strides' },
  wave:  { zh: '挥手', en: 'waving one hand expressively' },
  arms:  { zh: '举手', en: 'raising both arms up' },
  sit:   { zh: '坐下', en: 'sitting down in a natural seated posture' },
  kick:  { zh: '踢腿', en: 'delivering a powerful martial arts high kick strike' },
  punch: { zh: '出拳', en: 'throwing fast alternating martial arts punches' },
  fly:   { zh: '飞行', en: 'flying and gliding gracefully in mid-air with flowing robes and outstretched limbs' },
  jump:  { zh: '跃起', en: 'leaping up dynamically into mid-air with tucked knees and arms raised' },
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d)

export function d3GetTl(s) {
  const raw = (s && s.timeline) || {}
  const duration = clamp(num(raw.duration, 10), 2, 60)
  const camMoves = (Array.isArray(raw.camMoves) ? raw.camMoves : [])
    .filter(m => m && typeof m === 'object' && num(m.end) > num(m.start))
    .map((m, mi) => ({
      id: String(m.id || ('cm_fix_' + mi)),
      start: Math.max(0, num(m.start)),
      end: Math.min(duration, Math.max(num(m.end), num(m.start) + 0.5)),
      move: D3_MOVE_INFO[m.move] ? m.move : 'push',
      sizeKey: m.sizeKey || 'ms',
      angleKey: m.angleKey || 'quarter',
      subjectId: m.subjectId || '',
      camId: m.camId || '',
    }))
    .sort((a, b) => a.start - b.start)
  const charTracks = {}
  const ct = raw.charTracks || {}
  Object.keys(ct).forEach(oid => {
    if (!Array.isArray(ct[oid])) return
    charTracks[oid] = ct[oid]
      .filter(k => k && typeof k === 'object' && Number.isFinite(Number(k.time)))
      .map((k, ki) => ({
        id: String(k.id || ('kf_fix_' + ki)),
        time: Math.max(0, num(k.time)),
        pos: Array.isArray(k.pos) && k.pos.length >= 3 ? [num(k.pos[0]), num(k.pos[1]), num(k.pos[2])] : [0, 0, 0],
        rotY: num(k.rotY),
        anim: (typeof k.anim === 'string' && k.anim.trim()) ? k.anim.trim() : 'idle',
      }))
      .sort((a, b) => a.time - b.time)
  })
  return { duration, camMoves, charTracks }
}

export function d3LerpAngle(a, b, u) {
  const d = ((Number(b) - Number(a) + 540) % 360) - 180
  return num(a) + d * u
}

/* 计算角色在 t 秒的插值状态。规则：区间 [kf[i].time, kf[i+1].time) 执行 kf[i].anim；
   若区间内位置有明显移动且动作是站立 idle，自动匹配 walk/run 防滑步；位置线性过渡匀速自然，朝向最短弧平滑插值 */
export function d3EvalCharPose(obj, track, t) {
  if (!track || !track.length || !obj) return null
  const kfs = track
  if (t <= kfs[0].time) {
    const k0 = kfs[0]
    return { pos: [num(k0.pos[0]), num(k0.pos[1]), num(k0.pos[2])], rotY: num(k0.rotY), anim: k0.anim || 'idle', animT: 0, segDur: kfs.length > 1 ? Math.max(0.05, kfs[1].time - k0.time) : 2 }
  }
  const last = kfs[kfs.length - 1]
  if (t >= last.time) {
    return { pos: [num(last.pos[0]), num(last.pos[1]), num(last.pos[2])], rotY: num(last.rotY), anim: last.anim || 'idle', animT: Math.max(0, t - last.time), segDur: 0 }
  }
  let i = 0
  for (let n = 0; n < kfs.length - 1; n++) { if (t >= kfs[n].time && t < kfs[n + 1].time) { i = n; break } }
  const a = kfs[i], b = kfs[i + 1]
  const dt = Math.max(0.001, b.time - a.time)
  const u = clamp((t - a.time) / dt, 0, 1)
  const pos = [0, 1, 2].map(k => num(a.pos[k]) + (num(b.pos[k]) - num(a.pos[k])) * u)
  const rotY = d3LerpAngle(a.rotY, b.rotY, u)
  const dist = Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2])
  const speed = dist / dt
  let anim = a.anim || 'idle'
  if (dist > 0.2 && (anim === 'idle' || anim === 'auto')) anim = speed > 2.1 ? 'run' : 'walk'
  if (anim === 'auto') anim = 'idle'
  return { pos, rotY, anim, animT: Math.max(0, t - a.time), segDur: dt }
}

/* 计算 t 秒的运镜相机 pose。computePoseFn 为主组件的 d3ComputeCameraPose；charStates 为 t 时刻插值后的 { [oid]: pose } */
export function d3ComputeMovePose(sc, tl, t, computePoseFn, charStates) {
  const list = (tl && tl.camMoves) || []
  let seg = null
  for (let i = 0; i < list.length; i++) {
    const m = list[i]
    if ((t >= m.start && t < m.end) || (i === list.length - 1 && Math.abs(t - m.end) < 1e-6 && t >= m.start)) { seg = m; break }
  }
  if (!seg) return null
  const cs = charStates || {}
  const effObjs = (sc.objects || []).map(o => cs[o.id] ? { ...o, pos: cs[o.id].pos, rotY: cs[o.id].rotY } : o)
  const scEff = { ...sc, objects: effObjs }
  let base = null
  if (seg.camId) {
    const c = (sc.cameras || []).find(x => x.id === seg.camId)
    if (c) base = { pos: [...c.pos], target: [...(c.target || [0, 1.1, 0])], fov: c.fov || 35 }
  }
  if (!base) base = computePoseFn(scEff, { fov: 35 }, { sizeKey: seg.sizeKey || 'ms', angleKey: seg.angleKey || 'quarter', subjectId: seg.subjectId || '' })
  const pos = [...base.pos], target = [...(base.target || [0, 1.1, 0])]
  const p = clamp((t - seg.start) / Math.max(0.05, seg.end - seg.start), 0, 1)
  const ps = p * p * (3 - 2 * p)
  let dx = pos[0] - target[0], dz = pos[2] - target[2]
  let hd = Math.hypot(dx, dz) || 1
  // 前方向（相机看向 target 的水平方向）
  const fx = -dx / hd, fz = -dz / hd
  // 屏幕右方向 = f × up = (-fz, 0, fx)
  const rx = -fz, rz = fx

  if (seg.move === 'push') {
    const k = 1 - 0.5 * ps
    pos[0] = target[0] + dx * k; pos[2] = target[2] + dz * k
    pos[1] = target[1] + (pos[1] - target[1]) * (1 - 0.18 * ps)
  } else if (seg.move === 'pull') {
    const k = 0.6 + 0.8 * ps
    pos[0] = target[0] + dx * k; pos[2] = target[2] + dz * k
    pos[1] = target[1] + (pos[1] - target[1]) * (1 + 0.2 * ps)
  } else if (seg.move === 'slideL' || seg.move === 'slideR') {
    const off = (ps - 0.5) * 3.4 * (seg.move === 'slideL' ? -1 : 1)
    pos[0] += rx * off; pos[2] += rz * off
    target[0] += rx * off; target[2] += rz * off
  } else if (seg.move === 'orbitL' || seg.move === 'orbitR') {
    const ang = (seg.move === 'orbitL' ? -1 : 1) * 42 * ps * Math.PI / 180
    const ca = Math.cos(ang), sa = Math.sin(ang)
    pos[0] = target[0] + dx * ca - dz * sa
    pos[2] = target[2] + dx * sa + dz * ca
  } else if (seg.move === 'rise') {
    pos[1] += ps * 2.4
    target[1] += ps * 0.9
  } else if (seg.move === 'drop') {
    pos[1] += (1 - ps) * 2.5
  } else if (seg.move === 'follow') {
    const subj = effObjs.find(o => o.id === (seg.subjectId || '')) || effObjs.find(o => o.kind === 'character') || effObjs[0]
    if (subj) {
      const sp = subj.pos || [0, 0, 0]
      const sx = num(sp[0]), sy = num(sp[1]), sz = num(sp[2])
      const oldTx = target[0], oldTz = target[2]
      target[0] = sx; target[2] = sz
      target[1] = sy + 0.85
      pos[0] += (sx - oldTx); pos[2] += (sz - oldTz)
      const ddx = pos[0] - target[0], ddz = pos[2] - target[2]
      const hdNow = Math.hypot(ddx, ddz)
      if (hdNow < 7.4 && hdNow > 0.001) { const kk = 7.4 / hdNow; pos[0] = target[0] + ddx * kk; pos[2] = target[2] + ddz * kk }
      pos[1] = Math.max(pos[1], target[1] + 1.5)
    }
  } else if (seg.move === 'handheld') {
    pos[0] += Math.sin(t * 7.3) * 0.04
    pos[1] += Math.cos(t * 6.1) * 0.035
    target[0] += Math.sin(t * 5.7) * 0.025
  }
  return {
    pos: pos.map(v => +num(v).toFixed(3)),
    target: target.map(v => +num(v).toFixed(3)),
    fov: base.fov || 35,
    moveKey: seg.move,
    moveZh: (D3_MOVE_INFO[seg.move] || {}).zh || seg.move,
    seg,
  }
}

/* 汇总某时间段 [s0, s1] 内各角色的分阶段动作描述（英文给提示词、中文给用户核对） */
export function d3DescribeSegmentActions(sc, tl, s0, s1) {
  const zhLines = [], enParts = []
  const chars = (sc.objects || []).filter(o => o.kind === 'character' || o.kind === 'model').slice(0, 4)
  const evalOne = (o, tt) => d3EvalCharPose(o, (tl.charTracks || {})[o.id], tt) || { pos: o.pos || [0, 0, 0], rotY: o.rotY || 0, anim: o.anim || 'idle' }
  chars.forEach((o, ci) => {
    const track = (tl.charTracks || {})[o.id] || []
    const cuts = [s0]
    track.forEach(k => { if (k.time > s0 + 0.05 && k.time < s1 - 0.05) cuts.push(k.time) })
    cuts.push(s1)
    cuts.sort((a, b) => a - b)
    const pieces = []
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1]
      if (b - a < 0.08) continue
      const st = evalOne(o, (a + b) / 2)
      const stEnd = evalOne(o, b - 0.02)
      const mvDist = Math.hypot(stEnd.pos[0] - st.pos[0], stEnd.pos[2] - st.pos[2])
      pieces.push({ t0: a, t1: b, anim: st.anim, mvDist })
    }
    // 合并连续同动作小段
    const merged = []
    pieces.forEach(pc => {
      const lastM = merged[merged.length - 1]
      if (lastM && lastM.anim === pc.anim && (pc.anim !== 'fly') && (lastM.t1 - lastM.t0 < 4.5)) { lastM.t1 = pc.t1; lastM.mvDist += pc.mvDist }
      else merged.push({ ...pc })
    })
    if (!track.length && merged.length) {
      // 没有关键帧：若静态 anim 非 idle 也可在整段描述一次（放在整体层即可，避免重复啰嗦）
    }
    if (track.length && merged.length) {
      const nameZh = o.name || ('角色' + (ci + 1))
      const subDescsZh = [], subDescsEn = []
      merged.slice(0, 5).forEach(m => {
        const info = D3_CHAR_ANIM_MAP[m.anim] || D3_CHAR_ANIM_MAP.idle
        const moveNote = (m.mvDist > 0.25 && m.anim !== 'walk' && m.anim !== 'run') ? (m.anim === 'fly' ? '御空飞行移动' : '边移动边做动作') : ''
        subDescsZh.push(`${m.t0.toFixed(1)}~${m.t1.toFixed(1)}秒${moveNote}${info.zh}`)
        subDescsEn.push(`${m.t0.toFixed(1)}s to ${m.t1.toFixed(1)}s: character ${ci + 1} ${info.en}`)
      })
      zhLines.push(`${nameZh}：${subDescsZh.join('；')}`)
      enParts.push(subDescsEn.join('; '))
    }
  })
  return { zhLines, enText: enParts.join('; ') }
}
