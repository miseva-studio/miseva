
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';
import 'media_pick.dart';
import 'studio_state.dart';

class _KindChip {
  final String key;
  final String label;
  const _KindChip(this.key, this.label);
}

const _kindChips = <_KindChip>[
  _KindChip('', '全部'),
  _KindChip('CHR', '角色'),
  _KindChip('SCN', '场景'),
  _KindChip('PRP', '道具'),
  _KindChip('VFX', '特效'),
  _KindChip('AUD', '音频'),
  _KindChip('SND', '音效'),
  _KindChip('FRAME', '帧图'),
  _KindChip('IMG', '图片'),
  _KindChip('VID', '视频'),
];

const _uploadKinds = <({String key, String label})>[
  (key: 'IMG', label: '图片'),
  (key: 'CHR', label: '角色'),
  (key: 'SCN', label: '场景'),
  (key: 'PRP', label: '道具'),
  (key: 'VFX', label: '特效'),
  (key: 'AUD', label: '音频'),
  (key: 'SND', label: '音效'),
  (key: 'VID', label: '视频'),
];

bool _matchKind(AssetItem a, String chip) {
  if (chip.isEmpty) return true;
  final k = a.kind.trim().toUpperCase();
  if (chip == 'IMG') return a.isImage;
  if (chip == 'VID') return a.isVideo;
  if (chip == 'AUD') return a.isAudio;
  return k == chip;
}

/// 可复用素材浏览器：`projectId == null` 为全局素材库，传入则只看该项目。
class AssetsBrowserPage extends ConsumerStatefulWidget {
  final String? projectId;
  final bool embedded;
  const AssetsBrowserPage({super.key, this.projectId, this.embedded = false});

  @override
  ConsumerState<AssetsBrowserPage> createState() => _AssetsBrowserPageState();
}

