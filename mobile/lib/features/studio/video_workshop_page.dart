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

/// 视频工坊：本机方案（video-studio）与云端 API 双渠道
class VideoWorkshopPage extends ConsumerStatefulWidget {
  const VideoWorkshopPage({super.key});

  @override
  ConsumerState<VideoWorkshopPage> createState() => _VideoWorkshopPageState();
}

class _VideoWorkshopPageState extends ConsumerState<VideoWorkshopPage> {
  int _tab = 0;
  VideoStudioCatalog? _cat;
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
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final c = await api.videoStudioCatalog();
      if (!mounted) return;
      setState(() {
        _cat = c;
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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('视频工坊'),
        actions: [IconButton(tooltip: '刷新', onPressed: _tab == 0 ? _load : null, icon: const Icon(Icons.refresh_rounded))],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
            child: SegmentedButton<int>(
              segments: const [
                ButtonSegment(value: 0, label: Text('本机方案'), icon: Icon(Icons.memory_rounded, size: 16)),
                ButtonSegment(value: 1, label: Text('云端 API'), icon: Icon(Icons.cloud_outlined, size: 16)),
              ],
              selected: {_tab},
              onSelectionChanged: (s) => setState(() => _tab = s.first),
            ),
          ),
          Expanded(child: _tab == 0 ? _buildLocal() : const CloudVideoForm()),
        ],
      ),
    );
  }

  Widget _buildLocal() {
    if (_loading) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: const [
          Text('正在加载视频方案…', style: TextStyle(fontSize: 12.5, color: AppColors.muted)),
          SizedBox(height: 10),
          SkeletonBox(height: 96, radius: 16),
          SizedBox(height: 10),
          SkeletonBox(height: 96, radius: 16),
          SizedBox(height: 10),
          SkeletonBox(height: 96, radius: 16),
        ],
      );
    }
    if (_err.isNotEmpty) return ErrorRetry(message: _err, onRetry: _load);
    final list = _cat?.workflows ?? const <VideoStudioItem>[];
    if (list.isEmpty) return const EmptyState(icon: Icons.movie_creation_outlined, title: '暂无本机视频方案', desc: '请检查 ComfyUI 工作流目录是否完整。');
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 30),
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text('共 ${list.length} 套本机视频方案 · 时长统一限制 5–15 秒（与方案区间取交集）', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
          ),
          ...list.map((it) {
            final wf = it.wf;
            final r = DurationRange.forWorkflow(wf);
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Material(
                color: Colors.transparent,
                child: InkWell(
                  borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                  onTap: () {
                    if (!wf.runnable) {
                      showAppSheet<void>(
                        context,
                        title: '${wf.name.isEmpty ? wf.id : wf.name} · 暂不可运行',
                        child: _MissingList(wf: wf),
                      );
                      return;
                    }
                    context.push('/studio/video/run/${Uri.encodeComponent(wf.id)}', extra: it);
                  },
                  child: Container(
                    padding: const EdgeInsets.all(13),
                    decoration: cardDecoration(),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(children: [
                          Container(
                            width: 38,
                            height: 38,
                            decoration: BoxDecoration(color: (wf.runnable ? AppColors.accent : AppColors.muted).withValues(alpha: 0.14), borderRadius: BorderRadius.circular(11)),
                            child: Icon(wf.runnable ? Icons.movie_filter_rounded : Icons.warning_amber_rounded, color: wf.runnable ? AppColors.accent : AppColors.muted, size: 20),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(wf.name.isEmpty ? wf.id : wf.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                              const SizedBox(height: 2),
                              Text(wf.description.isNotEmpty ? wf.description : (it.modeLabel.isNotEmpty ? it.modeLabel : wf.category), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4)),
                            ]),
                          ),
                          const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                        ]),
                        const SizedBox(height: 8),
                        Wrap(spacing: 6, runSpacing: 4, children: [
                          _chip(wf.runnable ? '可运行' : '缺组件', wf.runnable ? AppColors.ok : AppColors.muted),
                          if (wf.aspects.isNotEmpty) _chip('画幅 ${wf.aspects.join('/')}', AppColors.primary),
                          if (wf.hasDurationRange) _chip('时长 ${wf.durationMin > 0 ? wf.durationMin : 5}-${wf.durationMax > 0 ? wf.durationMax : 15}s', AppColors.muted),
                          if (r.empty) _chip('与 5–15s 无交集', AppColors.warn),
                          if (it.slotImages > 0) _chip('需参考图 ${it.slotImages}', AppColors.accent),
                          if (it.slotAudios > 0) _chip('参考音频 ${it.slotAudios}', AppColors.muted),
                          if (it.slotVideos > 0) _chip('参考视频 ${it.slotVideos}', AppColors.muted),
                        ]),
                      ],
                    ),
                  ),
                ),
              ),
            );
          }),
        ],
      ),
    );
  }

  Widget _chip(String t, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(5)),
        child: Text(t, style: TextStyle(fontSize: 10.5, color: c, fontWeight: FontWeight.w600)),
      );
}

