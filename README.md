# 觅映 Miseva · AI 短剧影视创作台

> **觅映（Miseva）** —— 从剧本、分镜、角色场景素材，到图片、视频、画布与成片的一站式 AI 创作台。
> 名字取自电影导演术语 *mise-en-scène*（场面调度）：把文字、镜头与素材调到同一个台面上。

## 功能

- **项目 / 剧本**：导入小说或剧本、AI 剧本医生、分集拆分、剧本 ↔ 知识库联动、版本历史
- **短剧工作室**：分镜脚本、镜头提示词、角色 / 场景 / 道具资产清单提取与批量出图、**导演台**（资产卡槽位 / 提示词 / 多版本选片 / 镜头切点局部补拍 / 关键帧管理 / 锁稿审核）
- **交付中心**：交付体检（缺成片 / 时长 / 分辨率 / 音轨 / 过期提示）、开工门禁 G1–G7（零计费预演）、自动接尾帧，一键导出 **EDL / FCPXML / Premiere XML / 剪映草稿 / SRT / 剪辑包 ZIP**（可带成片）
- **图片工坊**：文生图 / 图生图，按当前所选模型自动适配参数（Seedream / Qwen-Image / GPT-Image / 本机 Qwen-Image / Checkpoint / OpenAI 兼容）
- **视频工坊**：文生视频 / 图生视频 / 视频超分 / 原生音频或静音，生成中显示实时预览与真实进度
- **声音链**：逐句配音（IndexTTS 零样本克隆）、音色参考、配乐 / 环境音从提示词推导与一键生成、ASR 语音转写字幕（本机 Whisper 多档位 medium/base/large-v3 开箱即用，或 OpenAI 兼容接口）、整集字幕 SRT/VTT/ASS、混音导出
- **MV 工作室**：整曲音乐视频——音频分段分析 → 在项目里生成 MV 镜头段（挂整曲音频）→ 批量镜头提示词 → 走导演台出片 / 后期 / 交付导出
- **画布**：节点式创作画布（局部重绘、扩图、多角度、超分、版本快照、并排对比、3D 导演台、时间线、导出 / 导入）；项目一键发送到画布：项目目录（旁白·世界观 / 剧本大纲 / 人物简介）→ 项目内容（项目引用 → 各集目录）→ 单集画布（剧本→分镜、素材/角色→分镜引用连线，连线作为生成参考生效）；画布编辑页顶栏可切换 **自由画布 / 分镜时间线**（见下）
- **分镜时间线画布**：卡片式水平时间线（单位秒）：新建 / 批量导入分镜 JSON / 克隆 / 批量删除 / 锁定 / 参考镜头 / 拖拽排序 / 拖边改时长（不设上限，默认 10s，常用 10–15s）/ 框选与 Shift 多选 / 吸附与网格辅助线 / 转场（硬切·淡入淡出）/ 素材拖拽绑定 / 属性表单编辑 / 导出画布 JSON / 画布快照保存与恢复；按分段分组展示（每个分段 1 个分镜，组内排序、不跨段重排）；卡片成片缩略图与视频预览（读取 `shot_takes`）；与项目分镜双向互通（读写 `shots`、`slots`、`params.tl`，同步四层画布分镜节点）
- **素材库**：素材登记与预览、资产卡变体与版本、**资产洞察**（变体家族 / 母版视觉描述 / 原文语义证据 / 引用归属）
- **知识库与技能包**：文档检索、专家（Expert）与技能（SKILL.md）挂载、联网搜索（必应 RSS / Tavily / 博查 / Serper / SearXNG / 自定义，带 SSRF 防护）
- **AI 对话（Agent）**：带专家、知识库、素材引用的创作助手；支持 Anthropic / Gemini / OpenAI Responses 原生协议工具调用
- **运维**：自动备份（数据轻包 / 含成片大包）与一键恢复、升级前程序快照与回滚、预算与费用台账、存储空间清理、Qwen4 本地写作脑上下文设置

界面语言：简体中文。

## 分镜时间线画布（前端模块 + 后端接口）

进入画布编辑页后，在顶栏「自由画布 / 分镜时间线」切换；画布首页不变，四层自由画布与项目系统原有逻辑保持不动。