class _AssetsBrowserPageState extends ConsumerState<AssetsBrowserPage> {
  List<AssetItem> _items = [];
  List<ProjectItem> _projects = [];
  String _projectFilter = '';
  String _kind = '';
  bool _loading = true;
  String _err = '';
  bool _selectMode = false;
  final Set<String> _selected = {};
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _projectFilter = widget.projectId ?? '';
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final res = await Future.wait<dynamic>([
        api.assetsList(projectId: _projectFilter),
        if (widget.projectId == null) api.projects() else Future.value(<ProjectItem>[]),
      ]);
      if (!mounted) return;
      setState(() {
        _items = (res[0] as List).cast<AssetItem>();
        _projects = (res[1] as List).cast<ProjectItem>();
        _loading = false;
        _selected.removeWhere((id) => !_items.any((a) => a.id == id));
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  List<AssetItem> get _visible => _items.where((a) => _matchKind(a, _kind)).toList();

  Future<void> _pickProjectFilter() async {
    final p = await showAppSheet<String>(
      context,
      title: '按项目筛选',
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(_projectFilter.isEmpty ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
          title: const Text('全部项目（全局素材库）'),
          onTap: () => Navigator.of(context).pop(''),
        ),
        ..._projects.map((it) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(_projectFilter == it.id ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
              title: Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis),
              onTap: () => Navigator.of(context).pop(it.id),
            )),
      ]),
    );
    if (p != null && mounted) {
      setState(() => _projectFilter = p);
      _load();
    }
  }

  Future<void> _upload() async {
    if (_busy) return;
    String kind = 'IMG';
    final nameCtrl = TextEditingController();
    final api = ref.read(apiProvider)!;
    final ok = await showAppSheet<bool>(
      context,
      title: '上传素材到素材库',
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('素材类型（UI 中文 / 后端 kind）', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 6),
            Wrap(spacing: 8, runSpacing: 6, children: [
              for (final k in _uploadKinds)
                ChoiceChip(label: Text(k.label), selected: kind == k.key, onSelected: (_) => setS(() => kind = k.key)),
            ]),
            const SizedBox(height: 12),
            TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: '名称（留空用文件名）')),
            const SizedBox(height: 8),
            const Text('上传后归属：当前项目筛选 / 归属项目；未选项目则进全局库。', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: () async {
                final k = _uploadKinds.firstWhere((e) => e.key == kind);
                final bool isImg = kind == 'IMG' || kind == 'CHR' || kind == 'SCN' || kind == 'PRP' || kind == 'VFX' || kind == 'FRAME';
                PickedMedia? p;
                try {
                  if (isImg) {
                    final act = await showAppSheet<String>(
                      context,
                      title: '选择图片来源',
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        ListTile(leading: const Icon(Icons.photo_camera_outlined, color: AppColors.accent), title: const Text('拍照'), onTap: () => Navigator.pop(context, 'camera')),
                        ListTile(leading: const Icon(Icons.photo_library_outlined, color: AppColors.accent), title: const Text('相册选图'), onTap: () => Navigator.pop(context, 'gallery')),
                      ]),
                    );
                    if (act == 'camera') {
                      p = await pickImageCamera();
                    } else if (act == 'gallery') {
                      final ls = await pickImagesFromGallery(limit: 1);
                      if (ls.isNotEmpty) p = ls.first;
                    }
                  } else if (kind == 'AUD' || kind == 'SND') {
                    p = await pickAnyFile(exts: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac']);
                  } else {
                    p = await pickAnyFile(exts: ['mp4', 'webm', 'mov', 'mkv']);
                  }
                } catch (e) {
                  _toast('选择文件失败：$e');
                  return;
                }
                if (p == null) return;
                if (!ctx.mounted) return;
                Navigator.of(ctx).pop(true);
                setState(() => _busy = true);
                try {
                  final pid = _projectFilter.isNotEmpty ? _projectFilter : ref.read(studioPrefsProvider).projectId;
                  final r = await api.assetUploadBytes(p.bytes, p.name, kind: kind, projectId: pid, name: nameCtrl.text.trim());
                  final updated = asBool(r['updated']);
                  _toast(updated ? '已更新同名资产（${k.label}）' : '已上传到素材库（${k.label}）');
                  _load();
                } catch (e) {
                  _toast('上传失败：${e is ApiException ? e.message : e}');
                } finally {
                  if (mounted) setState(() => _busy = false);
                }
              },
              child: const Text('选择文件并上传'),
            ),
          ],
        );
      }),
    );
    nameCtrl.dispose();
    if (ok != true && mounted) setState(() {});
  }

  Future<void> _quoteSelected() async {
    if (_busy || _selected.isEmpty) return;
    final api = ref.read(apiProvider)!;
    final perms = ref.read(permissionsProvider);
    if (!perms.canWrite) {
      _toast('当前设备角色无权引用素材');
      return;
    }
    String target = _projectFilter.isNotEmpty ? _projectFilter : ref.read(studioPrefsProvider).projectId;
    if (target.isEmpty) {
      if (_projects.isEmpty) {
        _toast('请先在项目 Tab 创建项目');
        return;
      }
      final picked = await showAppSheet<String>(
        context,
        title: '引用到哪个项目？',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: _projects
              .map((p) => ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.folder_rounded, color: AppColors.accent),
                    title: Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                    onTap: () => Navigator.of(context).pop(p.id),
                  ))
              .toList(),
        ),
      );
      if (picked == null) return;
      target = picked;
    }
    final pickedTarget = target;
    setState(() => _busy = true);
    try {
      final ids = _selected.toList();
      final r = await api.assetQuote(ids, pickedTarget);
      final chosen = _items.where((a) => _selected.contains(a.id)).toList();
      ref.read(studioPrefsProvider.notifier).setProject(pickedTarget);
      ref.read(studioPrefsProvider.notifier).quoteAssets(chosen);
      _toast('已引用：新增 ${asInt(r['added'])} 项，跳过 ${asInt(r['skipped'])} 项；进入工坊自动预填');
      if (mounted) {
        setState(() {
          _selectMode = false;
          _selected.clear();
        });
        final allImg = chosen.every((e) => e.isImage);
        context.push(allImg ? '/studio/image' : '/studio/video');
      }
    } catch (e) {
      _toast('引用失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final content = Column(
      children: [
        if (widget.projectId == null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 2),
            child: Row(children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: _pickProjectFilter,
                  icon: const Icon(Icons.folder_outlined, size: 17),
                  label: Text(_projectFilter.isEmpty ? '全部项目（全局素材库）' : (_projects.where((p) => p.id == _projectFilter).map((p) => p.name).firstOrNull ?? '当前项目'), overflow: TextOverflow.ellipsis),
                ),
              ),
              const SizedBox(width: 8),
              OutlinedButton.icon(onPressed: _upload, icon: const Icon(Icons.upload_rounded, size: 17), label: const Text('上传')),
            ]),
          ),
        SizedBox(
          height: 44,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
            children: [
              for (final c in _kindChips)
                Padding(
                  padding: const EdgeInsets.only(right: 7),
                  child: ChoiceChip(
                    label: Text(c.label, style: const TextStyle(fontSize: 11.5)),
                    selected: _kind == c.key,
                    onSelected: (_) => setState(() => _kind = c.key),
                    visualDensity: VisualDensity.compact,
                  ),
                ),
              if (widget.projectId != null)
                Padding(
                  padding: const EdgeInsets.only(left: 4),
                  child: TextButton.icon(onPressed: _upload, icon: const Icon(Icons.upload_rounded, size: 17), label: const Text('上传', style: TextStyle(fontSize: 12.5))),
                ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? GridView.count(
                  padding: const EdgeInsets.all(16),
                  crossAxisCount: 2,
                  mainAxisSpacing: 10,
                  crossAxisSpacing: 10,
                  childAspectRatio: 0.85,
                  children: List.generate(4, (_) => const SkeletonBox(height: 150, radius: 16)),
                )
              : _err.isNotEmpty
                  ? ErrorRetry(message: _err, onRetry: _load)
                  : _buildGrid(),
        ),
        if (_selectMode)
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
              child: Row(children: [
                Text('已选 ${_selected.length}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                const Spacer(),
                TextButton(onPressed: () => setState(() => _selectMode = false), child: const Text('退出多选')),
                FilledButton.icon(
                  onPressed: _busy || _selected.isEmpty ? null : _quoteSelected,
                  icon: const Icon(Icons.push_pin_rounded, size: 17),
                  label: const Text('引用到创作'),
                ),
              ]),
            ),
          ),
      ],
    );
    if (widget.embedded) return content;
    return Scaffold(
      appBar: AppBar(
        title: const Text('素材库'),
        actions: [
          IconButton(
            tooltip: '多选',
            onPressed: () => setState(() {
              _selectMode = !_selectMode;
              if (!_selectMode) _selected.clear();
            }),
            icon: Icon(_selectMode ? Icons.close_rounded : Icons.checklist_rounded),
          ),
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: content,
    );
  }

  Widget _buildGrid() {
    final media = ref.watch(mediaProvider);
    final visible = _visible;
    if (visible.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
          const SizedBox(height: 80),
          EmptyState(icon: Icons.collections_outlined, title: _items.isEmpty ? '素材库还是空的' : '没有该类型的素材', desc: '点「上传」添加角色 / 场景 / 道具 / 音频 / 图片 / 视频；工坊生成的结果会自动登记。'),
        ]),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: GridView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(14, 6, 14, 30),
        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 0.84),
        itemCount: visible.length,
        itemBuilder: (context, i) {
          final a = visible[i];
          final sel = _selected.contains(a.id);
          final headers = media?.headers ?? const <String, String>{};
          return GestureDetector(
            onTap: () {
              if (_selectMode) {
                setState(() => sel ? _selected.remove(a.id) : _selected.add(a.id));
              } else {
                context.push('/asset/${a.id}', extra: a);
              }
            },
            onLongPress: () => setState(() {
              _selectMode = true;
              _selected.add(a.id);
            }),
            child: Container(
              decoration: cardDecoration(radius: 14, borderColor: sel ? AppColors.primary : null),
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    child: Stack(fit: StackFit.expand, children: [
                      if (a.isAudio)
                        Container(color: AppColors.cardAlt, child: const Icon(Icons.audiotrack_rounded, color: AppColors.accent, size: 40))
                      else if (a.isVideo)
                        Container(
                          color: AppColors.cardAlt,
                          child: const Icon(Icons.play_circle_fill_rounded, color: AppColors.accent, size: 42),
                        )
                      else
                        AuthImage(
                          url: media?.asset(a.id) ?? '',
                          headers: headers,
                          memCacheWidth: 480,
                          cacheKey: authImageCacheKey(media?.origin ?? '', media?.asset(a.id) ?? ''),
                          tapToRetry: true,
                        ),
                      if (a.isVideo)
                        Positioned(
                          right: 6,
                          top: 6,
                          child: Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(6)), child: const Text('视频', style: TextStyle(fontSize: 10, color: Colors.white))),
                        ),
                      if (a.isAudio) Positioned(left: 6, bottom: 6, right: 6, child: MiniAudioPlayer(url: media?.asset(a.id) ?? '', headers: headers)),
                      if (_selectMode)
                        Positioned(
                          left: 6,
                          top: 6,
                          child: Icon(sel ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: sel ? AppColors.accent : Colors.white, size: 24),
                        ),
                    ]),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(9, 7, 9, 8),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(a.name.isEmpty ? '未命名' : a.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 2),
                      Text('${a.kindLabel}${a.exists ? '' : ' · 文件缺失'}', style: TextStyle(fontSize: 10.5, color: a.exists ? AppColors.muted : AppColors.danger)),
                    ]),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// 项目工作台「素材资产」分区：复用浏览器 + 项目快捷动作
