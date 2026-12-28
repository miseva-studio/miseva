import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';

class ProjectsPage extends ConsumerStatefulWidget {
  const ProjectsPage({super.key});

  @override
  ConsumerState<ProjectsPage> createState() => _ProjectsPageState();
}

class _ProjectsPageState extends ConsumerState<ProjectsPage> {
  List<ProjectItem> _items = [];
  bool _loading = true;
  String _err = '';
  String _q = '';
  String _filter = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final list = await api.projects();
      if (!mounted) return;
      setState(() {
        _items = list;
        _err = '';
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _err = e is ApiException ? e.message : e.toString();
        _loading = false;
      });
    }
  }

  List<ProjectItem> get _visible {
    final q = _q.trim().toLowerCase();
    return _items.where((p) {
      if (_filter != 'all' && p.kind != _filter) return false;
      if (q.isEmpty) return true;
      return p.name.toLowerCase().contains(q) || p.description.toLowerCase().contains(q);
    }).toList();
  }

  Future<bool> _confirmDelete(ProjectItem p) async {
    final perms = ref.read(permissionsProvider);
    if (!perms.canDeleteProject) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('当前设备角色无权删除项目（仅机主可删除）')));
      return false;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('删除项目'),
        content: Text('确定删除「${p.name}」？\n项目下的剧本、分段、分镜与成片版本记录将一并删除，且不可恢复。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    return ok == true;
  }

  Future<void> _doDelete(ProjectItem p) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      await api.deleteProject(p.id);
      if (!mounted) return;
      setState(() => _items.removeWhere((x) => x.id == p.id));
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('已删除：${p.name}')));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('删除失败：${e is ApiException ? e.message : e}')));
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final perms = ref.watch(permissionsProvider);
    final visible = _visible;
    return Scaffold(
      appBar: AppBar(
        title: const Text('项目'),
        actions: [
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(
            tooltip: '新建项目',
            onPressed: () => showAppSheet<void>(
              context,
              title: '新建项目',
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ListTile(
                    leading: const Icon(Icons.auto_awesome_rounded, color: AppColors.accent),
                    title: const Text('AI 创意向导'),
                    subtitle: const Text('灵感 → 大纲 → 剧本 → 创建项目'),
                    onTap: () {
                      Navigator.pop(context);
                      context.push('/new-project?mode=ai');
                    },
                  )
                  ,
                  ListTile(
                    leading: const Icon(Icons.upload_file_rounded, color: AppColors.ok),
                    title: const Text('上传剧本文档'),
                    subtitle: const Text('支持 .txt / .md / .docx，自动提取正文'),
                    onTap: () {
                      Navigator.pop(context);
                      context.push('/new-project?mode=upload');
                    },
                  ),
                ],
              ),
            ),
            icon: const Icon(Icons.add_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
            child: TextField(
              onChanged: (v) => setState(() => _q = v),
              decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: '搜索项目名称 / 简介'),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              children: [
                Expanded(
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      for (final f in const [('all', '全部'), ('drama', '短剧'), ('mv', 'MV')])
                        ChoiceChip(
                          label: Text(f.$2),
                          selected: _filter == f.$1,
                          onSelected: (_) => setState(() => _filter = f.$1),
                          selectedColor: AppColors.primary.withValues(alpha: 0.35),
                        ),
                    ],
                  ),
                ),
                const SizedBox(width: 6),
                Text('${_items.length} 个项目', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? ListView(padding: const EdgeInsets.all(16), children: const [
                    SkeletonBox(height: 92, radius: 16),
                    SizedBox(height: 10),
                    SkeletonBox(height: 92, radius: 16),
                    SizedBox(height: 10),
                    SkeletonBox(height: 92, radius: 16),
                  ])
                : _err.isNotEmpty
                    ? ErrorRetry(message: _err, onRetry: _load)
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: visible.isEmpty
                            ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
                                const SizedBox(height: 80),
                                EmptyState(
                                  icon: Icons.video_library_outlined,
                                  title: _items.isEmpty ? '还没有项目' : '没有匹配的项目',
                                  desc: _items.isEmpty ? '用 AI 创意向导或上传剧本文件，几分钟生成第一个短剧项目。' : '换个关键词或类型筛选试试。',
                                  actionLabel: _items.isEmpty ? '新建项目' : null,
                                  onAction: _items.isEmpty ? () => context.push('/new-project') : null,
                                ),
                              ])
                            : ListView.separated(
                                physics: const AlwaysScrollableScrollPhysics(),
                                padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
                                itemCount: visible.length,
                                separatorBuilder: (_, __) => const SizedBox(height: 10),
                                itemBuilder: (context, i) {
                                  final p = visible[i];
                                  final coverUrl = media?.resolve(p.cover) ?? '';
                                  return Dismissible(
                                    key: ValueKey(p.id),
                                    direction: perms.canDeleteProject ? DismissDirection.endToStart : DismissDirection.none,
                                    confirmDismiss: (_) => _confirmDelete(p),
                                    onDismissed: (_) => _doDelete(p),
                                    background: Container(
                                      alignment: Alignment.centerRight,
                                      padding: const EdgeInsets.only(right: 20),
                                      decoration: BoxDecoration(color: AppColors.danger.withValues(alpha: 0.85), borderRadius: BorderRadius.circular(AppColors.radiusNormal)),
                                      child: const Icon(Icons.delete_outline_rounded, color: Colors.white),
                                    ),
                                    child: Material(
                                      color: Colors.transparent,
                                      child: InkWell(
                                        borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                                        onTap: () => context.push('/p/${p.id}'),
                                        child: Container(
                                          padding: const EdgeInsets.all(12),
                                          decoration: cardDecoration(),
                                          child: Row(
                                            children: [
                                              ClipRRect(
                                                borderRadius: BorderRadius.circular(12),
                                                child: SizedBox(
                                                  width: 72,
                                                  height: 72,
                                                  child: coverUrl.isNotEmpty
                                                      ? AuthImage(
                                                          url: coverUrl,
                                                          headers: media?.headers ?? const {},
                                                          memCacheWidth: 240,
                                                          cacheKey: authImageCacheKey(media?.origin ?? '', coverUrl),
                                                          tapToRetry: true,
                                                        )
                                                      : Container(
                                                          decoration: const BoxDecoration(gradient: AppColors.brandGradient),
                                                          child: Icon(p.kind == 'mv' ? Icons.music_note_rounded : Icons.movie_filter_rounded, color: Colors.white),
                                                        ),
                                                ),
                                              ),
                                              const SizedBox(width: 12),
                                              Expanded(
                                                child: Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  children: [
                                                    Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                                                    const SizedBox(height: 4),
                                                    Text(p.description.isEmpty ? '暂无简介' : p.description, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                                                    const SizedBox(height: 7),
                                                    Wrap(spacing: 6, runSpacing: 4, children: [
                                                      _tag(p.type, AppColors.primary),
                                                      _tag('分段 ${p.segmentCount}', AppColors.muted),
                                                      _tag('分镜 ${p.shotCount}', AppColors.accent),
                                                      _tag('已采纳 ${p.adoptedCount}', AppColors.ok),
                                                    ]),
                                                  ],
                                                ),
                                              ),
                                              const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                  );
                                },
                              ),
                      ),
          ),
        ],
      ),
    );
  }

  Widget _tag(String t, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(6)),
        child: Text(t, style: TextStyle(fontSize: 10.5, color: c, fontWeight: FontWeight.w600)),
      );
}