- **前端组件**：`frontend/src/components/timeline/`（`StoryboardTimeline.jsx` 编排、`TimelineToolbar.jsx`、`TimelineAssetPanel.jsx`、`TimelineShotCard.jsx`、`TimelinePropertyPanel.jsx`、`TimelineStatusBar.jsx`、`timelineModel.js` 纯函数、`timelineIcons.jsx` 自有 SVG 图标、`timeline.css` 自有设计系统）
- **后端接口**（`backend/app/routers/timeline.py`，复用既有表，不新增表）：
  - `GET  /api/canvases/{cid}/timeline`：按画布范围（`cv_seg_*` 分段 / `cv_ep_*` 单集 / 项目或普通画布）读取分镜、绑定素材、项目素材分组（角色 / 场景 / 道具）、提示词模板；按分段分组返回（`segments` 带占用 `shotId`），`cv_ep_*` / `cv_seg_*` 可编辑，项目总览只读汇总（`editable=false`）；随镜头返回 `shot_takes` 成片预览 `previewVideo`；
  - `PUT  /api/canvases/{cid}/timeline`：显式同步（只更新传入镜头，只删除 `deleted_ids` 中明确指定的镜头，绝不按差集推断删除）；带 `base_version` 乐观锁（冲突 409，不静默覆盖其他窗口）；1 分段 1 分镜（新建/迁移到已占用分段返回 400）；锁定镜头拒绝改时长与删除；`cv_ep_*` 按分段组内独立重排 `idx`，绝不跨段重排；写入 `shots`、`slots`（img 9 / aud 3 / vid 3）与 `params.tl`，并同步四层画布里的分镜节点（新建镜头在目标 `cv_seg_*` 创建 `nh_<shotId>` 节点与连线）；
  - `POST /api/canvases/{cid}/timeline/trash/{tid}/restore`：从删除备份恢复镜头（`shots` + `shot_takes` + `shot_keyframes` + `shot_prompt_versions`）并补回分段画布节点；删除镜头前自动把上述数据完整备份到 `canvas_snapshots`（`kind=trash`，不参与普通快照配额）；
  - 画布快照接口 `POST/GET /api/canvases/{cid}/snapshots`：按 `kind` 隔离 `board`（自由画布节点）/ `timeline`（分镜时间线）/ `trash`（删除备份）；`GET` 默认只返回 `board`（向后兼容），`?kind=timeline` / `?kind=trash` 分别读取，两类快照各自最多保留 20 条、互不挤占。
- **事件回调（可嵌入外部）**：`onSelectShot(shot | null, selectedIds)`、`onShotsChange(shots)`、`onDurationChange(shotId, duration)`、`onAssetDrop({ asset, shotId })`、`onChange(canvasJSON)`、`onExport(canvasJSON)`、`onSnapshot(payload)`、`onSaved(shots)`；传入 `initialCanvas`（对外画布 JSON）时组件进入纯前端本地模式，不访问接口。
- **时长规则**：不设业务上下限（仅技术保护 0.1～3600s，0.1s 步进）；新建 / 导入默认 10s，常用 10–15s；历史时长原样保留，不静默改写；右侧属性面板时长输入与滑块在锁定状态下禁用；
- **保存与视图切换**：PUT 走串行队列 + 480ms 防抖，切换画布 / 卸载 / 切回自由画布前先 flush；保存失败可点击重试，冲突时可重新加载或强制覆盖；切回自由画布只刷新当前画布节点并合并（不再无条件全项目 `sendProjectToCanvas`）；时间线视图期间暂停白板整包保存，避免旧 nodes 覆盖服务端同步的 `nh_` 节点；
- **提示词与互通**：属性面板提供「画面描述 / 生成提示词 / 对白」独立编辑；只改画面描述且原提示词为空或与旧描述一致时自动同步到 `prompt`（供 860px 分镜大卡与视频生成读取）；导入 / 导出保留 `boundAssets` 完整素材对象。
- **依赖**：无新增 npm / pip 依赖（React 18 + Vite + FastAPI/SQLite，图标为内联手绘 SVG）。

## 镜像信息（AutoDL）

| 项 | 值 |
|---|---|
| 镜像名称 | `miseva-aistudio` |
| 访问端口 | **6006**（AutoDL 控制台 → 自定义服务 → 6006） |
| 建议 GPU | 显存 ≥ 16GB（已在 RTX 4080 SUPER 32G 验证） |
| 应用目录 | `/opt/aistudio` |
| 用户数据 | `/opt/aistudio/data`（数据库、素材、备份，升级不覆盖） |
| ComfyUI | 运行时 `/opt/ComfyUI-0.50.0`（模型与自定义节点在 `/opt/ComfyUI`），端口 `6008` |
| 模型 | 映射数据盘 `/root/autodl-tmp/models` 模型目录（`extra_model_paths.yaml`），模型由用户自行放置，不占系统镜像体积 |
| 进程管理 | `supervisord -c /opt/aistudio/deploy/supervisor.ini`（aistudio / comfyui / local-ai） |