class AssetsTab extends ConsumerStatefulWidget {
  final String pid;
  final List<ScriptItem> scripts;
  final Future<void> Function()? onChanged;
  const AssetsTab({super.key, required this.pid, this.scripts = const [], this.onChanged});

  @override
  ConsumerState<AssetsTab> createState() => _AssetsTabState();
}

class _AssetsTabState extends ConsumerState<AssetsTab> {
  final _refreshKey = GlobalKey<_AssetsBrowserPageState>();
  String _busy = '';

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _extract() async {
    if (_busy.isNotEmpty) return;
    if (widget.scripts.isEmpty) {
      _toast('请先到「剧本大纲」创建并保存剧本');
      return;
    }
    String sid = widget.scripts.first.id;
    final picked = await showAppSheet<String>(
      context,
      title: '选择从哪一集剧本提取资产清单',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < widget.scripts.length; i++)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text('第 ${i + 1} 集 · ${widget.scripts[i].title}', maxLines: 1, overflow: TextOverflow.ellipsis),
              onTap: () => Navigator.of(context).pop(widget.scripts[i].id),
            ),
        ],
      ),
    );
    if (picked == null || !mounted) return;
    sid = picked;
    setState(() => _busy = 'extract');
    try {
      final r = await ref.read(apiProvider)!.projectAssetsExtract(widget.pid, sid);
      _toast(r['task_id'] != null ? '已提交资产清单提取任务，稍后刷新查看' : '资产清单提取已完成');
      await widget.onChanged?.call();
      _refreshKey.currentState?._load();
    } catch (e) {
      _toast('提取失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _optimize() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'opt');
    try {
      final r = await ref.read(apiProvider)!.projectAssetsOptimize(widget.pid);
      _toast(r['task_id'] != null ? '已提交资产设定优化任务，稍后刷新查看' : '资产设定优化已完成');
      _refreshKey.currentState?._load();
    } catch (e) {
      _toast('优化失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 2, 14, 2),
          child: Row(children: [
            Expanded(child: OutlinedButton.icon(onPressed: _busy.isEmpty ? _extract : null, icon: _busy == 'extract' ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_fix_high_rounded, size: 16), label: const Text('从剧本提取资产', style: TextStyle(fontSize: 12.5)))),
            const SizedBox(width: 8),
            Expanded(child: OutlinedButton.icon(onPressed: _busy.isEmpty ? _optimize : null, icon: _busy == 'opt' ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_awesome_rounded, size: 16), label: const Text('优化资产设定', style: TextStyle(fontSize: 12.5)))),
          ]),
        ),
        Expanded(child: AssetsBrowserPage(key: _refreshKey, projectId: widget.pid, embedded: true)),
      ],
    );
  }
}

