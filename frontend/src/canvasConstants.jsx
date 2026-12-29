import React from 'react'

export const FEATURES = [
  { ic: 'split', t: '自由画布 × 分镜时间线', s: '项目层级节点画布与卡片式分镜时间线一键切换，分镜修改与项目分镜台实时互通。', tag: '双视图', where: '画布顶栏「自由画布 / 分镜时间线」' },
  { ic: 'nodes', t: '节点连线工作流', s: '文本设定、角色参考与画面节点自由连线，写作模型自动读取上游素材生成提示词。', tag: '连线编排', where: '节点边缘端口拖拽至目标节点' },
  { ic: 'cube', t: '角色三视图与主体库', s: '基于单张立绘一键生成三视图设定，自动连线归档，支持导入主体与一致性引用。', tag: '主体一致', where: '图片节点悬浮栏「◎ 三视图」' },
  { ic: 'camera', t: 'Cinema Kit 镜头美学', s: '精细调节相机机型、镜头焦段、光圈参数，搭配专业胶片配色与视觉风格预设。', tag: '电影质感', where: '图片节点悬浮栏「🎥 Cinema」' },
  { ic: 'panorama', t: '全景扩图与超清处理', s: '21:9 超宽全景扩展、按画幅向外扩图补全，4x UltraSharp 超清放大与 BiRefNet 抠图。', tag: '图像精修', where: '图片节点悬浮工具栏（全景/扩图/超清/抠图）' },
  { ic: 'mask', t: '蒙版改图与并排对比', s: '画笔蒙版圈选局部区域精准重绘，多方案同屏并排对比审片，保留最佳镜头。', tag: '精准可控', where: '节点右键菜单「局部重绘 / 并排对比」' },
  { ic: 'film', t: '视频首尾帧重拍', s: '自动拆解现有视频的首尾帧继续生成下一段视频，让长镜头与武打动作自然延续。', tag: '镜头延续', where: '视频节点悬浮栏「⟳ 重拍」' },
  { ic: 'history', t: '版本快照与画布资产', s: '随时保存与恢复历史版本快照，支持网格视图、资产管理、JSON 导入导出与画布分享。', tag: '安全可溯', where: '画布标题菜单 / 顶栏「资产管理」' },
]

export const SKILLS = [
  ['一键生成分镜', '/一键生成分镜 '],
  ['AI 剧本对话', '/AI 剧本对话 '],
  ['分镜批量出图', '/分镜批量出图 '],
  ['视频生成', '/视频生成 '],
]

export const STARTERS = [
  { k: '素材', t: '从素材开始', s: '上传本地素材，开启创作', ic: '▧', g: 'linear-gradient(135deg,#38bdf8,#6366f1)' },
  { k: '模板', t: '从模板开始', s: '挑选现成工作流，自由编辑', ic: '▤', g: 'linear-gradient(135deg,#22c55e,#0ea5e9)' },
  { k: '角色', t: '从角色开始', s: '设计角色形象，展开创作', ic: '◎', g: 'linear-gradient(135deg,#f59e0b,#ec4899)' },
  { k: '灵感', t: '从灵感开始', s: '和 AI 聊聊，找点创作灵感', ic: '✦', g: 'linear-gradient(135deg,#818cf8,#a855f7)' },
]
export const TOOLS = [
  { k: 'text', ic: 'T', label: '文本' },
  { k: 'image', ic: '▧', label: '图片' },
  { k: 'video', ic: '▶', label: '视频' },
  { k: 'audio', ic: '♪', label: '音频' },
  { k: 'timeline', ic: '▦', label: '时间线' },
  { k: 'subject', ic: '◎', label: '主体' },
  { k: '3d', ic: '◈', label: '3D' },
  { k: 'inspire', ic: '✦', label: '更多' },
]
export const CTX_NODES = [
  { k: 'text', ic: 'T', label: '文本' },
  { k: 'image', ic: '▧', label: '图片' },
  { k: 'video', ic: '▶', label: '视频' },
  { k: 'audio', ic: '♪', label: '音频' },
  { k: 'subject', ic: '◎', label: '主体' },
]
export const OUTPAINT_ASPECTS = ['16:9', '21:9', '3:2', '4:3', '1:1', '9:16', '3:4', '2:3']
export const SEC_TOOLS = [
  { k: 'template', ic: '▤', label: '工作流模板' },
  { k: 'assets', ic: '▦', label: '资产库' },
  { k: 'upload', ic: '⇪', label: '上传' },
]

export const Arrow = () => (
  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19V5" /><path d="M5.5 11.5 12 5l6.5 6.5" />
  </svg>
)

export const compress = (file) => new Promise((resolve) => {
  const fr = new FileReader()
  fr.onload = () => {
    const img = new Image()
    img.onload = () => {
      const max = 1280
      let w = img.width, h = img.height
      if (Math.max(w, h) > max) { const k = max / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k) }
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h
      cv.getContext('2d').drawImage(img, 0, 0, w, h)
      resolve(cv.toDataURL('image/jpeg', 0.9))
    }
    img.src = fr.result
  }
  fr.readAsDataURL(file)
})