### 启动与检查

```bash
# 启动（实例开机通常已自动启动）
bash /opt/aistudio/deploy/start.sh

# 查看进程
/root/miniconda3/bin/supervisorctl -c /opt/aistudio/deploy/supervisor.ini status

# 冒烟测试
bash /opt/aistudio/deploy/smoke.sh
```

首次使用：

1. 打开 `http://127.0.0.1:6006`（或 AutoDL 自定义服务地址）
2. 进入「接口配置」填入自己的 LLM / 图片 API Key（或直接使用本地 ComfyUI 在本机显卡出图）
3. 新建项目开始创作

## 快速验证（AutoDL 镜像审核）

```bash
/root/miniconda3/bin/python /root/miseva-studio/scripts/simple_check.py
```

全部通过时输出 `RESULT: OK` 且退出码为 0。检查项：Python 版本、核心依赖（fastapi / uvicorn / httpx / PIL / cryptography）、`/opt/aistudio` 与 `/opt/ComfyUI` 目录、应用文件、GPU / torch（WARN）、公共模型软链（WARN）。

仓库里也附了最小单元测试：

```bash
cd /root/miseva-studio/backend && /root/miniconda3/bin/python -m pytest -q
```

## 目录结构

```
├─ backend/           FastAPI 后端（app/、app/miseva_core/ 内核、tests/、requirements.txt、pytest.ini）
├─ frontend/          React + Vite 前端（src/、public/、已构建 dist/、package.json）
├─ deploy/            启动脚本、supervisor 配置、模型软链脚本、make_release.py 发布打包、app-rollback.py 回滚
├─ workflows/         ComfyUI 工作流 JSON（workflow-pack）
├─ scripts/           simple_check.py（环境验证）
├─ VERSION            当前版本
└─ LICENSE
```

## 内核（Miseva Core）

觅映自己的核心规则引擎，代码在 `backend/app/miseva_core/`，覆盖写作规则、统一写作规格、预设检查、写法配方、写稿技能、故事档案、自动走查与修正等核心模块（清单见 `miseva_core/manifest.json`）。

- 状态接口：`GET /api/core/status`（同时随 `/api/system/status` 返回 `core` 摘要）；「接口配置 → 备份 · 回滚 · 清理」顶部显示版本与校验状态，可重新校验。
- 清单包含每个核心文件的 SHA256、内核版本与 ABI；启动/接口校验缺失或不一致会明确提示（只告警，不拦截启动）。
- **修改内核规则后不需要重做内核**：直接改对应模块，按需更新 `CORE_VERSION`（`miseva_core/runtime.py`），运行 `python3 deploy/gen_core_manifest.py` 刷新清单即可；`deploy/check_all.sh` 与 `deploy/make_release.py` 会自动调用生成脚本。
- 统一入口：`from app import miseva_core as core` → `core.run(op, payload)`（如 `spec.info`、`spec.multishot_rule`、`recipe.route`、`preset.check_text`、`preset.negative_prompts`、`preset.score_prompt`、`core.status`）；`core.status()` 做哈希自检。
- 清单生成/校验：`python3 deploy/gen_core_manifest.py [--check]`。

## 更新与发布

应用内置一键更新（「接口配置 → 应用与更新」，接口 `/api/update/check`、`/api/update/apply`）。

打更新包：

```bash
/root/miniconda3/bin/python /opt/aistudio/deploy/make_release.py   --version 0.2.0 --notes "更新说明"   --base-url https://github.com/miseva-studio/miseva/releases/download/v0.2.0   --out /opt/aistudio/release/0.2.0
```

产物：`aistudio-<version>.tgz`（**不含 `data/` 与 `logs/`**，升级不覆盖数据库、素材、口令）与 `update-manifest.json`。

把升级包与 manifest 上传到 GitHub Releases（或任意可公开访问的 HTTPS 空间），用户端在「应用与更新」点「检查更新 → 立即升级」即可。

每次升级前会自动把程序文件快照到 `data/backups/upgrade/`；面板升级失败时可在终端回滚：

```bash
python3 /opt/aistudio/deploy/app-rollback.py --list
python3 /opt/aistudio/deploy/app-rollback.py --latest --yes
```

清单可选 Ed25519 签名：`python3 deploy/make_release.py --version ... --sign-key release_signing.key`（客户端在 `deploy/release_pubkey.pem` 配置公钥后验签）。

## 数据与隐私

- 所有项目、素材、设置保存在本机实例的 `/opt/aistudio/data`，不上传作者服务器。
- API Key 仅保存在本机数据库；仓库中不包含任何密钥。

## 许可

[MIT](./LICENSE)
