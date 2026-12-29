// 浏览器端即时试听合成器：点击乐器/和弦/音符零延迟发声
let _ctx = null
export function audioCtx() {
  if (typeof window === 'undefined') return null
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  if (!_ctx) _ctx = new AC()
  if (_ctx.state === 'suspended') { try { _ctx.resume() } catch (e) {} }
  return _ctx
}

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12)

export function noteNameToMidi(name) {
  const map = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 }
  const s = String(name || 'C')
  const pc = map[s.slice(0, 2)] !== undefined ? map[s.slice(0, 2)] : (map[s.slice(0, 1)] ?? 0)
  const base = s.slice(0, 2) in map || (s.length > 1 && (s[1] === '#' || s[1] === 'b')) ? 2 : 1
  const oct = parseInt(s.slice(base) || '4', 10)
  return (oct + 1) * 12 + pc
}

export function chordMidis(sym) {
  const s = String(sym || 'Am')
  const rootStr = s.length >= 2 && (s[1] === '#' || s[1] === 'b') ? s.slice(0, 2) : s.slice(0, 1)
  const rest = s.slice(rootStr.length).split('/')[0]
  const root = noteNameToMidi(rootStr + '3')
  let iv = [0, 3, 7]
  if (rest === '' || rest === 'maj') iv = [0, 4, 7]
  else if (rest === '7') iv = [0, 4, 7, 10]
  else if (rest === 'maj7') iv = [0, 4, 7, 11]
  else if (rest === 'm7') iv = [0, 3, 7, 10]
  else if (rest === 'sus4') iv = [0, 5, 7]
  else if (rest === 'sus2') iv = [0, 2, 7]
  else if (rest === 'add9') iv = [0, 2, 4, 7]
  else if (rest === 'dim') iv = [0, 3, 6]
  return iv.map(x => root + x)
}

export function playTone(midi, dur = 0.6, inst = 'piano', vol = 0.18, whenOffset = 0) {
  const ctx = audioCtx()
  if (!ctx) return
  const now = ctx.currentTime + Math.max(0, whenOffset)
  const osc = ctx.createOscillator()
  const osc2 = ctx.createOscillator()
  const g = ctx.createGain()
  const f = mtof(midi)

  let type1 = 'triangle', type2 = 'sine', a = 0.008, d = dur * 0.85
  if (inst === 'guitar' || inst === 'guzheng') { type1 = 'triangle'; a = 0.003; d = dur * 0.7 }
  else if (inst === 'strings' || inst === 'pad') { type1 = 'sawtooth'; type2 = 'triangle'; a = 0.16; d = dur }
  else if (inst === 'lead') { type1 = 'sawtooth'; a = 0.01 }
  else if (inst === 'flute') { type1 = 'sine'; type2 = 'sine'; a = 0.06 }
  else if (inst === 'bass') { type1 = 'sawtooth'; type2 = 'sine'; a = 0.01; d = dur * 0.8 }

  osc.type = type1; osc.frequency.setValueAtTime(f, now)
  osc2.type = type2; osc2.frequency.setValueAtTime(f * (inst === 'strings' || inst === 'pad' ? 1.003 : 2), now)
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(inst === 'strings' || inst === 'lead' || inst === 'bass' ? 1800 : 3800, now)

  g.gain.setValueAtTime(0.0001, now)
  g.gain.linearRampToValueAtTime(vol, now + a)
  g.gain.exponentialRampToValueAtTime(0.0008, now + Math.max(a + 0.03, d))
  osc.connect(filter); osc2.connect(filter); filter.connect(g); g.connect(ctx.destination)
  osc.start(now); osc2.start(now)
  osc.stop(now + dur + 0.05); osc2.stop(now + dur + 0.05)
}

export function previewInstrument(inst) {
  const root = 60
  const seq = [0, 4, 7, 12, 7, 4, 0]
  seq.forEach((off, i) => playTone(root + off, 0.38, inst, 0.16, i * 0.11))
}

export function previewChord(sym) {
  chordMidis(sym).forEach(m => playTone(m, 1.3, 'piano', 0.12, 0.02))
}

let _activeTimers = []
export function stopPreviewTimers() {
  _activeTimers.forEach(t => clearTimeout(t))
  _activeTimers = []
}

export function previewNotesSequence(notes, bpm = 100, inst = 'piano', onEnd) {
  stopPreviewTimers()
  if (!notes || !notes.length) return
  const stepSec = 60 / bpm / 2
  const maxEnd = Math.max(...notes.map(n => n.step + n.dur)) * stepSec
  notes.forEach(n => {
    const t = setTimeout(() => playTone(n.midi, Math.max(0.12, n.dur * stepSec * 0.92), inst, 0.17 * (n.vel || 0.85)), Math.max(0, n.step * stepSec * 1000))
    _activeTimers.push(t)
  })
  if (onEnd) {
    const endT = setTimeout(() => { onEnd() }, (maxEnd + 0.25) * 1000)
    _activeTimers.push(endT)
  }
}
