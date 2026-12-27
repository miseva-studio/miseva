import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/media/media_url.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';
import '../shots/duration_selector.dart';

class ShotsTab extends ConsumerStatefulWidget {
  final String pid;
  final List<ScriptItem> scripts;
  const ShotsTab({super.key, required this.pid, required this.scripts});

  @override
  ConsumerState<ShotsTab> createState() => _ShotsTabState();
}

class _ShotsTabState extends ConsumerState<ShotsTab> {
  int _scriptIdx = 0;
  List<ShotItem> _shots = [];
  List<SegmentItem> _segments = [];
  bool _loading = true;
  String _err = '';
  bool _viewBySegment = true;
  bool _selectMode = false;
  final Set<String> _selected = {};
  String _busy = '';

  @override
  void initState() {
    super.initState();
    if (widget.scripts.isNotEmpty) _load();
  }

  Future<void> _load() async {
    if (widget.scripts.isEmpty) return;
    final api = ref.read(apiProvider);
    if (api == null) return;
    final sc = widget.scripts[_scriptIdx.clamp(0, widget.scripts.length - 1)];
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final res = await Future.wait([api.shots(widget.pid, scriptId: sc.id), api.segments(widget.pid)]);
      if (!mounted) return;
      final shots = (res[0] as List).cast<ShotItem>();
      final segs = (res[1] as List).cast<SegmentItem>().where((e) => e.scriptId == sc.id).toList()..sort((a, b) => a.idx.compareTo(b.idx));
      setState(() {
        _shots = shots..sort((a, b) => a.idx.compareTo(b.idx));
        _segments = segs;
        _loading = false;
        _selected.removeWhere((id) => !_shots.any((s) => s.id == id));
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  void _toast(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  void _toggleSelect(String id) {
    setState(() {
      if (_selected.contains(id)) {
        _selected.remove(id);
      } else {
        _selected.add(id);
      }
    });
  }

  Future<void> _batchPrompts() async {
    if (_busy.isNotEmpty || _selected.isEmpty) return;
    final sc = widget.scripts[_scriptIdx];
    setState(() => _busy = 'prompt');
    try {
      final r = await ref.read(apiProvider)!.batchPromptGenerate(sc.id, _selected.toList(), scope: 'need');
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '批量生成提示词',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('已提交 ${asInt(r['count'])} 段，跳过 ${asInt(r['skipped'])} 段', style: const TextStyle(fontSize: 13.5)),
            if (asMapList(r['errors']).isNotEmpty) ...[
              const SizedBox(height: 8),
              ...asMapList(r['errors']).map((e) => Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Text('· ${asStr(e['error'])}', style: const TextStyle(fontSize: 12, color: AppColors.warn)),
                  )),
            ],
            const SizedBox(height: 8),
            const Text('提示词在后台生成，可在任务中心查看进度；完成后点刷新查看。', style: TextStyle(fontSize: 12, color: AppColors.muted)),
          ],
        ),
      );
      setState(() {
        _selected.clear();
        _selectMode = false;
      });
    } catch (e) {
      _toast('批量生成失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _batchVideos() async {
    if (_busy.isNotEmpty || _selected.isEmpty) return;
    final api = ref.read(apiProvider)!;
    final selectedShots = _shots.where((s) => _selected.contains(s.id)).toList();
    List<WorkflowItem> wfs;
    try {
      setState(() => _busy = 'wfs');
      wfs = (await api.workflows()).where((w) => w.use == 'video' && w.runnable).toList();
    } catch (e) {
      _toast('读取工作流失败：${e is ApiException ? e.message : e}');
      setState(() => _busy = '');
      return;
    }
    setState(() => _busy = '');
    if (!mounted) return;
    if (wfs.isEmpty) {
      _toast('没有可运行的视频工作流（请检查 ComfyUI 缺失节点/模型）');
      return;
    }
    final opts = await showAppSheet<Map<String, dynamic>>(
      context,
      title: '批量生成视频（已选 ${selectedShots.length} 段）',
      child: _BatchVideoPicker(workflows: wfs, initialRatio: selectedShots.first.ratio, initialRes: selectedShots.first.resolution),
    );
    if (opts == null || !mounted) return;
    setState(() => _busy = 'video');
    int ok = 0;
    final errs = <String>[];
    for (final s in selectedShots) {
      if (s.prompt.trim().isEmpty) {
        errs.add('镜头 ${s.idx + 1}：无提示词，已跳过');
        continue;
      }
      try {
        await api.takesGenerate(s.id, {
          'prompt': s.prompt,
          'workflowId': opts['workflowId'],
          'endpoint': 'local',
          'count': 1,
          'params': {
            'duration': '${opts['duration']}',
            'ratio': opts['ratio'],
            'resolution': opts['resolution'],
            'workflowId': opts['workflowId'],
          },
        });
        ok++;
      } catch (e) {
        errs.add('镜头 ${s.idx + 1}：${e is ApiException ? e.message : e}');
      }
      if (mounted) setState(() {});
    }
    setState(() {
      _busy = '';
      _selected.clear();
      _selectMode = false;
    });
    if (!mounted) return;
    await showAppSheet<void>(
      context,
      title: '批量生成视频已提交',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('成功提交 $ok 段（时长 ${opts['duration']}s）', style: const TextStyle(fontSize: 13.5)),
          if (errs.isNotEmpty) ...[
            const SizedBox(height: 8),
            ...errs.map((e) => Padding(padding: const EdgeInsets.only(bottom: 4), child: Text('· $e', style: const TextStyle(fontSize: 12, color: AppColors.warn)))),
          ],
          const SizedBox(height: 8),
          const Text('可在任务中心查看生成进度；完成后进入镜头详情采纳成片。', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        ],
      ),
    );
    _load();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.scripts.isEmpty) {
      return const EmptyState(icon: Icons.movie_filter_outlined, title: '请先在「剧本大纲」创建剧本', desc: '创建并解析分段后，这里会按分段显示本集分镜。');
    }
    final media = ref.watch(mediaProvider);
    final perms = ref.watch(permissionsProvider);
    final sc = widget.scripts[_scriptIdx.clamp(0, widget.scripts.length - 1)];
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 8, 0),
          child: Row(
            children: [
              Expanded(
                child: widget.scripts.length > 1
                    ? DropdownButtonHideUnderline(
                        child: DropdownButton<int>(
                          value: _scriptIdx.clamp(0, widget.scripts.length - 1),
                          isDense: true,
                          isExpanded: true,
                          items: [
                            for (var i = 0; i < widget.scripts.length; i++)
                              DropdownMenuItem(
                                value: i,
                                child: Text('第 ${i + 1} 集 · ${widget.scripts[i].title}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                              ),
                          ],
                          onChanged: (i) {
                            if (i == null) return;
                            setState(() {
                              _scriptIdx = i;
                              _selected.clear();
                              _selectMode = false;
                            });
                            _load();
                          },
                        ),
                      )
                    : Text('第 1 集 · ${sc.title}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
              ),
              IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded, size: 20)),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 8, 4),
          child: Row(
            children: [
              ChoiceChip(
                label: const Text('按分段', style: TextStyle(fontSize: 11.5)),
                selected: _viewBySegment,
                onSelected: (_) => setState(() => _viewBySegment = true),
                visualDensity: VisualDensity.compact,
              ),
              const SizedBox(width: 6),
              ChoiceChip(
                label: const Text('本集全部', style: TextStyle(fontSize: 11.5)),
                selected: !_viewBySegment,
                onSelected: (_) => setState(() => _viewBySegment = false),
                visualDensity: VisualDensity.compact,
              ),
              const Spacer(),
              TextButton.icon(
                onPressed: () => setState(() {
                  _selectMode = !_selectMode;
                  if (!_selectMode) _selected.clear();
                }),
                style: TextButton.styleFrom(visualDensity: VisualDensity.compact, padding: const EdgeInsets.symmetric(horizontal: 8)),
                icon: Icon(_selectMode ? Icons.close_rounded : Icons.checklist_rounded, size: 17),
                label: Text(_selectMode ? '退出多选' : '多选', style: const TextStyle(fontSize: 12.5)),
              ),
            ],
          ),
        ),
        if (_selectMode)
          Container(
            margin: const EdgeInsets.fromLTRB(16, 2, 16, 6),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12), border: Border.all(color: AppColors.border)),
            child: Column(
              children: [
                Row(
                  children: [
                    Text('已选 ${_selected.length} 段', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                    const Spacer(),
                    TextButton(
                      onPressed: () => setState(() {
                        if (_selected.length == _shots.length) {
                          _selected.clear();
                        } else {
                          _selected
                            ..clear()
                            ..addAll(_shots.map((s) => s.id));
                        }
                      }),
                      child: Text(_selected.length == _shots.length ? '取消全选' : '全选'),
                    ),
                    TextButton(
                      onPressed: () => setState(() {
                        _selectMode = false;
                        _selected.clear();
                      }),
                      child: const Text('退出多选'),
                    ),
                  ],
                ),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _busy.isEmpty && _selected.isNotEmpty && perms.canWrite ? _batchPrompts : null,
                        icon: _busy == 'prompt' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_awesome_rounded, size: 16),
                        label: const Text('批量提示词', style: TextStyle(fontSize: 12.5)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: _busy.isEmpty && _selected.isNotEmpty && perms.canWrite ? _batchVideos : null,
                        icon: _busy == 'video' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.movie_creation_outlined, size: 16),
                        label: Text(_busy == 'video' ? '提交中…' : '批量视频 5–15s', style: const TextStyle(fontSize: 12.5)),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        Expanded(
          child: _loading
              ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 86, radius: 14), SizedBox(height: 8), SkeletonBox(height: 86, radius: 14), SizedBox(height: 8), SkeletonBox(height: 86, radius: 14)])
              : _err.isNotEmpty
                  ? ErrorRetry(message: _err, onRetry: _load)
                  : _shots.isEmpty
                      ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
                          const SizedBox(height: 70),
                          EmptyState(
                            icon: Icons.movie_filter_outlined,
                            title: '本集还没有分镜',
                            desc: '到「剧本大纲」解析分段后会自动生成对应分镜（1 分段 = 1 分镜）。',
                            actionLabel: '刷新',
                            onAction: _load,
                          ),
                        ])
                      : RefreshIndicator(
                          onRefresh: _load,
                          child: _buildList(media),
                        ),
        ),
      ],
    );
  }

  Widget _buildList(MediaUrlResolver? media) {
    if (!_viewBySegment) {
      return ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 30),
        itemCount: _shots.length,
        separatorBuilder: (_, __) => const SizedBox(height: 8),
        itemBuilder: (context, i) => _shotCard(_shots[i], media),
      );
    }
    final bySeg = <String, List<ShotItem>>{};
    for (final s in _shots) {
      bySeg.putIfAbsent(s.segmentId.isEmpty ? '_none' : s.segmentId, () => []).add(s);
    }
    final children = <Widget>[];
    for (final seg in _segments) {
      final list = bySeg[seg.id] ?? const <ShotItem>[];
      children.add(Padding(
        padding: const EdgeInsets.fromLTRB(2, 10, 2, 6),
        child: Row(children: [
          Container(
            width: 24,
            height: 24,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.22), borderRadius: BorderRadius.circular(7)),
            child: Text('${seg.idx}', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.accent)),
          ),
          const SizedBox(width: 8),
          Expanded(child: Text(seg.title, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis)),
          Text('${seg.duration}s', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        ]),
      ));
      if (list.isEmpty) {
        children.add(const Padding(padding: EdgeInsets.only(left: 4, bottom: 6), child: Text('本段暂无分镜', style: TextStyle(fontSize: 12, color: AppColors.muted))));
      }
      for (final s in list) {
        children.add(Padding(padding: const EdgeInsets.only(bottom: 8), child: _shotCard(s, media)));
      }
      bySeg.remove(seg.id);
    }
    final rest = bySeg.values.expand((e) => e).toList();
    if (rest.isNotEmpty) {
      children.add(const Padding(padding: EdgeInsets.fromLTRB(2, 10, 2, 6), child: Text('未分组分镜', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700))));
      for (final s in rest) {
        children.add(Padding(padding: const EdgeInsets.only(bottom: 8), child: _shotCard(s, media)));
      }
    }
    if (children.isEmpty) {
      children.add(const Padding(padding: EdgeInsets.all(24), child: Text('暂无数据', style: TextStyle(color: AppColors.muted))));
    }
    return ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(16, 0, 16, 30), children: children);
  }

  Widget _shotCard(ShotItem s, MediaUrlResolver? media) {
    final sel = _selected.contains(s.id);
    final headers = media?.headers ?? const <String, String>{};
    final hasChosen = s.chosenTakeId.isNotEmpty;
    final thumb = (media?.shotThumb(s.id) ?? '');
    final rv = s.reviewState;
    final rvLabel = rv == 'accepted' ? '已通过' : (rv == 'rework' ? '已打回' : '待审');
    final rvColor = rv == 'accepted' ? AppColors.ok : (rv == 'rework' ? AppColors.danger : AppColors.warn);
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(AppColors.radiusNormal),
        onTap: () {
          if (_selectMode) {
            _toggleSelect(s.id);
          } else {
            context.push('/p/${widget.pid}/shot/${s.id}');
          }
        },
        onLongPress: () {
          setState(() {
            _selectMode = true;
            if (!_selected.contains(s.id)) _selected.add(s.id);
          });
        },
        child: Container(
          padding: const EdgeInsets.all(10),
          decoration: cardDecoration(borderColor: sel ? AppColors.primary : null),
          child: Row(
            children: [
              if (_selectMode)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: Icon(sel ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: sel ? AppColors.primary : AppColors.muted),
                ),
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: SizedBox(
                  width: 108,
                  height: 72,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      AuthImage(url: hasChosen ? thumb : '', headers: headers),
                      if (hasChosen)
                        const Center(child: Icon(Icons.play_circle_fill_rounded, color: Colors.white70, size: 28)),
                      Positioned(
                        left: 5,
                        top: 4,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                          decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(5)),
                          child: Text('#${s.idx + 1}', style: const TextStyle(fontSize: 10, color: Colors.white)),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(s.title.isEmpty ? '镜头 ${s.idx + 1}' : s.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 5),
                    Wrap(spacing: 5, runSpacing: 4, children: [
                      _chip(rvLabel, rvColor),
                      _chip(s.hasPrompt ? '有提示词' : '无提示词', s.hasPrompt ? AppColors.accent : AppColors.muted),
                      if (hasChosen) _chip('已成片', AppColors.ok),
                    ]),
                    const SizedBox(height: 4),
                    Text(s.prompt.isNotEmpty ? s.prompt : (s.description.isNotEmpty ? s.description : '暂无描述'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                  ],
                ),
              ),
              if (!_selectMode) const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
            ],
          ),
        ),
      ),
    );
  }

  Widget _chip(String t, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(5)),
        child: Text(t, style: TextStyle(fontSize: 10.5, color: c, fontWeight: FontWeight.w600)),
      );
}

