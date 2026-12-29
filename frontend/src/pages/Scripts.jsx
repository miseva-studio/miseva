import React, { useEffect, useState } from 'react'
import ScriptDoctor from '../components/ScriptDoctor.jsx'
import ScriptsTabContent from '../components/ScriptsTabContent.jsx'
import ScriptsHeader from '../components/ScriptsHeader.jsx'
import ScriptsModals from '../components/ScriptsModals.jsx'
import useScriptsStudio, { SCRIPTS_TABS, SCRIPTS_TAB_DEFAULT } from '../hooks/useScriptsStudio.js'
import '../scriptsStudioPro.css'

const pad2 = (n) => String(n).padStart(2, '0')

/* 仅做外层视觉与步骤归类：10 个原生 tab key 原封不动，切换仍走原生的 setTab */
const STAGE_GROUPS = [
  { title: '立项与剧本', sub: '项目概览 · 剧本编辑 · 创作方案', icon: '📝', tabs: ['overview', 'script', 'plan'], tip: '在「剧本」页新建或上传剧本后，可直接点「AI 分集/分析」生成创作方案，右侧剧本医生随时帮你打磨剧情钩子。' },
  { title: '设定与衔接', sub: '故事圣经档案 · 镜头衔接逻辑', icon: '🧭', tabs: ['bible', 'links'], tip: '先补全「故事档案」里的世界观、人物设定与场景锚点，再检查「镜头衔接」的前后因果与画面连贯性。' },
  { title: '素材库', sub: '角色 · 场景 · 道具设定卡与参考图', icon: '🖼️', tabs: ['assets'], tip: '在这里集中准备主角定妆图、场景空镜与道具参考图，补齐素材后再进导演台逐镜出图更稳。' },
  { title: '导演台', sub: '分镜排镜 · 机位构图 · 画面生成', icon: '🎬', tabs: ['director'], tip: '逐镜确认景别、机位、运镜与提示词，一键生成分镜画面并衔接画布精修。' },
  { title: '分工与后期', sub: '团队协作分工 · 后期剪辑精修', icon: '🎞️', tabs: ['team', 'post'], tip: '单人也可用「后期工作台」做配音、字幕与成片剪辑；多人协作时在「项目分工」派任务追进度。' },
  { title: '审片与交付', sub: '成片审片质检 · 多格式交付导出', icon: '🚀', tabs: ['deliver'], tip: '交付前建议先审片检查一遍成片质量，确认无误后导出发布包。' },
]

