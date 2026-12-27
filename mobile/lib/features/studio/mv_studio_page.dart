import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/request_builders.dart';
import '../shared/widgets.dart';
import 'media_pick.dart';
import 'studio_state.dart';

/// MV 工作室：选音频 → 分析音乐段落 → 编辑段落与主题 → 创建 MV 项目
class MvStudioPage extends ConsumerStatefulWidget {
  const MvStudioPage({super.key});

  @override
  ConsumerState<MvStudioPage> createState() => _MvStudioPageState();
}

class _MvStudioPageState extends ConsumerState<MvStudioPage> {
  List<AssetItem> _audios = [];
  bool _loadingAudios = true;
  String _audioErr = '';
  AssetItem? _audio;
  MvAnalysis? _analysis;
  List<MvSegment> _segments = [];
  final _nameCtrl = TextEditingController();
  final _conceptCtrl = TextEditingController();
  final _styleCtrl = TextEditingController();
  String _busy = '';
  String _err = '';
  Map<String, dynamic>? _created;

  @override
  void initState() {
    super.initState();
    _loadAudios();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _conceptCtrl.dispose();
    _styleCtrl.dispose();
    super.dispose();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _loadAudios() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loadingAudios = true;
      _audioErr = '';
    });
    try {
      final all = await api.assetsList();
      if (!mounted) return;
      setState(() {
        _audios = all.where((a) => a.isAudio && a.mediaPath.isNotEmpty).toList();
        _loadingAudios = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadingAudios = false;
        _audioErr = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _uploadLocalAudio() async {
    if (_busy.isNotEmpty) return;
    try {
      final p = await pickAnyFile(exts: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac']);
      if (p == null || !mounted) return;
      setState(() => _busy = 'upload');
      final api = ref.read(apiProvider)!;
      final pid = ref.read(studioPrefsProvider).projectId;
      final r = await api.assetUploadBytes(p.bytes, p.name, kind: 'AUD', projectId: pid, name: p.name.replaceAll(RegExp(r'\.[^.]+$'), ''));
      final a = AssetItem.fromJson(asMap(r['asset']));
      if (!mounted) return;
      await _loadAudios();
      if (mounted) {
        setState(() {
          _audio = a;
          _analysis = null;
          _segments = [];
        });
        _toast('音频已上传并登记为音频素材');
      }
    } catch (e) {
      _toast('上传失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _pickAudio() async {
    final picked = await showAppSheet<AssetItem>(
      context,
      title: '选择音频素材',
      child: _loadingAudios
          ? const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator()))
          : _audioErr.isNotEmpty
              ? Text(_audioErr, style: const TextStyle(color: AppColors.danger))
              : _audios.isEmpty
                  ? const Padding(padding: EdgeInsets.all(8), child: Text('素材库暂无音频素材；可先用「上传本地音频」。', style: TextStyle(color: AppColors.muted)))
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      children: _audios.take(80).map((a) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.audiotrack_rounded, color: AppColors.accent),
                            title: Text(a.name.isEmpty ? '未命名音频' : a.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                            subtitle: Text(a.summary, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                            onTap: () => Navigator.of(context).pop(a),
                          )).toList(),
                    ),
    );
    if (picked != null && mounted) {
      setState(() {
        _audio = picked;
        _analysis = null;
        _segments = [];
      });
    }
  }

  Future<void> _analyze() async {
    final a = _audio;
    if (a == null || _busy.isNotEmpty) return;
    setState(() {
      _busy = 'analyze';
      _err = '';
    });
    try {
      final res = await ref.read(apiProvider)!.mvAnalyze(a.id);
      if (!mounted) return;
      setState(() {
        _analysis = res;
        _segments = res.segments.map((s) => MvSegment(idx: s.idx, start: s.start, end: s.end)).toList();
        if (_nameCtrl.text.trim().isEmpty) _nameCtrl.text = '${res.name.isEmpty ? a.name : res.name} · MV';
        _busy = '';
      });
      _toast('已分析出 ${res.segments.length} 个音乐段落（方法：${res.method.isEmpty ? 'silence' : res.method}）');
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = '';
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  double get _totalDur {
    final d = _analysis?.duration ?? 0;
    if (d > 0) return d;
    var m = 0.0;
    for (final s in _segments) {
      if (s.end > m) m = s.end;
    }
    return m;
  }

  void _tune(MvSegment s, bool isStart, double delta) {
    final dur = _totalDur > 0 ? _totalDur : 1e6;
    setState(() {
      if (isStart) {
        s.start = (s.start + delta).clamp(0.0, (s.end - 1.0).clamp(0.0, dur)).toDouble();
      } else {
        s.end = (s.end + delta).clamp((s.start + 1.0).clamp(0.0, dur), dur).toDouble();
      }
      s.start = double.parse(s.start.toStringAsFixed(2));
      s.end = double.parse(s.end.toStringAsFixed(2));
    });
  }

  void _addSegment() {
    final dur = _totalDur;
    if (dur <= 1) {
      _toast('请先分析音频，得到总时长后再添加段落');
      return;
    }
    final lastEnd = _segments.isEmpty ? 0.0 : _segments.last.end;
    if (lastEnd >= dur - 0.9) {
      _toast('已到音频末尾，无法再新增段落');
      return;
    }
    final end = (lastEnd + 4.0).clamp(lastEnd + 1.0, dur).toDouble();
    setState(() {
      _segments.add(MvSegment(idx: _segments.length + 1, start: lastEnd, end: double.parse(end.toStringAsFixed(2))));
    });
  }

  void _removeSegment(int i) {
    setState(() {
      _segments.removeAt(i);
      for (var k = 0; k < _segments.length; k++) {
        _segments[k].idx = k + 1;
      }
    });
  }

  Future<void> _create() async {
    final a = _audio;
    if (a == null || _busy.isNotEmpty) return;
    if (_segments.isEmpty) {
      _toast('请先分析音乐段落或手动新增段落');
      return;
    }
    final dur = _totalDur;
    for (final s in _segments) {
      if (!(s.start >= 0 && s.end >= s.start + 1.0 && (dur <= 0 || s.end <= dur + 0.001))) {
        _toast('段落 ${s.idx} 不合法：需满足 0 ≤ 开始，结束 ≥ 开始+1 秒且不超过音频总时长');
        return;
      }
    }
    setState(() => _busy = 'create');
    try {
      final notes = _segments.where((s) => s.note.trim().isNotEmpty).toList();
      var concept = _conceptCtrl.text.trim();
      if (notes.isNotEmpty) {
        final appendix = notes.map((s) => '段${s.idx}：${s.note.trim()}').join('；');
        concept = concept.isEmpty ? appendix : '$concept | $appendix';
      }
      final body = buildMvCreateBody(
        assetId: a.id,
        segments: _segments,
        name: _nameCtrl.text,
        concept: concept,
        style: _styleCtrl.text,
        projectId: ref.read(studioPrefsProvider).projectId,
      );
      final r = await ref.read(apiProvider)!.mvCreate(body);
      if (!mounted) return;
      setState(() {
        _created = r;
        _busy = '';
      });
      _toast('MV 项目已创建：${asInt(r['count'])} 个音乐段落镜头');
    } catch (e) {
      if (!mounted) return;
      setState(() => _busy = '');
      _toast('创建失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _genPrompts() async {
    final pid = asStr(_created?['project_id']);
    if (pid.isEmpty || _busy.isNotEmpty) return;
    setState(() => _busy = 'prompt');
    try {
      final r = await ref.read(apiProvider)!.mvPrompt(pid, scriptId: asStr(_created?['script_id']));
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '生成 MV 提示词',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(r['task_id'] != null ? '已提交 MV 提示词生成任务（任务 ID：${r['task_id']}）' : '已提交 MV 提示词生成', style: const TextStyle(fontSize: 13)),
            const SizedBox(height: 8),
            OutlinedButton(onPressed: () => context.push('/tasks'), child: const Text('查看任务中心')),
          ],
        ),
      );
    } catch (e) {
      _toast('生成提示词失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final headers = media?.headers ?? const <String, String>{};
    final a = _audio;
    final created = _created;
    return Scaffold(
      appBar: AppBar(title: const Text('MV 创作')),
      bottomNavigationBar: created != null
          ? null
          : BottomPrimaryBar(
              label: a == null ? '请先选择音频素材' : (_segments.isEmpty ? '分析音乐段落' : '创建 MV 项目（${_segments.length} 段）'),
              loading: _busy == 'analyze' || _busy == 'create',
              onPressed: _busy.isNotEmpty
                  ? null
                  : (a == null
                      ? _pickAudio
                      : (_segments.isEmpty ? _analyze : _create)),
            ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 30),
        children: [
          _stepTitle('1', '选择音频'),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (a == null)
                  const Text('从素材库选择音频，或上传本地音频（mp3 / wav / m4a / flac / ogg，最大 25MB）。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))
                else
                  Row(children: [
                    const Icon(Icons.audiotrack_rounded, color: AppColors.accent, size: 22),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(a.name.isEmpty ? '未命名音频' : a.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                        Text('${a.kindLabel}${_totalDur > 0 ? ' · 总时长 ${_totalDur.toStringAsFixed(1)}s' : ''}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                      ]),
                    ),
                    if (a.mediaPath.isNotEmpty) MiniAudioPlayer(url: media?.asset(a.id) ?? '', headers: headers),
                  ]),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: OutlinedButton.icon(onPressed: _busy.isEmpty ? _pickAudio : null, icon: const Icon(Icons.library_music_outlined, size: 17), label: const Text('从素材库选择'))),
                  const SizedBox(width: 8),
                  Expanded(child: OutlinedButton.icon(onPressed: _busy.isEmpty ? _uploadLocalAudio : null, icon: _busy == 'upload' ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.upload_file_rounded, size: 17), label: const Text('上传本地音频'))),
                ]),
              ],
            ),
          ),
          const SizedBox(height: 14),
          _stepTitle('2', '分析音乐段落'),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_analysis == null)
                  const Text('点击下方「分析音乐段落」按静音间隔自动分段（无法检测时按均分），之后可逐段微调起止秒。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))
                else
                  Text('识别到 ${_segments.length} 段 · 总时长 ${_analysis!.duration.toStringAsFixed(1)}s · 方法 ${_analysis!.method.isEmpty ? 'silence' : _analysis!.method}', style: const TextStyle(fontSize: 12.5, color: AppColors.accent)),
                const SizedBox(height: 8),
                OutlinedButton.icon(onPressed: a == null || _busy.isNotEmpty ? null : _analyze, icon: _busy == 'analyze' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.graphic_eq_rounded, size: 17), label: Text(_busy == 'analyze' ? '分析中…' : (_analysis == null ? '分析音乐段落' : '重新分析'))),
                if (_err.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_err, style: const TextStyle(fontSize: 12.5, color: AppColors.danger))),
              ],
            ),
          ),
          if (_segments.isNotEmpty) ...[
            const SizedBox(height: 14),
            _stepTitle('3', '段落编辑（${_segments.length} 段）'),
            ...List.generate(_segments.length, (i) {
              final s = _segments[i];
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Container(
                  padding: const EdgeInsets.all(10),
                  decoration: cardDecoration(),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(children: [
                        Container(
                          width: 26,
                          height: 26,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(8)),
                          child: Text('${s.idx}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.accent)),
                        ),
                        const SizedBox(width: 8),
                        Text('${s.duration.toStringAsFixed(1)}s', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                        const Spacer(),
                        if (s.idx > 1 || _segments.length > 1)
                          IconButton(
                            tooltip: '删除本段',
                            visualDensity: VisualDensity.compact,
                            constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                            onPressed: () => _removeSegment(i),
                            icon: const Icon(Icons.delete_outline_rounded, size: 18, color: AppColors.danger),
                          ),
                      ]),
                      const SizedBox(height: 4),
                      Row(children: [
                        const SizedBox(width: 52, child: Text('开始', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                        IconButton(visualDensity: VisualDensity.compact, constraints: const BoxConstraints(minWidth: 36, minHeight: 36), onPressed: () => _tune(s, true, -0.5), icon: const Icon(Icons.remove_circle_outline_rounded, size: 19)),
                        SizedBox(width: 62, child: Text('${s.start.toStringAsFixed(1)}s', textAlign: TextAlign.center, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700))),
                        IconButton(visualDensity: VisualDensity.compact, constraints: const BoxConstraints(minWidth: 36, minHeight: 36), onPressed: () => _tune(s, true, 0.5), icon: const Icon(Icons.add_circle_outline_rounded, size: 19)),
                        const Spacer(),
                        if (a != null && a.mediaPath.isNotEmpty) MiniAudioPlayer(url: media?.asset(a.id) ?? '', headers: headers, startAt: s.start),
                      ]),
                      Row(children: [
                        const SizedBox(width: 52, child: Text('结束', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                        IconButton(visualDensity: VisualDensity.compact, constraints: const BoxConstraints(minWidth: 36, minHeight: 36), onPressed: () => _tune(s, false, -0.5), icon: const Icon(Icons.remove_circle_outline_rounded, size: 19)),
                        SizedBox(width: 62, child: Text('${s.end.toStringAsFixed(1)}s', textAlign: TextAlign.center, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700))),
                        IconButton(visualDensity: VisualDensity.compact, constraints: const BoxConstraints(minWidth: 36, minHeight: 36), onPressed: () => _tune(s, false, 0.5), icon: const Icon(Icons.add_circle_outline_rounded, size: 19)),
                      ]),
                      const SizedBox(height: 4),
                      TextFormField(
                        initialValue: s.note,
                        maxLines: 2,
                        onChanged: (v) => s.note = v,
                        decoration: const InputDecoration(hintText: '本段文案 / 画面提示（可选，创建时并入 MV 主题概念）', isDense: true),
                      ),
                    ],
                  ),
                ),
              );
            }),
            Row(children: [
              Text('共 ${_segments.length} 段 · 总时长 ${_totalDur.toStringAsFixed(1)}s', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
              const Spacer(),
              TextButton.icon(onPressed: _addSegment, icon: const Icon(Icons.add_rounded, size: 18), label: const Text('新增段落')),
            ]),
            const SizedBox(height: 8),
            _stepTitle('4', '主题与命名'),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: cardDecoration(),
              child: Column(children: [
                TextField(controller: _nameCtrl, decoration: const InputDecoration(labelText: 'MV 名称', hintText: '例如：雨夜独白 · MV')),
                const SizedBox(height: 8),
                TextField(controller: _conceptCtrl, minLines: 2, maxLines: 4, decoration: const InputDecoration(labelText: '主题概念 concept', hintText: '例如：失恋后的雨夜独白，情绪从压抑到释怀')),
                const SizedBox(height: 8),
                TextField(controller: _styleCtrl, decoration: const InputDecoration(labelText: '画面风格 style', hintText: '例如：电影感写实，冷青色调，手持镜头')),
              ]),
            ),
            const SizedBox(height: 10),
            FilledButton.icon(
              onPressed: _busy.isNotEmpty ? null : _create,
              icon: _busy == 'create' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.music_video_rounded),
              label: const Text('创建 MV 项目'),
            ),
          ],
          if (created != null) ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: cardDecoration(borderColor: AppColors.ok.withValues(alpha: 0.5)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(children: [
                    const Icon(Icons.check_circle_rounded, color: AppColors.ok),
                    const SizedBox(width: 8),
                    Expanded(child: Text('MV 项目已创建（${asInt(created['count'])} 个镜头）', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800))),
                  ]),
                  const SizedBox(height: 8),
                  Text('project_id：${asStr(created['project_id'])}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted, fontFamily: 'monospace')),
                  const SizedBox(height: 10),
                  Row(children: [
                    Expanded(child: OutlinedButton.icon(onPressed: _busy.isNotEmpty ? null : _genPrompts, icon: _busy == 'prompt' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_awesome_rounded, size: 17), label: const Text('生成 MV 提示词'))),
                    const SizedBox(width: 8),
                    Expanded(child: FilledButton.icon(onPressed: () => context.push('/p/${asStr(created['project_id'])}'), icon: const Icon(Icons.folder_open_rounded, size: 17), label: const Text('进入项目工作台'))),
                  ]),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _stepTitle(String n, String t) => Padding(
        padding: const EdgeInsets.only(bottom: 6, left: 2),
        child: Row(children: [
          Container(width: 22, height: 22, alignment: Alignment.center, decoration: const BoxDecoration(gradient: AppColors.brandGradient, shape: BoxShape.circle), child: Text(n, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Colors.white))),
          const SizedBox(width: 8),
          Text(t, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
        ]),
      );
}
