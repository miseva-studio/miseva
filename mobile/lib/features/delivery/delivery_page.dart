import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';

class DeliveryTab extends ConsumerStatefulWidget {
  final String pid;
  final List<ScriptItem> scripts;
  const DeliveryTab({super.key, required this.pid, this.scripts = const []});

  @override
  ConsumerState<DeliveryTab> createState() => _DeliveryTabState();
}

class _DeliveryTabState extends ConsumerState<DeliveryTab> {
  int _scriptIdx = 0;
  bool _loading = true;
  String _err = '';
  String _busy = '';
  Map<String, dynamic> _audit = {};
  Map<String, dynamic> _readiness = {};
  Map<String, dynamic> _timeline = {};
  List<ShotItem> _shots = [];
  int _clipIdx = 0;
  String _exportFmt = 'zip';
  TaskItem? _task;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  String get _scriptId => widget.scripts.isEmpty ? '' : widget.scripts[_scriptIdx.clamp(0, widget.scripts.length - 1)].id;

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    final sid = _scriptId;
    try {
      final res = await Future.wait<dynamic>([
        api.deliveryAudit(widget.pid, scriptId: sid),
        api.readiness(widget.pid, scriptId: sid),
        api.deliveryTimeline(widget.pid, scriptId: sid),
        api.shots(widget.pid, scriptId: sid),
      ]);
      if (!mounted) return;
      setState(() {
        _audit = asMap(res[0]);
        _readiness = asMap(res[1]);
        _timeline = asMap(res[2]);
        _shots = (res[3] as List).cast<ShotItem>();
        _clipIdx = _clipIdx.clamp(0, (asMapList(_timeline['clips']).length - 1).clamp(0, 999));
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

  Future<void> _selectScript(int i) async {
    setState(() {
      _scriptIdx = i;
      _clipIdx = 0;
    });
    await _load();
  }

  void _startPoll(String tid) {
    _poll?.cancel();
    setState(() => _task = null);
    _poll = Timer.periodic(const Duration(seconds: 2), (_) async {
      final api = ref.read(apiProvider);
      if (api == null) return;
      try {
        final list = await api.tasks(projectId: widget.pid);
        TaskItem? hit;
        for (final t in list) {
          if (t.id == tid) hit = t;
        }
        if (!mounted) return;
        setState(() => _task = hit ?? _task);
        if (_task != null && !_task!.isRunning) {
          _poll?.cancel();
          _poll = null;
          if (_task!.isDone) {
            _toast('整集拼接完成');
            _load();
          } else if (_task!.isFailed) {
            _toast('拼接失败：${_task!.error}');
          }
        }
      } catch (_) {}
    });
  }

  Future<void> _concat() async {
    if (_busy.isNotEmpty || _scriptId.isEmpty) return;
    final missing = _shots.where((s) => s.chosenTakeId.isEmpty).toList();
    if (missing.isNotEmpty) {
      final go = await showAppSheet<String>(
        context,
        title: '还有 ${missing.length} 个镜头未采用成片',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('整集拼接只串接已采用（且默认要求已通过审核）的镜头。建议先补齐以下镜头：', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
            const SizedBox(height: 6),
            ...missing.take(12).map((s) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  leading: Text('#${s.idx + 1}', style: const TextStyle(fontSize: 12, color: AppColors.warn, fontWeight: FontWeight.w700)),
                  title: Text(s.title.isEmpty ? '镜头' : s.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                  trailing: TextButton(
                    onPressed: () => Navigator.of(context).pop(s.id),
                    child: const Text('去处理 →'),
                  ),
                )),
            const SizedBox(height: 8),
            OutlinedButton(onPressed: () => Navigator.of(context).pop('__force__'), child: const Text('仍要拼接已采用的部分（跳过缺失镜头）')),
          ],
        ),
      );
      if (go == null || !mounted) return;
      if (go != '__force__') {
        context.push('/p/${widget.pid}/shot/$go');
        return;
      }
    } else {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: AppColors.card,
          title: const Text('拼接整集成片'),
          content: const Text('按镜头顺序拼接本集已采用且已通过审核的成片（未通过审核的段会被跳过）。确定开始？'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('开始拼接')),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    setState(() => _busy = 'concat');
    try {
      final r = await ref.read(apiProvider)!.concatEpisode(_scriptId, onlyAccepted: true);
      _toast('整集拼接任务已提交');
      final tid = asStr(r['task_id'] ?? r['id']);
      if (tid.isNotEmpty) _startPoll(tid);
    } catch (e) {
      _toast('拼接失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _exportPack() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'export');
    try {
      final bytes = await ref.read(apiProvider)!.deliveryExport(widget.pid, format: _exportFmt, scriptId: _scriptId);
      if (bytes.isEmpty) {
        _toast('导出内容为空');
        return;
      }
      final fp = '${Directory.systemTemp.path}/miseva_delivery_${DateTime.now().millisecondsSinceEpoch}.$_exportFmt';
      await File(fp).writeAsBytes(bytes);
      _toast('交付包已下载（${(bytes.length / 1024).toStringAsFixed(1)} KB），正在打开系统分享');
      await SharePlus.instance.share(ShareParams(files: [XFile(fp)], text: '觅映交付包（$_exportFmt）'));
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      _toast('导出失败：$msg');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final perms = ref.watch(permissionsProvider);
    if (_loading) {
      return ListView(padding: const EdgeInsets.all(14), children: const [SkeletonBox(height: 110, radius: 16), SizedBox(height: 10), SkeletonBox(height: 140, radius: 16), SizedBox(height: 10), SkeletonBox(height: 130, radius: 16)]);
    }
    if (_err.isNotEmpty) return ErrorRetry(message: _err, onRetry: _load);
    final clips = asMapList(_timeline['clips']);
    final clip = clips.isEmpty ? <String, dynamic>{} : clips[_clipIdx.clamp(0, clips.length - 1)];
    final rows = asMapList(_audit['rows']);
    final readyRows = asMapList(_readiness['rows']);
    final headers = media?.headers ?? const <String, String>{};
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(14, 6, 14, 36),
        children: [
          if (widget.scripts.length > 1)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: SizedBox(
                height: 42,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: widget.scripts.length,
                  separatorBuilder: (_, __) => const SizedBox(width: 8),
                  itemBuilder: (context, i) {
                    final on = _scriptIdx == i;
                    return ChoiceChip(
                      label: Text('第 ${i + 1} 集 · ${widget.scripts[i].title}', style: const TextStyle(fontSize: 11.5)),
                      selected: on,
                      selectedColor: AppColors.primary.withValues(alpha: 0.35),
                      visualDensity: VisualDensity.compact,
                      onSelected: (_) => _selectScript(i),
                    );
                  },
                ),
              ),
            ),
          // 1) 交付体检
          Container(
            padding: const EdgeInsets.all(13),
            decoration: cardDecoration(radius: AppColors.radiusLarge),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(children: [
                  const Icon(Icons.fact_check_rounded, size: 19, color: AppColors.accent),
                  const SizedBox(width: 6),
                  const Text('交付体检', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                  const Spacer(),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(color: (asBool(_audit['ok']) ? AppColors.ok : AppColors.danger).withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)),
                    child: Text(asBool(_audit['ok']) ? '通过' : '有问题', style: TextStyle(fontSize: 11, color: asBool(_audit['ok']) ? AppColors.ok : AppColors.danger, fontWeight: FontWeight.w700)),
                  ),
                ]),
                const SizedBox(height: 8),
                Row(children: [
                  _stat('镜头', '${asInt(_audit['total'])}', AppColors.accent),
                  _stat('错误', '${asInt(_audit['errors'])}', AppColors.danger),
                  _stat('提醒', '${asInt(_audit['warnings'])}', AppColors.warn),
                  _stat('总时长', '${asDouble(_audit['total_duration']).toStringAsFixed(1)}s', AppColors.ok),
                ]),
                if (rows.isEmpty) const Padding(padding: EdgeInsets.only(top: 8), child: Text('本集还没有镜头数据', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                ...rows.where((r) => asMapList(r['issues']).isNotEmpty).map((r) {
                  final sid = asStr(r['shot_id']);
                  final st = asStr(r['status']);
                  final color = st == 'error' ? AppColors.danger : (st == 'warn' ? AppColors.warn : AppColors.ok);
                  return Container(
                    margin: const EdgeInsets.only(top: 8),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(children: [
                          Text('#${asInt(r['idx']) + 1}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: color)),
                          const SizedBox(width: 6),
                          Expanded(child: Text(asStr(r['title'], '镜头'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700))),
                          if (sid.isNotEmpty)
                            TextButton(
                              onPressed: () => context.push('/p/${widget.pid}/shot/$sid'),
                              style: TextButton.styleFrom(visualDensity: VisualDensity.compact, padding: const EdgeInsets.symmetric(horizontal: 8)),
                              child: const Text('去处理 →', style: TextStyle(fontSize: 12)),
                            ),
                        ]),
                        ...asMapList(r['issues']).map((it) {
                          final lv = asStr(it['level'], 'info');
                          final c = lv == 'error' ? AppColors.danger : (lv == 'warn' ? AppColors.warn : AppColors.muted);
                          return Padding(
                            padding: const EdgeInsets.only(top: 4),
                            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Icon(lv == 'error' ? Icons.error_outline_rounded : (lv == 'warn' ? Icons.warning_amber_rounded : Icons.info_outline_rounded), size: 15, color: c),
                              const SizedBox(width: 6),
                              Expanded(child: Text(asStr(it['message'], asStr(it['code'])), style: const TextStyle(fontSize: 12, height: 1.45))),
                            ]),
                          );
                        }),
                      ],
                    ),
                  );
                }),
              ],
            ),
          ),
          const SizedBox(height: 10),
          // 2) 开工门禁
          Container(
            padding: const EdgeInsets.all(13),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(children: [
                  const Icon(Icons.door_front_door_outlined, size: 19, color: AppColors.accent),
                  const SizedBox(width: 6),
                  const Text('开工门禁', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                  const Spacer(),
                  Text('就绪 ${asInt(_readiness['ready'])}/${asInt(_readiness['total'])} · 阻塞 ${asInt(_readiness['blocked'])}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                ]),
                const SizedBox(height: 6),
                if (readyRows.isEmpty) const Text('本集还没有镜头', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                ...readyRows.map((r) {
                  final st = asStr(r['status']);
                  final color = st == 'ready' ? AppColors.ok : (st == 'blocked' ? AppColors.danger : AppColors.warn);
                  final gates = asMapList(r['gates']);
                  return Container(
                    margin: const EdgeInsets.only(top: 8),
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(children: [
                          Icon(st == 'ready' ? Icons.check_circle_rounded : (st == 'blocked' ? Icons.cancel_rounded : Icons.pending_rounded), size: 16, color: color),
                          const SizedBox(width: 6),
                          Expanded(child: Text('#${asInt(r['idx']) + 1} ${asStr(r['title'], '镜头')}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700))),
                          Text(st == 'ready' ? '就绪' : (st == 'blocked' ? '阻塞' : '待完善'), style: TextStyle(fontSize: 11, color: color, fontWeight: FontWeight.w600)),
                        ]),
                        const SizedBox(height: 6),
                        Wrap(spacing: 6, runSpacing: 6, children: gates.map((g) {
                          final gs = asStr(g['status']);
                          final gc = gs == 'ok' ? AppColors.ok : (gs == 'bad' ? AppColors.danger : (gs == 'warn' ? AppColors.warn : (gs == 'manual' ? AppColors.accent : AppColors.muted)));
                          final icon = gs == 'ok' ? Icons.check_rounded : (gs == 'bad' ? Icons.close_rounded : (gs == 'warn' ? Icons.priority_high_rounded : (gs == 'manual' ? Icons.touch_app_outlined : Icons.hourglass_empty_rounded)));
                          return Tooltip(
                            message: asStr(g['note']),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                              decoration: BoxDecoration(color: gc.withValues(alpha: 0.13), borderRadius: BorderRadius.circular(6), border: Border.all(color: gc.withValues(alpha: 0.35))),
                              child: Row(mainAxisSize: MainAxisSize.min, children: [
                                Icon(icon, size: 12, color: gc),
                                const SizedBox(width: 3),
                                Text(asStr(g['name'], asStr(g['key'])), style: TextStyle(fontSize: 10.5, color: gc, fontWeight: FontWeight.w600)),
                              ]),
                            ),
                          );
                        }).toList()),
                      ],
                    ),
                  );
                }),
              ],
            ),
          ),
          const SizedBox(height: 10),
          // 3) 只读胶片预览
          Container(
            padding: const EdgeInsets.all(13),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(children: [
                  const Icon(Icons.movie_filter_outlined, size: 19, color: AppColors.accent),
                  const SizedBox(width: 6),
                  const Text('整集成片顺序胶片（只读）', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                  const Spacer(),
                  Text('${clips.length} 段 · ${asDouble(_timeline['total_duration']).toStringAsFixed(1)}s', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                ]),
                const SizedBox(height: 8),
                if (clips.isEmpty)
                  const Text('还没有已采用的成片可排时间线（请先在分镜选片里采纳成片）。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))
                else ...[
                  SizedBox(
                    height: 76,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: clips.length,
                      separatorBuilder: (_, __) => const SizedBox(width: 8),
                      itemBuilder: (context, i) {
                        final c = clips[i];
                        final on = i == _clipIdx;
                        final thumb = media?.shotThumb(asStr(c['shot_id']), takeId: asStr(c['take_id'])) ?? '';
                        return GestureDetector(
                          onTap: () => setState(() => _clipIdx = i),
                          child: Container(
                            width: 112,
                            decoration: BoxDecoration(borderRadius: BorderRadius.circular(10), border: Border.all(color: on ? AppColors.accent : AppColors.border, width: on ? 2 : 1)),
                            clipBehavior: Clip.antiAlias,
                            child: Stack(fit: StackFit.expand, children: [
                              AuthImage(url: thumb, headers: headers),
                              Positioned(
                                left: 4,
                                top: 3,
                                child: Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                  decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(5)),
                                  child: Text('#${asInt(c['idx']) + 1} · ${asDouble(c['duration']).toStringAsFixed(1)}s', style: const TextStyle(fontSize: 9.5, color: Colors.white)),
                                ),
                              ),
                            ]),
                          ),
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (clip.isNotEmpty) ...[
                    Text('#${asInt(clip['idx']) + 1} ${asStr(clip['title'], '镜头')} · 第 ${asInt(clip['take_number'])} 版', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    VideoCard(url: media?.resolve(asStr(clip['url'])) ?? '', headers: headers, radius: 12),
                  ],
                ],
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text('只读预览：不提供拖拽排序保存，也不会调用时间线保存接口。', style: TextStyle(fontSize: 11, color: AppColors.muted)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          // 4) 整集拼接 + 导出
          Container(
            padding: const EdgeInsets.all(13),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('整集拼接与交付导出', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                FilledButton.icon(
                  onPressed: !perms.canWrite || _busy.isNotEmpty || _scriptId.isEmpty ? null : _concat,
                  icon: _busy == 'concat' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.merge_type_rounded, size: 18),
                  label: Text(perms.canWrite ? '拼接整集成片（仅已通过审核段）' : '当前角色不可拼接'),
                ),
                if (_task != null) _taskCard(_task!),
                const SizedBox(height: 12),
                const Text('导出交付包', style: TextStyle(fontSize: 12.5, color: AppColors.muted)),
                const SizedBox(height: 6),
                Wrap(spacing: 8, runSpacing: 6, children: [
                  for (final f in const [('zip', 'ZIP 剪辑工程'), ('edl', 'EDL'), ('fcpxml', 'FCPXML'), ('premiere', 'Premiere XML'), ('jianying', '剪映草稿'), ('srt', 'SRT 字幕')])
                    ChoiceChip(label: Text(f.$2), selected: _exportFmt == f.$1, onSelected: (_) => setState(() => _exportFmt = f.$1)),
                ]),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _busy.isNotEmpty ? null : _exportPack,
                  icon: _busy == 'export' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.download_rounded, size: 18),
                  label: Text(_busy == 'export' ? '正在导出…' : '下载交付包（$_exportFmt）并分享'),
                ),
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text('默认导出不含成片视频文件（工程 / 时间线 / 字幕）；含成片的压缩包体积很大，建议在桌面端执行。', style: TextStyle(fontSize: 11, color: AppColors.muted, height: 1.45)),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _stat(String label, String value, Color color) => Expanded(
        child: Column(children: [
          Text(value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: color)),
          const SizedBox(height: 1),
          Text(label, style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
        ]),
      );

  Widget _taskCard(TaskItem t) {
    final color = t.isDone ? AppColors.ok : (t.isFailed ? AppColors.danger : AppColors.accent);
    final media = ref.watch(mediaProvider);
    final assetId = asStr(t.result['asset_id']);
    final urlRaw = asStr(t.result['url'] ?? t.result['path']);
    final url = assetId.isNotEmpty ? (media?.asset(assetId) ?? '') : (media?.resolve(urlRaw) ?? '');
    final isVideo = url.contains('.mp4') || assetId.isNotEmpty || asStr(t.result['kind']).contains('mix') || t.type == 'canvas';
    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.all(10),
      decoration: cardDecoration(radius: 12, borderColor: color.withValues(alpha: 0.4)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            Icon(t.isDone ? Icons.check_circle_outline_rounded : (t.isFailed ? Icons.error_outline_rounded : Icons.hourglass_top_rounded), size: 17, color: color),
            const SizedBox(width: 8),
            Expanded(child: Text(t.isDone ? '拼接完成' : (t.isFailed ? '拼接失败' : '拼接中 ${t.progress}%'), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: color))),
            TextButton(onPressed: () => context.push('/tasks'), style: TextButton.styleFrom(visualDensity: VisualDensity.compact), child: const Text('任务中心', style: TextStyle(fontSize: 12))),
          ]),
          if (t.isRunning) ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: t.progress <= 0 ? null : (t.progress / 100).clamp(0.0, 1.0), minHeight: 4, backgroundColor: AppColors.cardAlt)),
          if (t.isFailed && t.error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(t.error, style: const TextStyle(fontSize: 12, color: AppColors.danger, height: 1.45))),
          if (t.isDone && url.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: isVideo
                  ? VideoCard(url: url, headers: media?.headers ?? const {}, radius: 12)
                  : Row(children: [
                      const Icon(Icons.audiotrack_rounded, color: AppColors.accent),
                      const SizedBox(width: 6),
                      Expanded(child: Text('拼接完成，结果已生成', style: const TextStyle(fontSize: 12))),
                    ]),
            ),
        ],
      ),
    );
  }
}
