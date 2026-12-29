import React, { useRef } from 'react'
import useWorkflows from '../hooks/useWorkflows.js'
import WorkflowListPanel from '../components/WorkflowListPanel.jsx'
import WorkflowRunPanel from '../components/WorkflowRunPanel.jsx'

export default function Workflows({ pid, ensureProject, now, query }) {
  const wf = useWorkflows({ pid, ensureProject, now, query })
  const rootRef = useRef(null)
  const total = (wf.list || []).length
  const ready = (wf.list || []).filter(w => w.runnable).length

  const focusLeft = () => {
    const el = rootRef.current && rootRef.current.querySelector('.wf-search')
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus() }
  }
  const focusPrompt = () => {
    const el = rootRef.current && rootRef.current.querySelector('.wf-run-panel textarea')
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus() }
  }
  const focusRun = () => {
    const panel = rootRef.current && rootRef.current.querySelector('.wf-run-panel')
    if (panel) {
      const btn = panel.querySelector('button.primary, .wfr-run, .btn.primary')
      if (btn) btn.scrollIntoView({ block: 'center', behavior: 'smooth' })
      else panel.scrollTo({ top: panel.scrollHeight, behavior: 'smooth' })
    }
  }

  return (
    <div className="ogp-page wfpro-page" ref={rootRef}>
      <section className="ogp-hero wfpro-hero">
        <div className="ogp-hero-left">
          <div className="ogp-eyebrow">🧬 COMFYUI WORKFLOW HUB · 本机影视工作流中枢</div>
          <h1 className="ogp-title-lg">工作流库</h1>
          <p className="ogp-sub">精选影视图像、视频、音频工作流即点即用，自动检测节点与模型依赖，参数按工作流适配。</p>
          <div className="ogp-pills">
            <span className="ogp-pill">图像生成 / 精修 / 放大</span>
            <span className="ogp-pill">视频多模式生成</span>
            <span className="ogp-pill">配乐与音效</span>
            <span className="ogp-pill">本机 ComfyUI 直跑</span>
          </div>
        </div>
        <div className="ogp-hero-right">
          <div className="ogp-stat-group">
            <div className="ogp-stat"><b>{total}</b><span>工作流总数</span></div>
            <div className="ogp-stat ok"><b>{ready}</b><span>可直接运行</span></div>
          </div>
          <button type="button" className={'ogp-ready-btn' + (wf.onlyReady ? ' on' : '')} onClick={() => wf.setOnlyReady(!wf.onlyReady)}>
            {wf.onlyReady ? '✓ 只看可运行（已开）' : '筛选仅看可运行'}
          </button>
        </div>
      </section>

      <div className="ogp-flowbar">
        <button type="button" className="ogp-flow-item" onClick={focusLeft}><i>1</i><span>左侧挑选工作流</span><em>按图片 / 视频 / 音频分类</em></button>
        <span className="ogp-flow-sep">→</span>
        <button type="button" className="ogp-flow-item" onClick={focusPrompt}><i>2</i><span>填提示词 · 传参考图</span><em>参数按所选工作流显示</em></button>
        <span className="ogp-flow-sep">→</span>
        <button type="button" className="ogp-flow-item" onClick={focusRun}><i>3</i><span>一键运行与下载</span><em>结果自动保存到项目素材</em></button>
      </div>

      <div className="wfpro-body">
        <div className="wfpro-left">
          <WorkflowListPanel {...wf} />
        </div>
        <div className="wfpro-right">
          <WorkflowRunPanel {...wf} />
        </div>
      </div>
    </div>
  )
}
