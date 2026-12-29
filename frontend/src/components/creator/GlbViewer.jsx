import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

// 专业交互式 GLB 预览器：PBR 环境反射、轨道控制、自动旋转、网格、线框、灯光预设、重置视角与 PNG 截图导出
export default function GlbViewer({ url, onDownloadModel }) {
  const mountRef = useRef(null)
  const stateRef = useRef(null)
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState(0)
  const [err, setErr] = useState('')
  const [autoRotate, setAutoRotate] = useState(true)
  const [showGrid, setShowGrid] = useState(true)
  const [wireframe, setWireframe] = useState(false)
  const [envMode, setEnvMode] = useState('studio')

  useEffect(() => {
    const host = mountRef.current
    if (!host) return undefined
    setLoading(true); setErr(''); setProgress(5)

    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false })
    } catch (e) {
      setErr('当前浏览器未开启 WebGL，无法渲染 3D 预览，可直接下载 GLB 模型到本地查看')
      setLoading(false)
      return undefined
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    host.innerHTML = ''
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#151a2b')

    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 500)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.autoRotate = true
    controls.autoRotateSpeed = 1.4

    // PBR 环境反射（程序化室内环境，无需外部 HDR 文件）
    const pmrem = new THREE.PMREMGenerator(renderer)
    const roomEnv = new RoomEnvironment()
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture
    scene.environment = envTex

    const hemi = new THREE.HemisphereLight(0xffffff, 0x4a537a, 1.2)
    scene.add(hemi)
    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(4, 8, 5)
    scene.add(key)
    const fill = new THREE.DirectionalLight(0x9bb4ff, 1.0)
    fill.position.set(-5, 3, -4)
    scene.add(fill)

    const grid = new THREE.GridHelper(10, 20, 0x56628c, 0x2d3550)
    grid.material.transparent = true
    grid.material.opacity = 0.45
    scene.add(grid)

    let modelRoot = null
    let disposed = false
    let raf = 0
    const defaultCamPos = new THREE.Vector3(2.6, 1.7, 3.4)
    const defaultTarget = new THREE.Vector3(0, 0.8, 0)

    const resize = () => {
      if (disposed || !host) return
      const w = host.clientWidth || 600
      const h = host.clientHeight || 420
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(host)

    // 带鉴权拉取 GLB 二进制后用 loader.parse 解析，兼容 strict 会话
    const token = (() => { try { return localStorage.getItem('miseva_auth_token') } catch (e) { return null } })()
    const headers = token ? { Authorization: 'Bearer ' + token } : {}
    let xhrAborted = false
    const loadModel = async () => {
      try {
        const r = await fetch(url, { headers, credentials: 'same-origin' })
        if (!r.ok) throw new Error('模型文件加载失败 (HTTP ' + r.status + ')')
        const buf = await r.arrayBuffer()
        if (disposed || xhrAborted) return
        const loader = new GLTFLoader()
        loader.parse(buf, '', (gltf) => {
          if (disposed) return
          modelRoot = gltf.scene
          scene.add(modelRoot)
          const box = new THREE.Box3().setFromObject(modelRoot)
          const size = box.getSize(new THREE.Vector3())
          const center = box.getCenter(new THREE.Vector3())
          const maxDim = Math.max(size.x, size.y, size.z) || 1
          // 模型居中落地
          modelRoot.position.x -= center.x
          modelRoot.position.y -= box.min.y
          modelRoot.position.z -= center.z
          modelRoot.updateMatrixWorld(true)

          const scaleDist = maxDim * 1.75
          defaultTarget.set(0, size.y * 0.48, 0)
          defaultCamPos.set(scaleDist * 0.85, size.y * 0.85 + maxDim * 0.25, scaleDist * 1.05)
          camera.position.copy(defaultCamPos)
          controls.target.copy(defaultTarget)
          controls.minDistance = maxDim * 0.2
          controls.maxDistance = maxDim * 12
          controls.update()

          grid.scale.setScalar(Math.max(1, maxDim / 3))
          grid.position.y = 0
          scene.fog = null
          setProgress(100)
          setLoading(false)
        }, (parseErr) => {
          if (!disposed) { setErr('3D 模型解析失败：' + (parseErr?.message || parseErr)); setLoading(false) }
        })
      } catch (e) {
        if (!disposed) { setErr(e.message || '模型加载失败'); setLoading(false) }
      }
    }
    loadModel()

    const animate = () => {
      if (disposed) return
      raf = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    stateRef.current = {
      controls, grid, scene, renderer, camera, defaultCamPos, defaultTarget,
      applyMode: (m) => {
        if (m === 'dark') { scene.background = new THREE.Color('#151a2b'); renderer.toneMappingExposure = 1.05 }
        else if (m === 'light') { scene.background = new THREE.Color('#eef2fb'); renderer.toneMappingExposure = 1.0 }
        else if (m === 'night') { scene.background = new THREE.Color('#070b18'); renderer.toneMappingExposure = 0.75 }
      },
      resetView: () => {
        camera.position.copy(defaultCamPos)
        controls.target.copy(defaultTarget)
        controls.update()
      },
      setWire: (on) => {
        if (!modelRoot) return
        modelRoot.traverse((o) => {
          if (o.isMesh && o.material) {
            const mats = Array.isArray(o.material) ? o.material : [o.material]
            mats.forEach(mm => { mm.wireframe = !!on })
          }
        })
      },
      screenshot: (cb) => {
        renderer.render(scene, camera)
        const data = renderer.domElement.toDataURL('image/png')
        cb(data)
      },
    }

    return () => {
      disposed = true
      xhrAborted = true
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      envTex.dispose()
      pmrem.dispose()
      roomEnv.dispose()
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose()
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material]
          ms.forEach(m => m.dispose())
        }
      })
      renderer.dispose()
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement)
      stateRef.current = null
    }
  }, [url])

  useEffect(() => { if (stateRef.current) stateRef.current.controls.autoRotate = autoRotate }, [autoRotate])
  useEffect(() => { if (stateRef.current) stateRef.current.grid.visible = showGrid }, [showGrid])
  useEffect(() => { if (stateRef.current) stateRef.current.setWire(wireframe) }, [wireframe])
  useEffect(() => { if (stateRef.current) stateRef.current.applyMode(envMode) }, [envMode])

  const snap = () => {
    const st = stateRef.current
    if (!st) return
    st.screenshot((data) => {
      const a = document.createElement('a')
      a.href = data
      a.download = 'model3d_view_' + Date.now() + '.png'
      a.click()
    })
  }

  return (
    <div className="xst-glb-wrap">
      <div className="xst-glb-canvas" ref={mountRef} />
      {loading && (
        <div className="xst-glb-overlay">
          <div className="xst-spinner" />
          <div className="xst-glb-loadtxt">正在加载 GLB 模型与 PBR 材质…</div>
        </div>
      )}
      {err && (
        <div className="xst-glb-overlay err">
          <div style={{ fontSize: 30, marginBottom: 8 }}>⚠️</div>
          <div style={{ maxWidth: 380, textAlign: 'center', lineHeight: 1.6 }}>{err}</div>
        </div>
      )}
      {!loading && !err && (
        <div className="xst-glb-toolbar">
          <button type="button" className={'xst-chip-btn' + (autoRotate ? ' on' : '')} onClick={() => setAutoRotate(v => !v)}>⟳ 自动旋转</button>
          <button type="button" className={'xst-chip-btn' + (showGrid ? ' on' : '')} onClick={() => setShowGrid(v => !v)}>⊞ 参考网格</button>
          <button type="button" className={'xst-chip-btn' + (wireframe ? ' on' : '')} onClick={() => setWireframe(v => !v)}>△ 线框拓扑</button>
          <button type="button" className="xst-chip-btn" onClick={() => stateRef.current && stateRef.current.resetView()}>⌖ 重置视角</button>
          <select className="xst-chip-select" value={envMode} onChange={e => setEnvMode(e.target.value)} title="预览背景灯光环境">
            <option value="studio">影棚深空</option>
            <option value="light">明亮白底</option>
            <option value="night">暗调轮廓光</option>
          </select>
          <button type="button" className="xst-chip-btn" onClick={snap} title="导出当前视角高清渲染图">📷 截图</button>
        </div>
      )}
      {!loading && !err && (
        <div className="xst-glb-hint">左键拖拽旋转 · 滚轮缩放 · 右键平移 · 模型已保存在本机，云端过期不影响使用</div>
      )}
    </div>
  )
}
