import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';
import 'studio_state.dart';

/// 创作 Tab 首页：频道入口（图片工坊 / 视频工坊 / 工作流库 / MV 创作 / 素材库 / AI 工具）
/// + 当前归属项目 + 最近生成任务 + 快捷开始
class StudioPage extends ConsumerStatefulWidget {
  const StudioPage({super.key});

  @override
  ConsumerState<StudioPage> createState() => _StudioPageState();
}

class _StudioPageState extends ConsumerState<StudioPage> {
  List<ProjectItem> _projects = [];
  List<TaskItem> _tasks = [];
  List<WorkflowItem> _workflows = [];
  bool _loading = true;
  String _err = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final res = await Future.wait<dynamic>([api.projects(), api.tasks(), api.workflows()]);
      if (!mounted) return;
      setState(() {
        _projects = (res[0] as List).cast<ProjectItem>();
        _tasks = ((res[1] as List).cast<TaskItem>())..sort((a, b) => b.createdAt.compareTo(a.createdAt));
        _workflows = (res[2] as List).cast<WorkflowItem>();
        _loading = false;
        _err = '';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  String _projectName(String id) {
    if (id.isEmpty) return '不归属项目';
    for (final p in _projects) {
      if (p.id == id) return p.name;
    }
    return id;
  }

  Future<void> _pickProject() async {
    final prefs = ref.read(studioPrefsProvider);
    final picked = await showAppSheet<String>(
      context,
      title: '当前归属项目（影响生成的 project_id）',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(prefs.projectId.isEmpty ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
            title: const Text('不归属项目（只进素材库 / 任务中心）'),
            onTap: () => Navigator.of(context).pop(''),
          ),
          ..._projects.map((p) => ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Icon(prefs.projectId == p.id ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
                title: Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text('${p.type} · 分镜 ${p.shotCount}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                onTap: () => Navigator.of(context).pop(p.id),
              )),
        ],
      ),
    );
    if (picked != null) {
      ref.read(studioPrefsProvider.notifier).setProject(picked);
      if (mounted) setState(() {});
    }
  }

  @override
  Widget build(BuildContext context) {
    final prefs = ref.watch(studioPrefsProvider);
    final _Channels channels = _Channels(
      onImage: () => context.push('/studio/image'),
      onVideo: () => context.push('/studio/video'),
      onWorkflows: () => context.push('/studio/workflows'),
      onMv: () => context.push('/studio/mv'),
      onAssets: () => context.push('/studio/assets'),
      onTools: () => context.push('/studio/tools'),
      onKb: () => context.push('/studio/kb'),
    );
    final quick = _workflows.where((w) => w.runnable && w.use == 'video').take(6).toList();
    final recentTasks = _tasks.take(8).toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('创作'),
        actions: [IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded))],
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [
              SkeletonBox(height: 46, radius: 12),
              SizedBox(height: 12),
              SkeletonBox(height: 190, radius: 20),
              SizedBox(height: 12),
              SkeletonBox(height: 120, radius: 16),
            ])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 6, 16, 30),
                    children: [
                      Material(
                        color: Colors.transparent,
                        child: InkWell(
                          borderRadius: BorderRadius.circular(12),
                          onTap: _pickProject,
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: cardDecoration(radius: 12),
                            child: Row(children: [
                              const Icon(Icons.folder_special_rounded, size: 18, color: AppColors.accent),
                              const SizedBox(width: 8),
                              const Text('归属项目', style: TextStyle(fontSize: 12.5, color: AppColors.muted)),
                              const SizedBox(width: 8),
                              Expanded(child: Text(_projectName(prefs.projectId), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700))),
                              const Icon(Icons.expand_more_rounded, color: AppColors.muted),
                            ]),
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),
                      channels.card,
                      if (prefs.quotedAssets.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12), border: Border.all(color: AppColors.border)),
                          child: Row(children: [
                            const Icon(Icons.push_pin_rounded, size: 16, color: AppColors.accent),
                            const SizedBox(width: 8),
                            Expanded(child: Text('已暂存 ${prefs.quotedAssets.length} 个素材，进入图片 / 视频工坊会自动填入参考槽位', style: const TextStyle(fontSize: 12, color: AppColors.muted))),
                            TextButton(onPressed: () => context.push('/studio/image'), child: const Text('去图片工坊')),
                          ]),
                        ),
                      ],
                      const SizedBox(height: 18),
                      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                        const Text('最近生成任务', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                        TextButton(onPressed: () => context.push('/tasks'), child: const Text('任务中心')),
                      ]),
                      if (recentTasks.isEmpty)
                        Container(padding: const EdgeInsets.all(14), decoration: cardDecoration(), child: const Text('还没有生成任务。选一个工坊开始创作吧。', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))
                      else
                        SizedBox(
                          height: 108,
                          child: ListView.separated(
                            scrollDirection: Axis.horizontal,
                            itemCount: recentTasks.length,
                            separatorBuilder: (_, __) => const SizedBox(width: 10),
                            itemBuilder: (context, i) {
                              final t = recentTasks[i];
                              final color = t.isDone ? AppColors.ok : (t.isFailed ? AppColors.danger : AppColors.accent);
                              return InkWell(
                                borderRadius: BorderRadius.circular(14),
                                onTap: () => context.push('/tasks'),
                                child: Container(
                                  width: 168,
                                  padding: const EdgeInsets.all(11),
                                  decoration: cardDecoration(radius: 14),
                                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Row(children: [
                                      Icon(t.isDone ? Icons.check_circle_outline_rounded : (t.isFailed ? Icons.error_outline_rounded : Icons.hourglass_top_rounded), size: 16, color: color),
                                      const SizedBox(width: 6),
                                      Expanded(child: Text(t.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700))),
                                    ]),
                                    const SizedBox(height: 6),
                                    Text('${t.type} · ${t.status}', style: TextStyle(fontSize: 11, color: color)),
                                    const Spacer(),
                                    if (t.isRunning)
                                      ClipRRect(
                                        borderRadius: BorderRadius.circular(999),
                                        child: LinearProgressIndicator(value: t.progress <= 0 ? null : (t.progress / 100).clamp(0.0, 1.0), minHeight: 4, backgroundColor: AppColors.cardAlt, valueColor: AlwaysStoppedAnimation<Color>(color)),
                                      )
                                    else
                                      Text(t.isFailed ? (t.error.isEmpty ? '任务失败' : t.error) : '点击查看任务中心', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
                                  ]),
                                ),
                              );
                            },
                          ),
                        ),
                      const SizedBox(height: 18),
                      const Text('快捷开始 · 视频工作流', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: quick
                            .map((w) => ActionChip(
                                  avatar: const Icon(Icons.play_circle_outline_rounded, size: 17, color: AppColors.accent),
                                  label: Text(w.name.isEmpty ? w.id : w.name, overflow: TextOverflow.ellipsis),
                                  onPressed: () => context.push('/studio/workflows/${Uri.encodeComponent(w.id)}', extra: w),
                                ))
                            .toList(),
                      ),
                      const SizedBox(height: 18),
                      const Text('工作流库', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 8),
                      Wrap(spacing: 8, runSpacing: 8, children: [
                        OutlinedButton.icon(onPressed: () => context.push('/studio/workflows'), icon: const Icon(Icons.grid_view_rounded, size: 17), label: Text('全部 ${_workflows.length} 套')),
                        OutlinedButton.icon(onPressed: () => context.push('/studio/workflows?filter=runnable'), icon: const Icon(Icons.check_circle_outline_rounded, size: 17), label: Text('仅看可运行 ${_workflows.where((w) => w.runnable).length}')),
                      ]),
                    ],
                  ),
                ),
    );
  }
}

