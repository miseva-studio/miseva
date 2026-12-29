import React from 'react'
import useTasks from '../hooks/useTasks.js'
import TasksRunCard from '../components/TasksRunCard.jsx'
import TaskGroups from '../components/TaskGroups.jsx'
import TasksEngineDetail from '../components/TasksEngineDetail.jsx'

export default function Tasks({ sys, reloadTasks }) {
  const tm = useTasks({ sys, reloadTasks })
  const gpu = sys?.gpu
  return (
    <div className="page tc-page usp-tc-page">
      <section className="ogp-hero usp-hero tcpro-hero">
        <div className="ogp-hero-left">
          <div className="ogp-eyebrow">☰ TASK QUEUE · 实时生成任务与队列监控</div>
          <h1 className="ogp-title-lg">任务中心</h1>
          <p className="ogp-sub">集中查看本机 ComfyUI 与应用服务的进行中、排队与历史任务，实时掌握显存与引擎状态。</p>
          <div className="ogp-pills">
            <span className="ogp-pill">实时队列追踪</span>
            <span className="ogp-pill">按项目 / 类型筛选</span>
            <span className="ogp-pill">失败详情一键查看</span>
          </div>
        </div>
        <div className="ogp-hero-right">
          <div className="ogp-stat-group">
            <div className="ogp-stat"><b>{(tm.counts?.running ?? 0) + (tm.counts?.pending ?? 0)}</b><span>进行 + 排队</span></div>
            <div className="ogp-stat ok"><b>{gpu ? gpu.total_gb + 'G' : '—'}</b><span>本机显存</span></div>
          </div>
          <button type="button" className="ogp-ready-btn" onClick={() => tm.load && tm.load()}>↻ 刷新任务列表</button>
        </div>
      </section>
      <TasksRunCard {...{ counts: tm.counts, load: tm.load, openComfy: tm.openComfy, restart: tm.restart, restarting: tm.restarting, sys }} />
      <TaskGroups {...tm} sys={sys} />
      <TasksEngineDetail {...{ engineRef: tm.engineRef, setShowEngine: tm.setShowEngine, showEngine: tm.showEngine, sys }} />
    </div>
  )
}