class _MissingList extends StatelessWidget {
  final WorkflowItem wf;
  const _MissingList({required this.wf});

  @override
  Widget build(BuildContext context) {
    final lines = <String>[
      for (final n in wf.missingNodes) '缺失节点：$n',
      for (final m in wf.missingModels) '缺失模型：$m',
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (lines.isEmpty) const Text('该工作流暂不可运行（缺少节点或模型）', style: TextStyle(color: AppColors.muted)),
        ...lines.map((l) => Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(l, style: const TextStyle(fontSize: 12.5, height: 1.45)))),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () async {
            await Clipboard.setData(ClipboardData(text: lines.join('\n')));
            if (context.mounted) {
              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('缺失清单已复制')));
            }
          },
          icon: const Icon(Icons.copy_rounded, size: 17),
          label: const Text('复制缺失清单'),
        ),
      ],
    );
  }
}

/// 本机视频方案运行表单
class VideoStudioRunPage extends ConsumerStatefulWidget {
  final String wid;
  final VideoStudioItem? item;
  const VideoStudioRunPage({super.key, required this.wid, this.item});

  @override
  ConsumerState<VideoStudioRunPage> createState() => _VideoStudioRunPageState();
}

class _VideoStudioRunPageState extends ConsumerState<VideoStudioRunPage> {
  VideoStudioItem? _item;
  final _promptCtrl = TextEditingController();
  late List<String?> _imgSlots;
  late List<String?> _audSlots;
  late List<String?> _vidSlots;
  String _ratio = '16:9';
  String _resolution = '480p';
  int _duration = 10;
  bool _loading = true;
  String _err = '';
  bool _busy = false;
  String _toolBusy = '';
  TaskItem? _task;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _item = widget.item;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final seed = ref.read(studioPrefsProvider.notifier).takePromptSeed();
      if (seed.isNotEmpty && _promptCtrl.text.trim().isEmpty) _promptCtrl.text = seed;
      final quoted = ref.read(studioPrefsProvider.notifier).takeQuoted();
      final slots = _imgSlots;
      var i = 0;
      for (final a in quoted.where((e) => e.isImage)) {
        if (i >= slots.length) break;
        if (slots[i] == null && a.mediaPath.isNotEmpty) {
          slots[i] = a.mediaPath;
          i++;
        }
      }
      if (mounted) setState(() {});
    });
    _init();
  }

  @override
  void dispose() {
    _poll?.cancel();
    _promptCtrl.dispose();
    super.dispose();
  }

  Future<void> _init() async {
    try {
      var it = _item;
      if (it == null) {
        final cat = await ref.read(apiProvider)!.videoStudioCatalog();
        for (final x in cat.workflows) {
          if (x.wf.id == widget.wid) it = x;
        }
      }
      if (it == null) throw const ApiException(404, '工作流不存在');
      if (!mounted) return;
      setState(() {
        _item = it;
        _imgSlots = List<String?>.filled(it!.slotImages, null);
        _audSlots = List<String?>.filled(it.slotAudios, null);
        _vidSlots = List<String?>.filled(it.slotVideos, null);
        _ratio = it.wf.aspects.isNotEmpty ? it.wf.aspects.first : '16:9';
        final resKeys = it.resolution.keys.map((e) => e.toString()).toList();
        _resolution = resKeys.isNotEmpty ? (resKeys.contains('480p') ? '480p' : resKeys.first) : '480p';
        final r = DurationRange.forWorkflow(it.wf);
        _duration = r.clampValue(it.durationDefault > 0 ? it.durationDefault : (it.wf.defaultSeconds > 0 ? it.wf.defaultSeconds : 10));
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
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (kind == 'image') ...[
            ListTile(leading: const Icon(Icons.photo_camera_outlined, color: AppColors.accent), title: const Text('拍照'), onTap: () => Navigator.pop(context, 'camera')),
            ListTile(leading: const Icon(Icons.photo_library_outlined, color: AppColors.accent), title: const Text('相册选图'), onTap: () => Navigator.pop(context, 'gallery')),
          ] else
            ListTile(leading: const Icon(Icons.folder_open_rounded, color: AppColors.accent), title: Text(kind == 'audio' ? '选择音频文件' : '选择视频文件'), onTap: () => Navigator.pop(context, 'file')),
          ListTile(leading: const Icon(Icons.collections_bookmark_outlined, color: AppColors.accent), title: const Text('从素材库选择'), onTap: () => Navigator.pop(context, 'assets')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      if (act == 'assets') {
        final pid = ref.read(studioPrefsProvider).projectId;
        final all = await api.assetsList(projectId: pid);
        final list = all.where((a) => kind == 'image' ? a.isImage : (kind == 'audio' ? a.isAudio : a.isVideo)).where((a) => a.mediaPath.isNotEmpty).toList();
        if (!mounted) return;
        final picked = await showAppSheet<String>(
          context,
          title: '从素材库选择',
          child: list.isEmpty
              ? const Text('素材库暂无匹配素材', style: TextStyle(color: AppColors.muted))
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  children: list.take(80).map((it) => ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: const Icon(Icons.style_rounded, color: AppColors.accent),
                        title: Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text(it.summary, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                        onTap: () => Navigator.of(context).pop(it.mediaPath),
                      )).toList(),
                ),
        );
        if (picked != null && mounted) {
          setState(() => slots[idx] = picked);
        }
        return;
      }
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
      final r = await api.videoStudioUpload(p.bytes, p.name, kind: kind);
      final url = asStr(r['url']);
      if (url.isNotEmpty && mounted) setState(() => slots[idx] = url);
    } catch (e) {
      _toast('上传失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _tool(String mode) async {
    if (_toolBusy.isNotEmpty) return;
    final it = _item;
    if (it == null) return;
    if (_promptCtrl.text.trim().isEmpty) {
      _toast('请先填写提示词');
      return;
    }
    setState(() => _toolBusy = mode);
    final api = ref.read(apiProvider)!;
    try {
      final body = {
        'prompt': _promptCtrl.text.trim(),
        'workflowId': it.wf.id,
        'counts': {'images': _imgCount, 'audios': _audCount, 'videos': _vidCount},
        'params': {'ratio': _ratio, 'duration': _duration},
        if (mode == 'fix') 'mode': 'fix',
      };
      if (mode == 'check') {
        final r = await api.videoStudioPromptCheck(body);
        final issues = asMapList(r['issues']);
        if (!mounted) return;
        await showAppSheet<void>(
          context,
          title: '提示词检查 · ${asBool(r['ok']) ? '通过' : '发现问题'}',
          child: issues.isEmpty
              ? const Text('没有发现问题', style: TextStyle(color: AppColors.muted))
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: issues.map((x) {
                    final lv = asStr(x['level'], 'info');
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Icon(lv == 'error' ? Icons.error_outline_rounded : Icons.info_outline_rounded, size: 16, color: lv == 'error' ? AppColors.danger : AppColors.warn),
                        const SizedBox(width: 6),
                        Expanded(child: Text(asStr(x['message'] ?? x['text'] ?? x['label'] ?? x.toString()), style: const TextStyle(fontSize: 12.5, height: 1.45))),
                      ]),
                    );
                  }).toList(),
                ),
        );
      } else if (mode == 'fix') {
        final r = await api.videoStudioPromptFix(body);
        final out = asStr(r['prompt']);
        if (!mounted) return;
        final use = await showAppSheet<bool>(
          context,
          title: 'AI 修复 / 优化结果',
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(padding: const EdgeInsets.all(10), decoration: cardDecoration(), child: SelectableText(out.isEmpty ? '（空）' : out, style: const TextStyle(fontSize: 12, height: 1.5))),
              const SizedBox(height: 10),
              FilledButton(onPressed: out.isEmpty ? null : () => Navigator.of(context).pop(true), child: const Text('应用到提示词')),
            ],
          ),
        );
        if (use == true && out.isNotEmpty && mounted) setState(() => _promptCtrl.text = out);
      } else {
        final r = await api.videoStudioPromptTranslate(body);
        final cn = asStr(r['prompt_cn']);
        if (!mounted) return;
        await showAppSheet<void>(
          context,
          title: '中文对照',
          child: Container(padding: const EdgeInsets.all(10), decoration: cardDecoration(), child: SelectableText(cn.isEmpty ? '（无结果）' : cn, style: const TextStyle(fontSize: 12.5, height: 1.55))),
        );
      }
    } catch (e) {
      _toast('${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _toolBusy = '');
    }
  }

  Future<void> _submit() async {
    if (_busy) return;
    final it = _item;
    if (it == null) return;
    if (!it.wf.runnable) {
      _toast('该方案缺少节点 / 模型，暂不可运行');
      return;
    }
    final r = videoDurationRange(it.wf);
    if (r.empty) {
      _toast(r.emptyHint);
      return;
    }
    final chk = checkWorkflowRequirements(it.wf, images: _imgCount, audios: _audCount, videos: _vidCount, hasPrompt: _promptCtrl.text.trim().isNotEmpty);
    if (!chk.ok) {
      _toast(chk.message);
      return;
    }
    setState(() => _busy = true);
    try {
      final body = buildVideoStudioRunBody(
        workflowId: it.wf.id,
        prompt: _promptCtrl.text.trim(),
        duration: r.clampValue(_duration),
        ratio: _ratio,
        resolution: _resolution,
        images: _imgSlots.whereType<String>().toList(),
        audios: _audSlots.whereType<String>().toList(),
        videos: _vidSlots.whereType<String>().toList(),
      );
      final res = await ref.read(apiProvider)!.runWorkflow(it.wf.id, body);
      final tid = asStr(res['task_id']);
      _toast('已提交到本机生成队列');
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
    final it = _item;
    final wf = it?.wf;
    final range = wf == null ? const DurationRange(min: 5, max: 15) : videoDurationRange(wf);
    final resKeys = it == null ? const <String>[] : it.resolution.keys.map((e) => e.toString()).toList();
    final resolutions = resKeys.isNotEmpty ? resKeys : const ['480p', '720p', '1080p'];
    return Scaffold(
      appBar: AppBar(title: Text(wf == null ? '视频方案' : (wf.name.isEmpty ? wf.id : wf.name), maxLines: 1, overflow: TextOverflow.ellipsis)),
      bottomNavigationBar: BottomPrimaryBar(
        label: range.empty ? '该工作流不支持 5–15 秒成片，请更换工作流' : (wf != null && !wf.runnable ? '缺组件，暂不可运行' : '提交生成'),
        loading: _busy,
        onPressed: _loading || range.empty || (wf != null && !wf.runnable) ? null : _submit,
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 140, radius: 16), SizedBox(height: 10), SkeletonBox(height: 120, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _init)
              : it == null
                  ? const SizedBox()
                  : ListView(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 30),
                      children: [
                        if (!wf!.runnable) Container(padding: const EdgeInsets.all(12), margin: const EdgeInsets.only(bottom: 10), decoration: cardDecoration(), child: _MissingList(wf: wf)),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: cardDecoration(),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(children: [
                                const Text('提示词', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                const Spacer(),
                                TextButton(onPressed: _toolBusy.isEmpty ? () => _tool('check') : null, child: Text(_toolBusy == 'check' ? '检查中…' : '检查')),
                                TextButton(onPressed: _toolBusy.isEmpty ? () => _tool('fix') : null, child: Text(_toolBusy == 'fix' ? '修复中…' : '修复/优化')),
                                TextButton(onPressed: _toolBusy.isEmpty ? () => _tool('translate') : null, child: Text(_toolBusy == 'translate' ? '翻译中…' : '中文对照')),
                              ]),
                              TextField(controller: _promptCtrl, minLines: 4, maxLines: 8, decoration: const InputDecoration(hintText: '视频画面提示词（可留空如果参考素材必填已满足）')),
                              if (wf.description.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(wf.description, style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.45))),
                            ],
                          ),
                        ),
                        if (_imgSlots.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          _slotSection('参考图（${_imgCount}/${_imgSlots.length}）', _imgSlots, 'image', media),
                        ],
                        if (_audSlots.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          _slotSection('参考音频（${_audCount}/${_audSlots.length}）', _audSlots, 'audio', media),
                        ],
                        if (_vidSlots.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          _slotSection('参考视频（${_vidCount}/${_vidSlots.length}）', _vidSlots, 'video', media),
                        ],
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: cardDecoration(),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              if (wf.aspects.isNotEmpty) ...[
                                const Text('画幅', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                                const SizedBox(height: 6),
                                Wrap(spacing: 8, children: [for (final a in wf.aspects) ChoiceChip(label: Text(a), selected: _ratio == a, onSelected: (_) => setState(() => _ratio = a))]),
                                const SizedBox(height: 10),
                              ],
                              const Text('清晰度', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                              const SizedBox(height: 6),
                              Wrap(spacing: 8, children: [for (final r in resolutions) ChoiceChip(label: Text(r), selected: _resolution == r, onSelected: (_) => setState(() => _resolution = r))]),
                              const SizedBox(height: 12),
                              DurationSelector(
                                range: range,
                                initial: _duration,
                                onChanged: (v) => setState(() => _duration = v),
                              ),
                            ],
                          ),
                        ),
                        if (_task != null) ...[
                          const SizedBox(height: 12),
                          _taskCard(_task!, media),
                        ],
                      ],
                    ),
    );
  }

  Widget _slotSection(String title, List<String?> slots, String kind, dynamic media) {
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
              itemCount: slots.length < 4 ? slots.length : 4,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, i) {
                final v = slots[i];
                final filled = v != null && v.isNotEmpty;
                return GestureDetector(
                  onTap: () => filled ? _slotMenu(slots, i) : _pickSlot(slots, i, kind),
                  child: Container(
                    width: 100,
                    decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(10), border: Border.all(color: filled ? AppColors.accent : AppColors.border)),
                    clipBehavior: Clip.antiAlias,
                    child: filled
                        ? Stack(
                            fit: StackFit.expand,
                            children: [
                              if (kind == 'image') AuthImage(url: media?.resolve(v) ?? '', headers: headers),
                              if (kind == 'audio') const Center(child: Icon(Icons.audiotrack_rounded, color: AppColors.accent, size: 34)),
                              if (kind == 'video') const Center(child: Icon(Icons.videocam_rounded, color: AppColors.accent, size: 34)),
                              Positioned(
                                right: 2,
                                top: 2,
                                child: Container(padding: const EdgeInsets.all(2), decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle), child: const Icon(Icons.close_rounded, size: 14, color: Colors.white)),
                              ),
                            ],
                          )
                        : Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                            const Icon(Icons.add_rounded, color: AppColors.muted),
                            const SizedBox(height: 2),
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

  Future<void> _slotMenu(List<String?> slots, int idx) async {
    final a = await showAppSheet<String>(
      context,
      title: '已绑定素材',
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.swap_horiz_rounded, color: AppColors.accent), title: const Text('替换'), onTap: () => Navigator.pop(context, 'replace')),
        ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('移除', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'remove')),
      ]),
    );
    if (a == 'remove' && mounted) setState(() => slots[idx] = null);
    if (a == 'replace' && mounted) setState(() => slots[idx] = null);
  }

  Widget _taskCard(TaskItem t, dynamic media) {
    final color = t.isDone ? AppColors.ok : (t.isFailed ? AppColors.danger : AppColors.accent);
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            Icon(t.isDone ? Icons.check_circle_outline_rounded : (t.isFailed ? Icons.error_outline_rounded : Icons.hourglass_top_rounded), size: 18, color: color),
            const SizedBox(width: 8),
            Expanded(child: Text(t.isDone ? '生成完成' : (t.isFailed ? '生成失败' : '生成中 ${t.progress}%'), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: color))),
            TextButton(onPressed: () => context.push('/tasks'), child: const Text('任务中心')),
          ]),
          if (t.isRunning)
            ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: t.progress <= 0 ? null : (t.progress / 100).clamp(0.0, 1.0), minHeight: 5, backgroundColor: AppColors.cardAlt, valueColor: AlwaysStoppedAnimation<Color>(color))),
          if (t.isFailed && t.error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(t.error, style: const TextStyle(fontSize: 12, color: AppColors.danger, height: 1.45))),
          if (t.isDone) Padding(padding: const EdgeInsets.only(top: 6), child: Text('结果见任务中心 / 素材库；可回到项目「分镜选片」继续制作。', style: const TextStyle(fontSize: 11.5, color: AppColors.muted))),
        ],
      ),
    );
  }
}

