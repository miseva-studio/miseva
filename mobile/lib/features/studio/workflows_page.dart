import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/request_builders.dart';
import '../shared/widgets.dart';
import '../shots/duration_selector.dart';
import 'media_pick.dart';
import 'studio_state.dart';

class WorkflowsPage extends ConsumerStatefulWidget {
  final bool initialRunnable;
  const WorkflowsPage({super.key, this.initialRunnable = false});

  @override
  ConsumerState<WorkflowsPage> createState() => _WorkflowsPageState();
}

class _WorkflowsPageState extends ConsumerState<WorkflowsPage> {
  List<WorkflowItem> _all = [];
  bool _loading = true;
  String _err = '';
  String _q = '';
  String _cat = '全部';
  late bool _onlyRunnable;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _onlyRunnable = widget.initialRunnable;
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final list = await api.workflows();
      if (!mounted) return;
      setState(() {
        _all = list;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  List<String> get _cats {
    final s = <String>{};
    for (final w in _all) {
      if (w.category.trim().isNotEmpty) s.add(w.category.trim());
    }
    return ['全部', ...s];
  }

  List<WorkflowItem> get _visible {
    final q = _q.trim().toLowerCase();
    return _all.where((w) {
      if (_onlyRunnable && !w.runnable) return false;
      if (_cat != '全部' && w.category.trim() != _cat) return false;
      if (q.isEmpty) return true;
      return w.name.toLowerCase().contains(q) || w.id.toLowerCase().contains(q) || w.description.toLowerCase().contains(q) || w.category.toLowerCase().contains(q);
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    final visible = _visible;
    final cats = _cats;
    return Scaffold(
      appBar: AppBar(
        title: Text(_loading ? '工作流库' : '工作流库（${_all.length} 套）'),
        actions: [IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded))],
      ),
      body: _loading
          ? GridView.count(
              padding: const EdgeInsets.all(16),
              crossAxisCount: 2,
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 0.95,
              children: List.generate(6, (_) => const SkeletonBox(height: 140, radius: 16)),
            )
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 6, 16, 4),
                      child: TextField(
                        onChanged: (v) {
                          _debounce?.cancel();
                          _debounce = Timer(const Duration(milliseconds: 250), () {
                            if (mounted) setState(() => _q = v);
                          });
                        },
                        decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: '搜索工作流名称 / 用途 / 分类'),
                      ),
                    ),
                    SizedBox(
                      height: 46,
                      child: ListView(
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                        children: [
                          for (final c in cats)
                            Padding(
                              padding: const EdgeInsets.only(right: 7),
                              child: ChoiceChip(
                                label: Text(c, style: const TextStyle(fontSize: 11.5)),
                                selected: _cat == c,
                                onSelected: (_) => setState(() => _cat = c),
                                visualDensity: VisualDensity.compact,
                              ),
                            ),
                          Padding(
                            padding: const EdgeInsets.only(left: 4),
                            child: FilterChip(
                              label: const Text('仅看可运行', style: TextStyle(fontSize: 11.5)),
                              selected: _onlyRunnable,
                              onSelected: (v) => setState(() => _onlyRunnable = v),
                              visualDensity: VisualDensity.compact,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: visible.isEmpty
                          ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [
                              SizedBox(height: 80),
                              EmptyState(icon: Icons.account_tree_outlined, title: '没有匹配的工作流', desc: '换个关键词 / 分类，或关闭「仅看可运行」。'),
                            ])
                          : RefreshIndicator(
                              onRefresh: _load,
                              child: GridView.builder(
                                physics: const AlwaysScrollableScrollPhysics(),
                                padding: const EdgeInsets.fromLTRB(14, 6, 14, 30),
                                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 0.88),
                                itemCount: visible.length,
                                itemBuilder: (context, i) {
                                  final w = visible[i];
                                  return Material(
                                    color: Colors.transparent,
                                    child: InkWell(
                                      borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                                      onTap: () => context.push('/studio/workflows/${Uri.encodeComponent(w.id)}', extra: w),
                                      child: Container(
                                        padding: const EdgeInsets.all(12),
                                        decoration: cardDecoration(),
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Row(children: [
                                              Container(
                                                width: 32,
                                                height: 32,
                                                decoration: BoxDecoration(color: (w.runnable ? AppColors.accent : AppColors.muted).withValues(alpha: 0.14), borderRadius: BorderRadius.circular(9)),
                                                child: Icon(w.isVideo ? Icons.movie_filter_rounded : (w.use == 'image' ? Icons.image_rounded : Icons.auto_fix_high_rounded), size: 17, color: w.runnable ? AppColors.accent : AppColors.muted),
                                              ),
                                              const Spacer(),
                                              Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                decoration: BoxDecoration(color: (w.runnable ? AppColors.ok : AppColors.muted).withValues(alpha: 0.14), borderRadius: BorderRadius.circular(5)),
                                                child: Text(w.runnable ? '可运行' : '缺组件', style: TextStyle(fontSize: 10, color: w.runnable ? AppColors.ok : AppColors.muted, fontWeight: FontWeight.w600)),
                                              ),
                                            ]),
                                            const SizedBox(height: 8),
                                            Text(w.name.isEmpty ? w.id : w.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, height: 1.3)),
                                            const SizedBox(height: 4),
                                            Expanded(child: Text(w.description.isNotEmpty ? w.description : w.id, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, color: AppColors.muted, height: 1.4))),
                                            const SizedBox(height: 6),
                                            Wrap(spacing: 5, runSpacing: 4, children: [
                                              _tag(w.useLabel, AppColors.primary),
                                              if (w.category.isNotEmpty) _tag(w.category, AppColors.muted),
                                              if (w.nodeCount > 0) _tag('${w.nodeCount} 节点', AppColors.muted),
                                              if (w.hasDurationRange) _tag('${w.durationMin > 0 ? w.durationMin : 5}-${w.durationMax > 0 ? w.durationMax : 15}s', AppColors.accent),
                                            ]),
                                          ],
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
        padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1.5),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(5)),
        child: Text(t, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 9.5, color: c, fontWeight: FontWeight.w600)),
      );
}

class WorkflowDetailPage extends ConsumerStatefulWidget {
  final String wid;
  final WorkflowItem? wf;
  const WorkflowDetailPage({super.key, required this.wid, this.wf});

  @override
  ConsumerState<WorkflowDetailPage> createState() => _WorkflowDetailPageState();
}

class _WorkflowDetailPageState extends ConsumerState<WorkflowDetailPage> {
  WorkflowItem? _wf;
  final _promptCtrl = TextEditingController();
  final _negCtrl = TextEditingController();
  late List<String?> _imgSlots;
  late List<String?> _audSlots;
  late List<String?> _vidSlots;
  String _aspect = '';
  int _duration = 10;
  bool _loading = true;
  String _err = '';
  bool _busy = false;
  TaskItem? _task;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _wf = widget.wf;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final seed = ref.read(studioPrefsProvider.notifier).takePromptSeed();
      if (seed.isNotEmpty && _promptCtrl.text.trim().isEmpty) _promptCtrl.text = seed;
      final quoted = ref.read(studioPrefsProvider.notifier).takeQuoted();
      if (quoted.isNotEmpty && _imgSlots.isNotEmpty) {
        var i = 0;
        for (final a in quoted.where((e) => e.isImage)) {
          if (i >= _imgSlots.length) break;
          if (_imgSlots[i] == null && a.mediaPath.isNotEmpty) {
            _imgSlots[i] = a.mediaPath;
            i++;
          }
        }
        if (mounted) setState(() {});
      }
    });
    _init();
  }

  @override
  void dispose() {
    _poll?.cancel();
    _promptCtrl.dispose();
    _negCtrl.dispose();
    super.dispose();
  }

  Future<void> _init() async {
    try {
      var wf = _wf;
      if (wf == null) {
        final list = await ref.read(apiProvider)!.workflows();
        for (final w in list) {
          if (w.id == widget.wid) wf = w;
        }
      }
      if (wf == null) throw const ApiException(404, '工作流不存在');
      if (!mounted) return;
      setState(() {
        _wf = wf;
        _imgSlots = List<String?>.filled(wf!.requiredImages, null);
        _audSlots = List<String?>.filled(wf.requiredAudios, null);
        _vidSlots = List<String?>.filled(wf.requiredVideos, null);
        _aspect = wf.aspects.isNotEmpty ? wf.aspects.first : '';
        final r = DurationRange.forWorkflow(wf);
        _duration = r.clampValue(wf.defaultSeconds > 0 ? wf.defaultSeconds : 10);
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

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  int get _imgCount => _imgSlots.where((e) => e != null && e.isNotEmpty).length;
  int get _audCount => _audSlots.where((e) => e != null && e.isNotEmpty).length;
  int get _vidCount => _vidSlots.where((e) => e != null && e.isNotEmpty).length;

  Future<void> _pickSlot(List<String?> slots, int idx, String kind) async {
    final act = await showAppSheet<String>(
      context,
      title: kind == 'image' ? '添加参考图' : (kind == 'audio' ? '添加参考音频' : '添加参考视频'),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        if (kind == 'image') ...[
          ListTile(leading: const Icon(Icons.photo_camera_outlined, color: AppColors.accent), title: const Text('拍照'), onTap: () => Navigator.pop(context, 'camera')),
          ListTile(leading: const Icon(Icons.photo_library_outlined, color: AppColors.accent), title: const Text('相册选图'), onTap: () => Navigator.pop(context, 'gallery')),
        ] else
          ListTile(leading: const Icon(Icons.folder_open_rounded, color: AppColors.accent), title: Text(kind == 'audio' ? '选择音频文件' : '选择视频文件'), onTap: () => Navigator.pop(context, 'file')),
      ]),
    );
    if (act == null || !mounted) return;
    try {
      PickedMedia? p;
      if (act == 'camera') {
        p = await pickImageCamera();
      } else if (act == 'gallery') {
        final ls = await pickImagesFromGallery(limit: 1);
        if (ls.isNotEmpty) p = ls.first;
      } else if (act == 'file') {
        p = await pickAnyFile(exts: kind == 'audio' ? ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac'] : ['mp4', 'webm', 'mov', 'mkv']);
      }
      if (p == null || !mounted) return;
      final r = await ref.read(apiProvider)!.videoStudioUpload(p.bytes, p.name, kind: kind);
      final url = asStr(r['url']);
      if (url.isNotEmpty && mounted) setState(() => slots[idx] = url);
    } catch (e) {
      _toast('上传失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _submit() async {
    if (_busy) return;
    final wf = _wf;
    if (wf == null) return;
    if (!wf.runnable) {
      _toast('该工作流缺少节点 / 模型，暂不可运行');
      return;
    }
    final range = DurationRange.forWorkflow(wf);
    final needDuration = wf.isVideo || wf.hasDurationRange;
    if (needDuration && range.empty) {
      _toast('该工作流不支持 5–15 秒成片，请更换工作流');
      return;
    }
    final chk = checkWorkflowRequirements(wf, images: _imgCount, audios: _audCount, videos: _vidCount, hasPrompt: _promptCtrl.text.trim().isNotEmpty);
    if (!chk.ok) {
      _toast(chk.message);
      return;
    }
    setState(() => _busy = true);
    try {
      final body = buildWorkflowRunBody(
        prompt: _promptCtrl.text.trim(),
        images: _imgSlots.whereType<String>().toList(),
        audios: _audSlots.whereType<String>().toList(),
        videos: _vidSlots.whereType<String>().toList(),
        negative: _negCtrl.text,
        aspect: _aspect,
        seconds: needDuration ? range.clampValue(_duration) : null,
        projectId: ref.read(studioPrefsProvider).projectId,
      );
      final r = await ref.read(apiProvider)!.runWorkflow(wf.id, body);
      final tid = asStr(r['task_id']);
      _toast('已提交工作流任务');
      _startPoll(tid);
    } catch (e) {
      _toast('提交失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _startPoll(String tid) {
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 2), (_) async {
      final api = ref.read(apiProvider);
      if (api == null) return;
      try {
        final list = await api.tasks(projectId: ref.read(studioPrefsProvider).projectId);
        final hit = list.where((t) => t.id == tid);
        if (!mounted) return;
        setState(() => _task = hit.isEmpty ? _task : hit.first);
        if (_task != null && !_task!.isRunning) {
          _poll?.cancel();
          _poll = null;
        }
      } catch (_) {}
    });
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final wf = _wf;
    final range = wf == null ? const DurationRange(min: 5, max: 15) : DurationRange.forWorkflow(wf);
    final needDuration = wf != null && (wf.isVideo || wf.hasDurationRange);
    return Scaffold(
      appBar: AppBar(title: Text(wf == null ? '工作流' : (wf.name.isEmpty ? wf.id : wf.name), maxLines: 1, overflow: TextOverflow.ellipsis)),
      bottomNavigationBar: BottomPrimaryBar(
        label: wf == null || !wf.runnable ? '不可运行' : (needDuration && range.empty ? '该工作流不支持 5–15 秒成片，请更换工作流' : '运行工作流'),
        loading: _busy,
        onPressed: _loading || wf == null || !wf.runnable || (needDuration && range.empty) ? null : _submit,
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 90, radius: 16), SizedBox(height: 10), SkeletonBox(height: 150, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _init)
              : wf == null
                  ? const SizedBox()
                  : ListView(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 30),
                      children: [
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: cardDecoration(),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(wf.id, style: const TextStyle(fontSize: 11.5, color: AppColors.muted, fontFamily: 'monospace')),
                              const SizedBox(height: 6),
                              Text(wf.description.isNotEmpty ? wf.description : '（无描述）', style: const TextStyle(fontSize: 13, height: 1.55)),
                              const SizedBox(height: 8),
                              Wrap(spacing: 6, runSpacing: 4, children: [
                                _tag(wf.runnable ? '可运行' : '缺组件', wf.runnable ? AppColors.ok : AppColors.muted),
                                _tag(wf.useLabel, AppColors.primary),
                                if (wf.category.isNotEmpty) _tag(wf.category, AppColors.muted),
                                if (wf.nodeCount > 0) _tag('${wf.nodeCount} 节点', AppColors.muted),
                                if (wf.source.isNotEmpty) _tag(wf.source, AppColors.muted),
                                if (wf.aspects.isNotEmpty) _tag('画幅 ${wf.aspects.join('/')}', AppColors.accent),
                              ]),
                            ],
                          ),
                        ),
                        if (!wf.runnable) ...[
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: cardDecoration(borderColor: AppColors.warn.withValues(alpha: 0.4)),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                const Row(children: [Icon(Icons.warning_amber_rounded, color: AppColors.warn, size: 18), SizedBox(width: 6), Text('缺失节点 / 模型', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.warn))]),
                                const SizedBox(height: 8),
                                ...[
                                  for (final n in wf.missingNodes) '缺失节点：$n',
                                  for (final m in wf.missingModels) '缺失模型：$m',
                                ].map((l) => Padding(padding: const EdgeInsets.only(bottom: 5), child: Text(l, style: const TextStyle(fontSize: 12, height: 1.45)))),
                                const SizedBox(height: 6),
                                OutlinedButton.icon(
                                  onPressed: () async {
                                    final lines = [for (final n in wf.missingNodes) '缺失节点：$n', for (final m in wf.missingModels) '缺失模型：$m'];
                                    await Clipboard.setData(ClipboardData(text: lines.join('\n')));
                                    _toast('缺失清单已复制');
                                  },
                                  icon: const Icon(Icons.copy_rounded, size: 17),
                                  label: const Text('复制缺失清单'),
                                ),
                              ],
                            ),
                          ),
                        ],
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: cardDecoration(),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Text('提示词', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
                              const SizedBox(height: 6),
                              TextField(controller: _promptCtrl, minLines: 3, maxLines: 8, decoration: const InputDecoration(hintText: '输入提示词…')),
                              if (wf.use != 'video') ...[
                                const SizedBox(height: 8),
                                TextField(controller: _negCtrl, minLines: 1, maxLines: 3, decoration: const InputDecoration(hintText: '负面提示词（可选）')),
                              ],
                              if (wf.aspects.isNotEmpty) ...[
                                const SizedBox(height: 12),
                                const Text('画幅', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                                const SizedBox(height: 6),
                                Wrap(spacing: 8, runSpacing: 6, children: [for (final a in wf.aspects) ChoiceChip(label: Text(a), selected: _aspect == a, onSelected: (_) => setState(() => _aspect = a))]),
                              ],
                              if (needDuration) ...[
                                const SizedBox(height: 12),
                                DurationSelector(range: range, initial: _duration, onChanged: (v) => setState(() => _duration = v)),
                              ],
                            ],
                          ),
                        ),
                        if (_imgSlots.isNotEmpty) ...[const SizedBox(height: 12), _slots('参考图（必填 $_imgCount/${_imgSlots.length}）', _imgSlots, 'image', media)],
                        if (_audSlots.isNotEmpty) ...[const SizedBox(height: 12), _slots('参考音频（必填 $_audCount/${_audSlots.length}）', _audSlots, 'audio', media)],
                        if (_vidSlots.isNotEmpty) ...[const SizedBox(height: 12), _slots('参考视频（必填 $_vidCount/${_vidSlots.length}）', _vidSlots, 'video', media)],
                        if (_task != null) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: cardDecoration(),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                Row(children: [
                                  Icon(_task!.isDone ? Icons.check_circle_outline_rounded : (_task!.isFailed ? Icons.error_outline_rounded : Icons.hourglass_top_rounded), size: 18, color: _task!.isDone ? AppColors.ok : (_task!.isFailed ? AppColors.danger : AppColors.accent)),
                                  const SizedBox(width: 8),
                                  Expanded(child: Text(_task!.isDone ? '运行完成' : (_task!.isFailed ? '运行失败' : '运行中 ${_task!.progress}%'), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700))),
                                  TextButton(onPressed: () => context.push('/tasks'), child: const Text('任务中心')),
                                ]),
                                if (_task!.isRunning)
                                  ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: _task!.progress <= 0 ? null : (_task!.progress / 100).clamp(0.0, 1.0), minHeight: 5, backgroundColor: AppColors.cardAlt)),
                                if (_task!.isFailed && _task!.error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_task!.error, style: const TextStyle(fontSize: 12, color: AppColors.danger, height: 1.45))),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
    );
  }

  Widget _tag(String t, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(5)),
        child: Text(t, style: TextStyle(fontSize: 10.5, color: c, fontWeight: FontWeight.w600)),
      );

  Widget _slots(String title, List<String?> slots, String kind, dynamic media) {
    final headers = media?.headers as Map<String, String>? ?? const <String, String>{};
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          SizedBox(
            height: 92,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: slots.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, i) {
                final v = slots[i];
                final filled = v != null && v.isNotEmpty;
                return GestureDetector(
                  onTap: () => filled ? setState(() => slots[i] = null) : _pickSlot(slots, i, kind),
                  child: Container(
                    width: 100,
                    decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(10), border: Border.all(color: filled ? AppColors.accent : AppColors.border)),
                    clipBehavior: Clip.antiAlias,
                    child: filled
                        ? Stack(fit: StackFit.expand, children: [
                            if (kind == 'image') AuthImage(url: media?.resolve(v) ?? '', headers: headers),
                            if (kind == 'audio') const Center(child: Icon(Icons.audiotrack_rounded, color: AppColors.accent, size: 32)),
                            if (kind == 'video') const Center(child: Icon(Icons.videocam_rounded, color: AppColors.accent, size: 32)),
                            Positioned(right: 2, top: 2, child: Container(padding: const EdgeInsets.all(2), decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle), child: const Icon(Icons.close_rounded, size: 14, color: Colors.white))),
                          ])
                        : Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                            const Icon(Icons.add_rounded, color: AppColors.muted),
                            Text('${kind == 'image' ? '参考图' : (kind == 'audio' ? '音频' : '视频')} ${i + 1}', style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
                          ]),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