/// 资产详情页（/asset/:aid）
class AssetDetailPage extends ConsumerStatefulWidget {
  final String aid;
  final AssetItem? item;
  const AssetDetailPage({super.key, required this.aid, this.item});

  @override
  ConsumerState<AssetDetailPage> createState() => _AssetDetailPageState();
}

class _AssetDetailPageState extends ConsumerState<AssetDetailPage> {
  AssetItem? _asset;
  List<AssetItem> _variants = [];
  List<Map<String, dynamic>> _usageShots = [];
  List<dynamic> _evidence = [];
  String _masterDesc = '';
  int _usageTotal = 0;
  final _nameCtrl = TextEditingController();
  final _promptCtrl = TextEditingController();
  bool _loading = true;
  String _err = '';
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _asset = widget.item;
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _promptCtrl.dispose();
    super.dispose();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final ins = await api.assetInsight(widget.aid);
      final a = asMap(ins['asset']);
      final asset = AssetItem.fromJson({
        ...a,
        'category': a['category'] ?? _asset?.category ?? '',
        'exists': true,
      });
      _asset = asset;
      _variants = asMapList(ins['variants']).map((v) {
        return AssetItem.fromJson({
          ...v,
          'category': v['category'] ?? '',
          'exists': v['exists'] ?? true,
        });
      }).toList();
      final usage = asMap(ins['usage']);
      _usageShots = asMapList(usage['shots']);
      _usageTotal = asInt(usage['total']);
      _evidence = ins['evidence'] is List ? (ins['evidence'] as List) : const [];
      _masterDesc = asStr(ins['master_desc']);
      if (mounted) {
        _nameCtrl.text = asset.name;
        _promptCtrl.text = asset.prompt;
        setState(() {
          _loading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _save() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'save');
    try {
      await ref.read(apiProvider)!.assetPatch(widget.aid, {'name': _nameCtrl.text.trim(), 'prompt': _promptCtrl.text});
      _toast('已保存名称与设定');
      await _load();
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<PickedMedia?> _pickImageBytes() async {
    final act = await showAppSheet<String>(
      context,
      title: '选择图片',
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.photo_camera_outlined, color: AppColors.accent), title: const Text('拍照'), onTap: () => Navigator.pop(context, 'camera')),
        ListTile(leading: const Icon(Icons.photo_library_outlined, color: AppColors.accent), title: const Text('相册选图'), onTap: () => Navigator.pop(context, 'gallery')),
      ]),
    );
    if (act == null || !mounted) return null;
    if (act == 'camera') return pickImageCamera();
    final ls = await pickImagesFromGallery(limit: 1);
    return ls.isEmpty ? null : ls.first;
  }

  Future<void> _more() async {
    final a = _asset;
    if (a == null) return;
    final perms = ref.read(permissionsProvider);
    final act = await showAppSheet<String>(
      context,
      title: '更多操作',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (perms.canWrite) ...[
            ListTile(leading: const Icon(Icons.auto_awesome_motion_rounded, color: AppColors.accent), title: const Text('新建叙事变体'), onTap: () => Navigator.pop(context, 'variant')),
            if (_variants.isNotEmpty) ListTile(leading: const Icon(Icons.link_rounded, color: AppColors.accent), title: const Text('归入某个资产家族（关联变体）'), onTap: () => Navigator.pop(context, 'link')),
            ListTile(leading: const Icon(Icons.bookmark_add_outlined, color: AppColors.accent), title: const Text('生成原文依据与母版描述'), onTap: () => Navigator.pop(context, 'evidence')),
            ListTile(leading: const Icon(Icons.workspace_premium_outlined, color: AppColors.ok), title: const Text('采纳为同族母版'), onTap: () => Navigator.pop(context, 'adopt')),
            ListTile(leading: const Icon(Icons.image_outlined, color: AppColors.accent), title: const Text('替换图片文件'), onTap: () => Navigator.pop(context, 'replace')),
          ],
          if (_versions.isNotEmpty) ListTile(leading: const Icon(Icons.history_rounded, color: AppColors.accent), title: Text('切换历史图片版本（${_versions.length}）'), onTap: () => Navigator.pop(context, 'switch')),
          if (perms.canWrite) ...[
            ListTile(leading: const Icon(Icons.hide_image_outlined, color: AppColors.warn), title: const Text('清除图片（二次确认）'), onTap: () => Navigator.pop(context, 'clear')),
            ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除资产', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
          ],
        ],
      ),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      switch (act) {
        case 'variant':
          final row = await api.assetVariant(widget.aid);
          final nid = asStr(row['id']);
          _toast('已创建变体');
          if (nid.isNotEmpty && mounted) {
            await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AssetDetailPage(aid: nid)));
            _load();
          }
          break;
        case 'link':
          final master = await showAppSheet<String>(
            context,
            title: '选择主资产（变体将归入该家族）',
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ..._variants.where((v) => v.id != widget.aid).map((v) => ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(v.name.isEmpty ? v.id : v.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                      onTap: () => Navigator.of(context).pop(v.id),
                    )),
                ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.link_off_rounded, color: AppColors.muted), title: const Text('脱离家族，独立为主资产'), onTap: () => Navigator.of(context).pop('__none__')),
              ],
            ),
          );
          if (master == null) break;
          await api.assetLinkVariant(widget.aid, master == '__none__' ? '' : master);
          _toast('已更新资产家族关系');
          _load();
          break;
        case 'evidence':
          final r = await api.assetEvidence(widget.aid);
          _toast('已生成 ${asMapList(r['evidence'] ?? []).length} 条原文依据');
          _load();
          break;
        case 'adopt':
          await api.assetAdopt(widget.aid);
          _toast('已采纳为同族母版');
          _load();
          break;
        case 'replace':
          final p = await _pickImageBytes();
          if (p == null) break;
          await api.assetReplaceFile(widget.aid, p.bytes, p.name);
          _toast('已替换图片文件');
          _load();
          break;
        case 'switch':
          final target = await showAppSheet<String>(
            context,
            title: '切换历史图片版本',
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: _versions.map((v) {
                final path = asStr(v['path']);
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.image_rounded, color: AppColors.accent),
                  title: Text(asStr(v['model'], '历史版本'), maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text(path, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                  onTap: () => Navigator.of(context).pop(path),
                );
              }).toList(),
            ),
          );
          if (target == null || target.isEmpty) break;
          await api.assetSwitchVersion(widget.aid, target);
          _toast('已切换图片版本');
          _load();
          break;
        case 'clear':
          final ok = await showDialog<bool>(
            context: context,
            builder: (ctx) => AlertDialog(
              backgroundColor: AppColors.card,
              title: const Text('清除图片'),
              content: const Text('仅清空该资产卡的图片（保留名称 / 设定 / 提示词），之后可重新生成或上传。确定？'),
              actions: [
                TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
                FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('清除')),
              ],
            ),
          );
          if (ok != true) break;
          await api.assetClearImage(widget.aid);
          _toast('已清除图片');
          _load();
          break;
        case 'delete':
          final ok = await showDialog<bool>(
            context: context,
            builder: (ctx) => AlertDialog(
              backgroundColor: AppColors.card,
              title: const Text('删除资产'),
              content: const Text('删除资产记录不会删除磁盘上的源文件，但会从素材库与项目中移除。确定删除？'),
              actions: [
                TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
                FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
              ],
            ),
          );
          if (ok != true) break;
          await api.assetDelete(widget.aid);
          _toast('已删除资产');
          if (mounted) Navigator.of(context).pop();
          break;
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  List<Map<String, dynamic>> get _versions {
    final raw = _asset?.meta['versions'];
    if (raw is List) return asMapList(raw);
    return const [];
  }

  Future<void> _generateImage() async {
    final a = _asset;
    if (a == null || a.projectId.isEmpty || _busy.isNotEmpty) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('生成 / 重绘资产图'),
        content: Text('按当前资产设定为「${a.name}」提交一次图片生成（受项目方案画幅与预算保护约束）。确定？'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('提交生成')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = 'gen');
    try {
      final r = await ref.read(apiProvider)!.projectAssetGenerate(a.projectId, a.id);
      _toast(r['task_id'] != null ? '已提交生成任务，稍后刷新查看新图' : '已提交生成');
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (e is! ApiException || !e.isPaymentRequired) _toast('生成失败：$msg');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final perms = ref.watch(permissionsProvider);
    final a = _asset;
    final headers = media?.headers ?? const <String, String>{};
    return Scaffold(
      appBar: AppBar(
        title: Text(a == null ? '资产详情' : (a.name.isEmpty ? '资产详情' : a.name), maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(tooltip: '更多操作', onPressed: a == null ? null : _more, icon: const Icon(Icons.more_horiz_rounded)),
        ],
      ),
      body: _loading && a == null
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 220, radius: 16), SizedBox(height: 10), SkeletonBox(height: 140, radius: 16)])
          : _err.isNotEmpty && a == null
              ? ErrorRetry(message: _err, onRetry: _load)
              : a == null
                  ? const SizedBox()
                  : ListView(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 36),
                      children: [
                        Container(
                          decoration: cardDecoration(radius: AppColors.radiusLarge),
                          clipBehavior: Clip.antiAlias,
                          child: a.isAudio
                              ? Container(
                                  height: 120,
                                  color: AppColors.cardAlt,
                                  child: Center(child: MiniAudioPlayer(url: media?.asset(a.id) ?? '', headers: headers, compact: false)),
                                )
                              : a.isVideo
                                  ? VideoCard(url: media?.asset(a.id) ?? '', headers: headers, radius: 0)
                                  : AspectRatio(
                                      aspectRatio: 4 / 3,
                                      child: AuthImage(url: media?.asset(a.id) ?? '', headers: headers, fit: BoxFit.contain),
                                    ),
                        ),
                        const SizedBox(height: 10),
                        Wrap(spacing: 6, runSpacing: 6, children: [
                          _tag(a.kindLabel, AppColors.primary),
                          if (a.meta['layout'] != null) _tag(asStr(a.meta['layout']), AppColors.muted),
                          _tag(a.exists ? '文件正常' : '文件缺失', a.exists ? AppColors.ok : AppColors.danger),
                        ]),
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: cardDecoration(),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Text('名称与设定', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                              const SizedBox(height: 8),
                              TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: '名称')),
                              const SizedBox(height: 8),
                              TextField(controller: _promptCtrl, minLines: 3, maxLines: 8, decoration: const InputDecoration(labelText: '提示词 / 设定描述')),
                              const SizedBox(height: 10),
                              Wrap(spacing: 8, runSpacing: 8, children: [
                                FilledButton.icon(onPressed: _busy.isEmpty && perms.canWrite ? _save : null, icon: const Icon(Icons.save_rounded, size: 17), label: const Text('保存')),
                                if (a.projectId.isNotEmpty && perms.canWrite)
                                  OutlinedButton.icon(onPressed: _busy.isEmpty ? _generateImage : null, icon: const Icon(Icons.auto_awesome_rounded, size: 17), label: Text(_busy == 'gen' ? '提交中…' : '生成 / 重绘')),
                                OutlinedButton.icon(onPressed: _more, icon: const Icon(Icons.more_horiz_rounded, size: 17), label: const Text('变体 / 版本')),
                              ]),
                            ],
                          ),
                        ),
                        if (_masterDesc.isNotEmpty || _evidence.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: cardDecoration(),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text('原文依据与母版描述', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                if (_masterDesc.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_masterDesc, style: const TextStyle(fontSize: 12.5, height: 1.55))),
                                ..._evidence.take(6).map((e) => Padding(
                                      padding: const EdgeInsets.only(top: 6),
                                      child: Text(e is Map ? asStr(e['text'] ?? e['quote'] ?? e.toString()) : e.toString(), style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.45)),
                                    )),
                              ],
                            ),
                          ),
                        ],
                        if (_variants.length > 1) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: cardDecoration(),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('同族资产 / 变体（${_variants.length}）', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                const SizedBox(height: 4),
                                ..._variants.map((v) {
                                  final isCur = v.id == widget.aid;
                                  return ListTile(
                                    contentPadding: EdgeInsets.zero,
                                    dense: true,
                                    leading: Icon(v.id == widget.aid ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent, size: 18),
                                    title: Text('${v.name.isEmpty ? v.id : v.name}${isCur ? '（当前）' : ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                                    subtitle: Text(v.summary, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                                    onTap: isCur ? null : () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => AssetDetailPage(aid: v.id))),
                                  );
                                }),
                              ],
                            ),
                          ),
                        ],
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: cardDecoration(),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('引用情况（共 $_usageTotal 处）', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                              const SizedBox(height: 4),
                              if (_usageShots.isEmpty)
                                const Padding(padding: EdgeInsets.only(top: 4), child: Text('尚未被任何镜头/画布引用', style: TextStyle(fontSize: 12, color: AppColors.muted)))
                              else
                                ..._usageShots.take(20).map((u) => ListTile(
                                      contentPadding: EdgeInsets.zero,
                                      dense: true,
                                      leading: const Icon(Icons.movie_filter_outlined, size: 18, color: AppColors.accent),
                                      title: Text('#${asInt(u['idx']) + 1} ${asStr(u['title'], '镜头')}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                                      subtitle: Text((u['kinds'] is List ? (u['kinds'] as List).join('/') : ''), style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                                      trailing: const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                                      onTap: a.projectId.isEmpty ? null : () => context.push('/p/${a.projectId}/shot/${asStr(u['shot_id'])}'),
                                    )),
                            ],
                          ),
                        ),
                      ],
                    ),
    );
  }

  Widget _tag(String t, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(6)),
        child: Text(t, style: TextStyle(fontSize: 11, color: c, fontWeight: FontWeight.w600)),
      );
}