/// 云端官方 API 视频生成
class CloudVideoForm extends ConsumerStatefulWidget {
  const CloudVideoForm({super.key});

  @override
  ConsumerState<CloudVideoForm> createState() => _CloudVideoFormState();
}

class _CloudVideoFormState extends ConsumerState<CloudVideoForm> {
  VideoModelsCatalog? _models;
  VideoApiModel? _sel;
  String _taskType = 'auto';
  String _ratio = '16:9';
  String _resolution = '720p';
  int _duration = 5;
  bool _audio = true;
  bool _watermark = false;
  bool _advOpen = false;
  bool _loading = true;
  String _err = '';
  bool _busy = false;
  String? _firstUrl;
  String? _lastUrl;
  final List<String> _imgs = [];
  final _promptCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final seed = ref.read(studioPrefsProvider.notifier).takePromptSeed();
      if (seed.isNotEmpty && _promptCtrl.text.trim().isEmpty) _promptCtrl.text = seed;
      final quoted = ref.read(studioPrefsProvider.notifier).takeQuoted();
      for (final a in quoted.where((e) => e.isImage).take(4)) {
        if (a.mediaPath.isNotEmpty) _imgs.add(a.mediaPath);
      }
      if (mounted) setState(() {});
    });
    _load();
  }

  @override
  void dispose() {
    _promptCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final m = await ref.read(apiProvider)!.videoModels();
      if (!mounted) return;
      setState(() {
        _models = m;
        _sel = m.api.isEmpty ? null : m.api.first;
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

  Future<void> _pickModel() async {
    final m = _models;
    if (m == null || m.api.isEmpty) {
      _toast('未配置云端视频接口（请到桌面端 设置 → 视频生成）');
      return;
    }
    final p = await showAppSheet<VideoApiModel>(
      context,
      title: '选择云端视频模型',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: m.api.map((o) => ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(_sel?.key == o.key ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
              title: Text(o.model, style: const TextStyle(fontSize: 13.5)),
              subtitle: Text(o.providerName, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
              onTap: () => Navigator.of(context).pop(o),
            )).toList(),
      ),
    );
    if (p != null && mounted) setState(() => _sel = p);
  }

  Future<String?> _pickImageToServer(String title) async {
    final act = await showAppSheet<String>(
      context,
      title: title,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.photo_camera_outlined, color: AppColors.accent), title: const Text('拍照'), onTap: () => Navigator.pop(context, 'camera')),
        ListTile(leading: const Icon(Icons.photo_library_outlined, color: AppColors.accent), title: const Text('相册选图'), onTap: () => Navigator.pop(context, 'gallery')),
      ]),
    );
    if (act == null || !mounted) return null;
    try {
      PickedMedia? p;
      if (act == 'camera') {
        p = await pickImageCamera();
      } else {
        final ls = await pickImagesFromGallery(limit: 1);
        if (ls.isNotEmpty) p = ls.first;
      }
      if (p == null) return null;
      final r = await ref.read(apiProvider)!.uploadImageDataUrl(toDataUrl(p), name: p.name);
      return asStr(r['url']);
    } catch (e) {
      _toast('上传失败：${e is ApiException ? e.message : e}');
      return null;
    }
  }

  Future<void> _submit() async {
    if (_busy) return;
    final sel = _sel;
    if (sel == null) {
      _toast('没有可用的云端视频模型（请到桌面端配置）');
      return;
    }
    final prompt = _promptCtrl.text.trim();
    if (prompt.isEmpty && _imgs.isEmpty && _firstUrl == null && _lastUrl == null) {
      _toast('请输入提示词或提供参考素材');
      return;
    }
    setState(() => _busy = true);
    try {
      final body = buildVideosGenerateBody(
        prompt: prompt,
        providerId: sel.providerId,
        model: sel.model,
        duration: _duration.clamp(DurationRange.globalMin, DurationRange.globalMax),
        ratio: _ratio,
        resolution: _resolution,
        taskType: _taskType,
        audio: _audio,
        watermark: _watermark,
        images: _imgs,
        firstFrame: _firstUrl ?? '',
        lastFrame: _lastUrl ?? '',
        projectId: ref.read(studioPrefsProvider).projectId,
      );
      final r = await ref.read(apiProvider)!.videosGenerate(body);
      _toast('已提交云端视频任务：${asStr(r['task_id'])}');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: const Text('任务已提交（云端 API 会计时计费）'),
          action: SnackBarAction(label: '查看任务', onPressed: () => context.push('/tasks')),
        ));
      }
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (e is! ApiException || !e.isPaymentRequired) _toast('提交失败：$msg');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    if (_loading) {
      return ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 52, radius: 12), SizedBox(height: 10), SkeletonBox(height: 150, radius: 16)]);
    }
    if (_err.isNotEmpty) return ErrorRetry(message: _err, onRetry: _load);
    final sel = _sel;
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
            children: [
              if (sel == null)
                Container(
                  padding: const EdgeInsets.all(14),
                  margin: const EdgeInsets.only(bottom: 12),
                  decoration: cardDecoration(),
                  child: const Text('尚未配置云端视频接口：请到桌面端「设置 → 模型服务商与密钥 / 视频生成」配置火山方舟 Seedance 或阿里云百炼 HappyWan 并设为当前视频接口。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.6)),
                )
              else
                Material(
                  color: Colors.transparent,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: _pickModel,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                      decoration: cardDecoration(radius: 12),
                      child: Row(children: [
                        const Icon(Icons.cloud_outlined, color: AppColors.accent, size: 19),
                        const SizedBox(width: 8),
                        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(sel.model, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                          Text('云端 API · ${sel.providerName}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                        ])),
                        const Icon(Icons.expand_more_rounded, color: AppColors.muted),
                      ]),
                    ),
                  ),
                ),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: cardDecoration(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('任务类型', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 6),
                    Wrap(spacing: 8, runSpacing: 6, children: [
                      for (final t in const [('auto', '自动 / 文生视频'), ('reference', '多参考'), ('edit', '视频编辑'), ('extend', '视频延长')])
                        ChoiceChip(label: Text(t.$2), selected: _taskType == t.$1, onSelected: (_) => setState(() => _taskType = t.$1)),
                    ]),
                    const SizedBox(height: 10),
                    const Text('提示词', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 6),
                    TextField(controller: _promptCtrl, minLines: 3, maxLines: 6, decoration: const InputDecoration(hintText: '描述画面 / 动作 / 镜头运动…')),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              _mediaSlots(media),
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: cardDecoration(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('画幅', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 6),
                    Wrap(spacing: 8, children: [for (final r in const ['16:9', '9:16', '1:1', '4:3', '3:4']) ChoiceChip(label: Text(r), selected: _ratio == r, onSelected: (_) => setState(() => _ratio = r))]),
                    const SizedBox(height: 10),
                    const Text('清晰度', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 6),
                    Wrap(spacing: 8, children: [for (final r in const ['480p', '720p', '1080p']) ChoiceChip(label: Text(r), selected: _resolution == r, onSelected: (_) => setState(() => _resolution = r))]),
                    const SizedBox(height: 12),
                    DurationSelector(range: const DurationRange(min: 5, max: 15), initial: _duration, onChanged: (v) => setState(() => _duration = v)),
                    SwitchListTile(contentPadding: EdgeInsets.zero, dense: true, title: const Text('生成声音（audio）', style: TextStyle(fontSize: 13)), value: _audio, onChanged: (v) => setState(() => _audio = v)),
                    SwitchListTile(contentPadding: EdgeInsets.zero, dense: true, title: const Text('水印（watermark）', style: TextStyle(fontSize: 13)), value: _watermark, onChanged: (v) => setState(() => _watermark = v)),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              Container(
                decoration: cardDecoration(),
                child: Column(children: [
                  ListTile(
                    dense: true,
                    leading: const Icon(Icons.photo_library_outlined, size: 18, color: AppColors.accent),
                    title: const Text('参考图槽位（首帧 / 尾帧 / 多参考）', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                    trailing: Icon(_advOpen ? Icons.expand_less_rounded : Icons.expand_more_rounded, color: AppColors.muted),
                    onTap: () => setState(() => _advOpen = !_advOpen),
                  ),
                  if (_advOpen) _mediaSlots(media, bare: true),
                ]),
              ),
              const SizedBox(height: 8),
              const Text('云端 API 提交前会做预算预检，超预算返回 402 并弹出「预算已达上限」。', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
            ],
          ),
        ),
        BottomPrimaryBar(label: sel == null ? '未配置云端视频接口' : '提交云端生成（5–15s）', loading: _busy, onPressed: sel == null ? null : _submit),
      ],
    );
  }

  Widget _mediaSlots(dynamic media, {bool bare = false}) {
    return Container(
      padding: EdgeInsets.all(bare ? 12 : 14),
      decoration: bare ? null : cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text('首帧 / 尾帧', style: TextStyle(fontSize: 12, color: AppColors.muted)),
          const SizedBox(height: 6),
          Row(children: [
            Expanded(child: _frameSlot('首帧', _firstUrl, (v) => setState(() => _firstUrl = v))),
            const SizedBox(width: 8),
            Expanded(child: _frameSlot('尾帧', _lastUrl, (v) => setState(() => _lastUrl = v))),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            Text('多参考图（${_imgs.length}/4）', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
            const Spacer(),
            TextButton.icon(
              onPressed: () async {
                if (_imgs.length >= 4) return;
                final url = await _pickImageToServer('添加参考图');
                if (url != null && mounted) setState(() => _imgs.add(url));
              },
              icon: const Icon(Icons.add_rounded, size: 17),
              label: const Text('添加'),
            ),
          ]),
          if (_imgs.isNotEmpty)
            SizedBox(
              height: 76,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _imgs.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, i) => Stack(children: [
                  ClipRRect(borderRadius: BorderRadius.circular(10), child: SizedBox(width: 76, height: 76, child: AuthImage(url: media?.resolve(_imgs[i]) ?? '', headers: media?.headers ?? const {}))),
                  Positioned(
                    right: 0,
                    top: 0,
                    child: GestureDetector(
                      onTap: () => setState(() => _imgs.removeAt(i)),
                      child: Container(padding: const EdgeInsets.all(2), decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle), child: const Icon(Icons.close_rounded, size: 14, color: Colors.white)),
                    ),
                  ),
                ]),
              ),
            ),
        ],
      ),
    );
  }

  Widget _frameSlot(String label, String? url, ValueChanged<String?> onChanged) {
    return GestureDetector(
      onTap: () async {
        if (url != null) {
          onChanged(null);
          return;
        }
        final u = await _pickImageToServer('选择$label');
        if (u != null) onChanged(u);
      },
      child: Container(
        height: 74,
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(10), border: Border.all(color: url != null ? AppColors.accent : AppColors.border)),
        child: Center(
          child: url != null
              ? Row(mainAxisAlignment: MainAxisAlignment.center, children: [const Icon(Icons.image_rounded, size: 16, color: AppColors.accent), const SizedBox(width: 6), Text('$label 已选（点按移除）', style: const TextStyle(fontSize: 11.5))])
              : Row(mainAxisAlignment: MainAxisAlignment.center, children: [const Icon(Icons.add_photo_alternate_outlined, size: 17, color: AppColors.muted), const SizedBox(width: 5), Text('选择$label', style: const TextStyle(fontSize: 12, color: AppColors.muted))]),
        ),
      ),
    );
  }
}