/// 批量视频参数选择（工作流 + 时长 5–15s 交集 + 画幅 + 分辨率）
class _BatchVideoPicker extends StatefulWidget {
  final List<WorkflowItem> workflows;
  final String initialRatio;
  final String initialRes;
  const _BatchVideoPicker({required this.workflows, required this.initialRatio, required this.initialRes});

  @override
  State<_BatchVideoPicker> createState() => _BatchVideoPickerState();
}

class _BatchVideoPickerState extends State<_BatchVideoPicker> {
  int _wfIdx = 0;
  int _duration = 10;
  late String _ratio;
  late String _res;

  @override
  void initState() {
    super.initState();
    final wf = widget.workflows.first;
    _ratio = wf.aspects.isNotEmpty && !wf.aspects.contains(widget.initialRatio) ? wf.aspects.first : (widget.initialRatio.isEmpty ? '16:9' : widget.initialRatio);
    _res = widget.initialRes.isEmpty ? '480p' : widget.initialRes;
    final r = DurationRange.forWorkflow(wf);
    _duration = r.clampValue(wf.defaultSeconds > 0 ? wf.defaultSeconds : 10);
  }

  DurationRange get _range => DurationRange.forWorkflow(widget.workflows[_wfIdx]);

  @override
  Widget build(BuildContext context) {
    final wf = widget.workflows[_wfIdx];
    final ratios = wf.aspects.isNotEmpty ? wf.aspects : const ['16:9', '9:16', '1:1'];
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('视频工作流', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (var i = 0; i < widget.workflows.length; i++)
            ChoiceChip(
              label: Text(widget.workflows[i].name.isEmpty ? widget.workflows[i].id : widget.workflows[i].name, overflow: TextOverflow.ellipsis),
              selected: _wfIdx == i,
              onSelected: (_) {
                setState(() {
                  _wfIdx = i;
                  final w = widget.workflows[i];
                  if (w.aspects.isNotEmpty && !w.aspects.contains(_ratio)) _ratio = w.aspects.first;
                  _duration = DurationRange.forWorkflow(w).clampValue(_duration);
                });
              },
            ),
        ]),
        const SizedBox(height: 12),
        DurationSelector(
          key: ValueKey('dur-$_wfIdx'),
          range: _range,
          initial: _duration,
          onChanged: (v) => setState(() => _duration = v),
        ),
        const SizedBox(height: 10),
        const Text('画面比例', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [
          for (final r in ratios)
            ChoiceChip(label: Text(r), selected: _ratio == r, onSelected: (_) => setState(() => _ratio = r)),
        ]),
        const SizedBox(height: 10),
        const Text('分辨率', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [
          for (final r in const ['480p', '720p', '1080p'])
            ChoiceChip(label: Text(r), selected: _res == r, onSelected: (_) => setState(() => _res = r)),
        ]),
        const SizedBox(height: 14),
        FilledButton(
          onPressed: _range.empty
              ? null
              : () => Navigator.of(context).pop({
                    'workflowId': wf.id,
                    'duration': _duration,
                    'ratio': _ratio,
                    'resolution': _res,
                  }),
          child: Text(_range.empty ? '请更换工作流' : '提交生成'),
        ),
      ],
    );
  }
}