class _Channels {
  final VoidCallback onImage;
  final VoidCallback onVideo;
  final VoidCallback onWorkflows;
  final VoidCallback onMv;
  final VoidCallback onAssets;
  final VoidCallback onTools;
  final VoidCallback onKb;
  const _Channels({required this.onImage, required this.onVideo, required this.onWorkflows, required this.onMv, required this.onAssets, required this.onTools, required this.onKb});

  Widget get card {
    final items = <({IconData icon, String title, String sub, Color color, VoidCallback onTap})>[
      (icon: Icons.image_rounded, title: '图片工坊', sub: '本机 / API 出图', color: AppColors.primary, onTap: onImage),
      (icon: Icons.movie_creation_rounded, title: '视频工坊', sub: '本机方案 + 云端 API', color: AppColors.accent, onTap: onVideo),
      (icon: Icons.account_tree_rounded, title: '工作流库', sub: '46 套全量工作流', color: AppColors.ok, onTap: onWorkflows),
      (icon: Icons.music_video_rounded, title: 'MV 创作', sub: '整曲分段 → MV 项目', color: AppColors.warn, onTap: onMv),
      (icon: Icons.collections_rounded, title: '素材库', sub: '角色 / 场景 / 音频 / 视频', color: const Color(0xFFB48CFF), onTap: onAssets),
      (icon: Icons.build_circle_rounded, title: 'AI 工具', sub: '提示词润色 · 网页搜索', color: const Color(0xFF5AD8C8), onTap: onTools),
      (icon: Icons.library_books_rounded, title: '知识库', sub: '项目库 / 文档阅读', color: const Color(0xFF7EA6FF), onTap: onKb),
    ];
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: cardDecoration(radius: AppColors.radiusLarge),
      child: GridView.count(
        crossAxisCount: 3,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 8,
        crossAxisSpacing: 8,
        childAspectRatio: 1.08,
        children: items.map((it) {
          return Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: it.onTap,
              child: Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.border)),
                child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                  Container(
                    width: 38,
                    height: 38,
                    decoration: BoxDecoration(color: it.color.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(11)),
                    child: Icon(it.icon, color: it.color, size: 21),
                  ),
                  const SizedBox(height: 6),
                  Text(it.title, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  Text(it.sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10, color: AppColors.muted), textAlign: TextAlign.center),
                ]),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }
}