export default function Scripts({ pid, now, query, projects, project, setProject, newProject, openWizard, settings }) {
  const studio = useScriptsStudio({ pid, now, query, settings })
  const [fs, setFs] = useState(false)
  const [docPop, setDocPop] = useState(false)
  const [heroOpen, setHeroOpen] = useState(false)
  const [docOff, setDocOff] = useState(() => { try { return localStorage.getItem('ssp_doc_off') === '1' } catch (e) { return false } })
  useEffect(() => { try { localStorage.setItem('ssp_doc_off', docOff ? '1' : '0') } catch (e) {} }, [docOff])
  const tabLabel = Object.fromEntries(SCRIPTS_TABS.map(([k, lb]) => [k, lb]))
  const orderKeys = SCRIPTS_TAB_DEFAULT

  useEffect(() => {
    document.body.classList.toggle('scr-fs-lock', fs)
    return () => { document.body.classList.remove('scr-fs-lock') }
  }, [fs])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (docPop) setDocPop(false)
      else if (fs) setFs(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fs, docPop])

  const { setTab, tab } = studio
  const activeStage = Math.max(0, STAGE_GROUPS.findIndex(g => g.tabs.includes(tab)))
  const curStage = STAGE_GROUPS[activeStage]
  const goStage = (idx) => {
    const clamped = Math.max(0, Math.min(STAGE_GROUPS.length - 1, idx))
    const target = STAGE_GROUPS[clamped].tabs[0]
    if (target) setTab(target)
  }

  const toggleFs = () => {
    setFs(v => {
      const next = !v
      if (next) setDocPop(false)
      return next
    })
  }

  if (!pid) {
    const handleNewProj = async () => {
      if (openWizard) { openWizard(); return }
      if (newProject) { const p = await newProject('新项目'); if (p && setProject) setProject(p.id) }
    }
    return (
      <div className="page scr-page scr-pro">
        <div className="ssp-hero">
          <div className="ssp-brand">
            <div className="ssp-brand-ic">🎬</div>
            <div>
              <h1>短剧工作室</h1>
              <p>剧本创作 · 故事设定 · 分镜导演 · 后期制作 · 审片交付 —— 全流程短剧创作中枢</p>
            </div>
          </div>
        </div>
        <div className="ssp-empty-wrap">
          <div className="ssp-empty-card">
            <div className="ssp-empty-ic">🎬</div>
            <div className="ssp-empty-title">开始你的短剧项目</div>
            <div className="ssp-empty-desc">先在左侧新建或选择一个项目，或者在下方直接选择已有项目、创建全新短剧项目。<br />项目就绪后，这里将开启从剧本到成片交付的 6 步全流程工作台。</div>
            <div className="ssp-empty-row">
              <select className="ssp-empty-sel" value="" onChange={e => { const v = e.target.value; if (v && setProject) setProject(v) }}>
                <option value="">选择已有项目进入…</option>
                {(projects || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button type="button" className="ssp-btn ssp-btn-pri" onClick={handleNewProj}>＋ 新建短剧项目</button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const { askRemove, assets, busy, chars, content, cur, doneShots, exportShots, fileRef, flowSteps, hasCanvas, loadProjectData, msg, myShots, plan, save, setContent, setMsg, setTitle, title, toCanvas, toCvBusy, toStoryboard, uploading } = studio
  const tabP = { askRemove, allShots: studio.allShots, assets, busy, chars, content, cur, doneShots, exportShots, fileRef, flowSteps, hasCanvas, loadProjectData, msg, myShots, pad2, pid, plan, save, setContent, setMsg, setTab, setTitle, tab, title, toCanvas, toCvBusy, toStoryboard, uploading, project, now, list: studio.list, open: studio.open,
    create: studio.create, createNext: studio.createNext, askResplit: studio.askResplit, resplitting: studio.resplitting, needContent: studio.needContent,
    segments: studio.segments, linkMap: studio.linkMap, linkConfirmed: studio.linkConfirmed, linkConfirmedByScript: studio.linkConfirmedByScript, linkBusy: studio.linkBusy, linkTip: studio.linkTip,
    cycleLink: studio.cycleLink, autoLinks: studio.autoLinks, setAllLinks: studio.setAllLinks, confirmLinks: studio.confirmLinks, refreshLinks: studio.refreshLinks,
    scriptHistOpen: studio.scriptHistOpen, setScriptHistOpen: studio.setScriptHistOpen, scriptHistList: studio.scriptHistList, scriptHistBusy: studio.scriptHistBusy, openScriptHistory: studio.openScriptHistory, restoreScriptHistory: studio.restoreScriptHistory }

  const doctor = <ScriptDoctor pid={pid} script={cur} scriptTitle={title} scriptContent={content} onApply={studio.applyDoctor} tab={tab} list={studio.list} open={studio.open} onTab={setTab} onReload={async () => { try { await studio.load() } catch (e) {} await studio.loadProjectData(); if (now) now() }} />

  return (
    <div className={'page scr-page scr-pro' + (fs ? ' scr-fs' : '') + (!fs && docOff ? ' ssp-doc-off' : '')}>
      {/* 紧凑顶部第 1 行：品牌小标（可展开完整横幅） + 5 步导航 + 上一步/下一步 */}
      <div className="ssp-toprow">
        {!fs && (
          <button type="button" className="ssp-mini-brand" onClick={() => setHeroOpen(v => !v)} title={heroOpen ? '收起完整横幅' : '展开完整横幅与流程介绍'}>
            <span className="ssp-mini-ic">🎬</span>
            <span className="ssp-mini-tt">短剧工作室</span>
            <span className="ssp-mini-caret">{heroOpen ? '▴' : '▾'}</span>
          </button>
        )}
        <div className="ssp-stepper">
          {STAGE_GROUPS.map((g, i) => (
            <button key={g.title} type="button" title={g.sub + ' · ' + g.tip} className={'ssp-step-btn' + (activeStage === i ? ' active' : '')} onClick={() => goStage(i)}>
              <div className="ssp-step-num">{activeStage === i ? '▶' : i + 1}</div>
              <div className="ssp-step-tt">{g.title}</div>
            </button>
          ))}
        </div>
        {!fs && (
          <div className="ssp-toprow-nav">
            <button type="button" className="ssp-btn ssp-btn-sm" disabled={activeStage === 0} onClick={() => goStage(activeStage - 1)}>← 上一步</button>
            {activeStage < STAGE_GROUPS.length - 1 ? (
              <button type="button" className="ssp-btn ssp-btn-sm ssp-btn-pri" onClick={() => goStage(activeStage + 1)}>下一步 →</button>
            ) : (
              <button type="button" className="ssp-btn ssp-btn-sm ssp-btn-pri" onClick={() => goStage(0)}>↻ 回到第1步</button>
            )}
          </div>
        )}
      </div>

      {/* 完整品牌横幅：默认收起给工作区让位，点击左上角品牌小标展开 */}
      {!fs && heroOpen && (
        <div className="ssp-hero">
          <div className="ssp-brand">
            <div className="ssp-brand-ic">🎬</div>
            <div>
              <h1>短剧工作室</h1>
              <p>剧本创作 · 故事设定 · 分镜导演 · 后期制作 · 审片交付 —— 全流程短剧创作中枢</p>
              <div className="ssp-pills">
                <span className="ssp-pill">当前项目：{project?.name || String(pid).slice(0, 8)}</span>
                <span className="ssp-pill">剧本集数：{(studio.list || []).length} 集</span>
                <span className="ssp-pill">当前阶段：{curStage.title}</span>
              </div>
            </div>
          </div>
          <div className="ssp-hero-right">
            <div className="ssp-stage-ring" style={{ '--ssp-pct': Math.round(((activeStage + 1) / STAGE_GROUPS.length) * 100) }}>
              <b>{activeStage + 1}/{STAGE_GROUPS.length}</b>
              <span>阶段</span>
            </div>
            <div className="ssp-hero-meta">
              <span>步骤 <b>{curStage.title}</b></span>
              <span>{curStage.sub}</span>
            </div>
          </div>
        </div>
      )}

      {/* 紧凑顶部第 2 行：原项目/集数工具条 + 当前阶段子标签胶囊 + 助手侧栏开关 */}
      <div className="ssp-combo">
        <div className="ssp-toolbar">
          <ScriptsHeader {...{ askRemove, content, create: studio.create, cur, doResplit: studio.doResplit, fileRef, list: studio.list, menuOpen: studio.menuOpen, menuRef: studio.menuRef, newProject, openWizard, onPickFile: studio.onPickFile, open: studio.open, pid, project, projects, resplitting: studio.resplitting, setMenuOpen: studio.setMenuOpen, setProject, setResplitAsk: studio.setResplitAsk, settings, tab, uploading, kbInfo: studio.kbInfo, fs, onToggleFs: toggleFs }} />
        </div>
        <div className="ssp-subtabs">
          {curStage.tabs.length > 1 ? curStage.tabs.map(k => (
            <button key={k} type="button" className={'ssp-subtab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{tabLabel[k] || k}</button>
          )) : (
            <div className="ssp-current-only">
              <span className="ssp-cur-badge">{curStage.icon} 当前菜单：{tabLabel[curStage.tabs[0]] || curStage.title}</span>
              <span className="ssp-cur-desc">{curStage.sub}</span>
            </div>
          )}
        </div>
        {!fs && (
          <button type="button" className={'ssp-btn ssp-btn-sm ssp-doc-toggle' + (docOff ? ' off' : '')} onClick={() => setDocOff(v => !v)} title={docOff ? '展开右侧剧本医生面板' : '收起右侧剧本医生面板，让主工作区横向多出 368px（草稿状态不丢失）'}>
            {docOff ? '⇤ 展开助手' : '收起助手 ⇥'}
          </button>
        )}
      </div>

      <ScriptsModals {...{ content, cur, delTarget: studio.delTarget, doRemove: studio.doRemove, doResplit: studio.doResplit, list: studio.list, mergeDuplicates: studio.mergeDuplicates, notice: studio.notice, resplitAsk: studio.resplitAsk, resplitTip: studio.resplitTip, resplitting: studio.resplitting, setDelTarget: studio.setDelTarget, setNotice: studio.setNotice, setResplitAsk: studio.setResplitAsk, setResplitTip: studio.setResplitTip,
        scriptHistOpen: studio.scriptHistOpen, setScriptHistOpen: studio.setScriptHistOpen, scriptHistList: studio.scriptHistList, scriptHistBusy: studio.scriptHistBusy, restoreScriptHistory: studio.restoreScriptHistory }} />

      {/* 空白项目轻引导：仅在项目还没有剧本且当前不在剧本页时出现（只调原生 setTab，不改内部逻辑） */}
      {!fs && !(studio.list || []).length && tab !== 'script' && (
        <div className="ssp-blank-guide">
          <span>💡 当前是空白项目，还没有剧本正文；故事档案、素材、导演台等后续步骤需要先写好第一集剧本才会解锁。</span>
          <button type="button" className="ssp-btn ssp-btn-pri ssp-blank-btn" onClick={() => setTab('script')}>去第 1 步「剧本」写正文 →</button>
        </div>
      )}

      <div className="scr-body">
        <div className="scr-main panel">
          <ScriptsTabContent {...tabP} />
        </div>
        {fs ? (
          <>
            {/* 全屏模式：剧本医生用 JS 控制宽度滑出，推动左侧内容变窄（不遮罩、宽度保持 320px） */}
            <div className={'scr-doc-slide' + (docPop ? ' open' : '')} aria-hidden={!docPop}>
              <div className="scr-doc-slide-in">
                <button className="scr-doc-pop-x" onClick={() => setDocPop(false)} title="收起剧本医生">×</button>
                {doctor}
              </div>
            </div>
            {!docPop && <button className="scr-doc-pop" onClick={() => setDocPop(true)} title="展开剧本医生">剧本医生</button>}
          </>
        ) : (
          <div className="ssp-doc-wrap">{doctor}</div>
        )}
      </div>
    </div>
  )
}
