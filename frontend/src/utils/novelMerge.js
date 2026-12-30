import { get, post } from '../api.js'
import { uiConfirm, toast } from '../ui.js'

/**
 * 反向同名检测：当外部新剧本（或导入剧本）与书架已有小说同名时，询问用户是否并入关联。
 * 只建立关联、共用项目库，绝不修改或移动原剧本数据。
 */
export async function promptMergeToExistingNovel(title, opts = {}) {
  const t = String(title || '').trim().replace(/\.(txt|md|markdown|docx)$/i, '')
  if (!t) return false
  try {
    const r = await get('/api/novel/name-conflicts?title=' + encodeURIComponent(t))
    const nm = (r.novel_matches || [])[0]
    if (!nm) return false
    const targetPid = opts.projectId || ''
    const targetSids = opts.scriptIds || []
    const ok = await uiConfirm(
      `检测到书架上已有同名小说《${nm.title}》（共 ${nm.chapter_count} 集）。\n\n是否将这个剧本并入关联到该小说？\n• 确定【并入关联】：本剧本保留在原处不受影响，仅与小说建立关联并共用项目库；小说的简介、大纲、人物、文风将以剧本内设定为准。\n• 点击【不并入】：仅作为普通剧本使用，不与小说关联。`,
      '并入关联', '不并入'
    )
    if (!ok) return false
    await post(`/api/novel/books/${nm.book_id}/link-external`, {
      project_id: targetPid,
      script_ids: targetSids,
      fill_prose: false,
    })
    toast(`已并入关联到同名小说《${nm.title}》，共用项目库（原剧本未做任何改动）`)
    return true
  } catch (e) {
    return false
  }
}
