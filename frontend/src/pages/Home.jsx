import React from 'react'
import AmbientBg from '../components/AmbientBg.jsx'
import StudioSection from '../components/StudioSection.jsx'
import HomePromptCard from '../components/HomePromptCard.jsx'
import HomeFeed from '../components/HomeFeed.jsx'
import useHome from '../hooks/useHome.js'
import '../homeHeroPro.css'

export default function Home({ pid, project, settings, ensureProject, now, reloadSettings, projects, setProject, newProject, openWizard }) {
  const home = useHome({ pid, settings, ensureProject, now })
  const studioProjects = Array.isArray(projects) ? projects : []
  const studioP = {
    goStudio: home.goStudio, nav: home.nav, newProject, pid, project, setProject, settings,
    skills: home.skills, studioProjects, studios: home.studios,
  }
  return (
    <div className="page home2">
      <AmbientBg fixedVariant="contour" />
      {home.toast && <div className="toast">{home.toast}</div>}

      <div className="hero-stage">
        <div className="hero-aurora" aria-hidden="true" />
        <div className="hero-kicker"><i />MISEVA AI STUDIO</div>
        <div className="hero-greet"><span className="hg-hi">你好，</span><span className="hg-grad">今天想要创作什么？</span></div>

        <div className="mode-switch">
          <button className="ms-btn active"><span className="ms-dot" />生成</button>
          <button className="ms-btn" onClick={() => home.nav('canvas')}>画布</button>
        </div>
      </div>

      <HomePromptCard {...home} />

      <StudioSection {...studioP} />

      <HomeFeed {...home} projects={studioProjects} pid={pid} setProject={setProject} now={now} openWizard={openWizard} />
    </div>
  )
}
