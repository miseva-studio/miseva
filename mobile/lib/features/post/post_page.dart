import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';
import '../studio/media_pick.dart';

/// 独立路由页（从镜头详情「去配音 / 后期」进入，可预选镜头）
class PostPage extends ConsumerWidget {
  final String pid;
  final List<ScriptItem> scripts;
  final String initialShotId;
  const PostPage({super.key, required this.pid, this.scripts = const [], this.initialShotId = ''});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      appBar: AppBar(title: const Text('后期声音')),
      body: PostTab(pid: pid, scripts: scripts, initialShotId: initialShotId),
    );
  }
}

class PostTab extends ConsumerStatefulWidget {
  final String pid;
  final List<ScriptItem> scripts;
  final String initialShotId;
  const PostTab({super.key, required this.pid, this.scripts = const [], this.initialShotId = ''});

  @override
  ConsumerState<PostTab> createState() => _PostTabState();
}

class _PostTabState extends ConsumerState<PostTab> {
  static const _kindOptions = [('music', '配乐'), ('ambience', '环境音 / 音效')];
  static const _langs = ['zh', 'en', 'ja', 'auto'];

  int _sub = 0;
  bool _loading = true;
  String _err = '';
  String _busy = '';
  List<ScriptItem> _scripts = [];
  int _scriptIdx = 0;
  List<ShotItem> _shots = [];
  String _shotId = '';
  Map<String, dynamic> _shotView = {};
  int _voiceSubIdx = 0;

  // 配音表单
  List<Map<String, dynamic>> _ttsWfs = [];
  String _ttsWf = '';
  final _voiceTextCtrl = TextEditingController();
  final _toneCtrl = TextEditingController();
  double _rate = 0;
  double _strength = 1.0;
  final _seedCtrl = TextEditingController();
  String _lang = 'zh';
  String _subtitleExport = 'none';
  bool _keepOriginal = true;
  bool _keepResolution = false;

  // 音效配乐
  List<Map<String, dynamic>> _audioWfs = [];
  String _audioWf = '';
  String _audioKind = 'music';
  String _audioScope = 'project';
  final _audioPromptCtrl = TextEditingController();
  double _audioSeconds = 10;

  // 混音字幕
  Map<String, dynamic> _scriptPost = {};
  Map<String, dynamic> _projectPost = {};
  String _srtText = '';
  String _srtFormat = 'srt';
  Map<String, dynamic>? _fonts;

  TaskItem? _task;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _scripts = widget.scripts;
    _shotId = widget.initialShotId;
    _init();
  }

  @override
  void dispose() {
    _poll?.cancel();
    _voiceTextCtrl.dispose();
    _toneCtrl.dispose();
    _seedCtrl.dispose();
    _audioPromptCtrl.dispose();
    super.dispose();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _init() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      if (_scripts.isEmpty) {
        final sc = await api.scripts(widget.pid);
        _scripts = sc;
      }
      final res = await Future.wait<dynamic>([
        api.ttsWorkflows(),
        api.audioWorkflows(),
        api.projectPost(widget.pid),
        if (_scripts.isNotEmpty) api.shots(widget.pid, scriptId: _scripts.first.id) else Future.value(<ShotItem>[]),
        api.subtitleFonts(),
      ]);
      if (!mounted) return;
      setState(() {
        _ttsWfs = (res[0] as List).cast<Map<String, dynamic>>();
        _audioWfs = (res[1] as List).cast<Map<String, dynamic>>();
        _projectPost = asMap(res[2]);
        _shots = (res[3] as List).cast<ShotItem>();
        _fonts = asMap(res[4]);
        _ttsWf = _ttsWfs.where((w) => asBool(w['runnable'], true)).map((w) => asStr(w['id'])).firstWhere((e) => e.isNotEmpty, orElse: () => _ttsWfs.isNotEmpty ? asStr(_ttsWfs.first['id']) : '');
        _audioWf = _audioWfs.where((w) => asBool(w['runnable'], true)).map((w) => asStr(w['id'])).firstWhere((e) => e.isNotEmpty, orElse: () => '');
        if (_shotId.isEmpty && _shots.isNotEmpty) _shotId = _shots.first.id;
        _loading = false;
      });
      if (_scriptIdx < _scripts.length) await _loadScriptPost();
      if (_shotId.isNotEmpty) await _loadShotView();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _loadScriptPost() async {
    if (_scripts.isEmpty) return;
    final sc = _scripts[_scriptIdx.clamp(0, _scripts.length - 1)];
    try {
      final r = await ref.read(apiProvider)!.scriptPost(sc.id);
      final srtR = await ref.read(apiProvider)!.scriptSrt(sc.id, format: _srtFormat);
      if (!mounted) return;
      setState(() {
        _scriptPost = r;
        _srtText = asStr(srtR['text'] ?? srtR['srt']);
      });
    } catch (_) {}
  }

  Future<void> _loadShotView() async {
    if (_shotId.isEmpty) return;
    try {
      final r = await ref.read(apiProvider)!.shotPost(_shotId);
      if (!mounted) return;
      setState(() {
        _shotView = r;
        _voiceSubIdx = 0;
      });
      _syncLineToForm(_voiceSubIdx);
    } catch (_) {}
  }

  List<Map<String, dynamic>> get _lines => asMapList(asMap(_shotView['dialogue'])['lines']);

  void _syncLineToForm(int idx) {
    final lines = _lines;
    if (idx < 0 || idx >= lines.length) return;
    final l = lines[idx];
    _voiceTextCtrl.text = asStr(l['text']);
    _toneCtrl.text = asStr(l['tone']);
    _lang = asStr(l['kind']) == 'narration' ? _lang : _lang;
    setState(() {});
  }

  Future<void> _selectScript(int i) async {
    setState(() {
      _scriptIdx = i;
      _shots = [];
      _shotId = '';
      _shotView = {};
      _srtText = '';
    });
    final api = ref.read(apiProvider)!;
    try {
      final shots = await api.shots(widget.pid, scriptId: _scripts[i].id);
      if (!mounted) return;
      setState(() {
        _shots = shots;
        if (_shots.isNotEmpty) _shotId = _shots.first.id;
      });
      await _loadScriptPost();
      if (_shotId.isNotEmpty) await _loadShotView();
    } catch (e) {
      _toast('加载本集镜头失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _selectShot(String sid) async {
    setState(() => _shotId = sid);
    await _loadShotView();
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
            _toast('任务完成');
            if (_shotId.isNotEmpty) _loadShotView();
            _loadScriptPost();
          } else if (_task!.isFailed) {
            _toast('任务失败：${_task!.error}');
          }
        }
      } catch (_) {}
    });
  }

  // ---------------- 配音 ----------------
  Future<void> _voiceGenerate() async {
    if (_busy.isNotEmpty || _shotId.isEmpty) return;
    final lines = _lines;
    if (lines.isEmpty) {
      _toast('本段没有对白，可先到镜头详情补充对白，或使用「上传配音」');
      return;
    }
    if (_voiceTextCtrl.text.trim().isEmpty) {
      _toast('请填写配音文本');
      return;
    }
    if (_ttsWf.isEmpty) {
      _toast('没有可用的配音工作流');
      return;
    }
    setState(() => _busy = 'voice');
    try {
      final body = <String, dynamic>{
        'idx': asInt(lines[_voiceSubIdx.clamp(0, lines.length - 1)]['idx']),
        'text': _voiceTextCtrl.text.trim(),
        'tone': _toneCtrl.text.trim(),
        'rate': _rate.round(),
        'strength': double.parse(_strength.toStringAsFixed(2)),
        'workflow_id': _ttsWf,
        'lang': _lang,
        'subtitle_export': _subtitleExport,
        'burn_subtitles': _subtitleExport == 'burn',
        'embed_subtitles': _subtitleExport == 'soft',
        'keep_original': _keepOriginal,
        'keep_resolution': _keepResolution,
      };
      if (_seedCtrl.text.trim().isNotEmpty) body['seed'] = int.tryParse(_seedCtrl.text.trim()) ?? 0;
      final r = await ref.read(apiProvider)!.voiceGenerate(_shotId, body);
      _toast('配音任务已提交');
      final tid = asStr(r['task_id']);
      if (tid.isNotEmpty) _startPoll(tid);
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (e is! ApiException || !e.isPaymentRequired) _toast('提交失败：$msg');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _voiceUpload(int idx) async {
    if (_shotId.isEmpty) return;
    try {
      final p = await pickAnyFile(exts: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'aac']);
      if (p == null || !mounted) return;
      setState(() => _busy = 'vup');
      await ref.read(apiProvider)!.voiceUpload(_shotId, p.bytes, p.name, idx: idx);
      _toast('配音已上传并绑定到第 ${idx + 1} 句');
      await _loadShotView();
    } catch (e) {
      _toast('上传失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _voiceClear(int idx) async {
    if (_shotId.isEmpty || _busy.isNotEmpty) return;
    try {
      await ref.read(apiProvider)!.voiceSet(_shotId, action: 'clear', idx: idx);
      _toast('已清除第 ${idx + 1} 句配音');
      await _loadShotView();
    } catch (e) {
      _toast('清除失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _transcribe() async {
    if (_shotId.isEmpty || _busy.isNotEmpty) return;
    setState(() => _busy = 'asr');
    try {
      final r = await ref.read(apiProvider)!.postTranscribe(_shotId);
      if (!mounted) return;
      final txt = asStr(r['text'] ?? r['transcript'] ?? asStr(asMap(r['result'])['text']));
      await showAppSheet<void>(
        context,
        title: '视频转写台词',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (txt.trim().isNotEmpty) ...[
              Container(padding: const EdgeInsets.all(10), decoration: cardDecoration(), child: SelectableText(txt, style: const TextStyle(fontSize: 13, height: 1.55))),
              const SizedBox(height: 8),
              FilledButton(
                onPressed: () {
                  setState(() => _voiceTextCtrl.text = txt);
                  Navigator.of(context).pop();
                  _toast('已填入配音文本框');
                },
                child: const Text('填入配音文本'),
              ),
            ] else
              Text(r.toString(), style: const TextStyle(fontSize: 12, height: 1.5)),
          ],
        ),
      );
      await _loadShotView();
    } catch (e) {
      _toast('转写失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  // ---------------- 音效配乐 ----------------
  Future<void> _audioGenerate() async {
    if (_busy.isNotEmpty) return;
    if (_audioPromptCtrl.text.trim().isEmpty) {
      _toast('请先填写${_audioKind == 'music' ? '配乐' : '环境音'}提示词');
      return;
    }
    if (_audioWf.isEmpty) {
      _toast('没有可用的音频工作流（请检查音频工作流是否可运行）');
      return;
    }
    if (_audioScope == 'shot' && _shotId.isEmpty) {
      _toast('请先选择镜头');
      return;
    }
    setState(() => _busy = 'audio');
    try {
      final body = <String, dynamic>{
        'kind': _audioKind,
        'prompt': _audioPromptCtrl.text.trim(),
        'seconds': _audioSeconds.round(),
        'workflow_id': _audioWf,
      };
      final api = ref.read(apiProvider)!;
      final r = _audioScope == 'shot' ? await api.audioGenerateShot(_shotId, body) : await api.audioGenerateProject(widget.pid, body);
      _toast('音频任务已提交（${_audioKind == 'music' ? '配乐' : '环境音'} ${_audioSeconds.round()}s）');
      final tid = asStr(r['task_id']);
      if (tid.isNotEmpty) _startPoll(tid);
    } catch (e) {
      _toast('提交失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  List<String> _collectPrompts(dynamic raw, {String keyHint = ''}) {
    final out = <String>[];
    void walk(dynamic v, String key) {
      if (v is Map) {
        v.forEach((k, val) => walk(val, k.toString()));
      } else if (v is List) {
        for (final e in v) {
          walk(e, key);
        }
      } else if (v is String) {
        final t = v.trim();
        if (t.length >= 4 && (key.toLowerCase().contains('prompt') || keyHint.isNotEmpty) && !out.contains(t)) out.add(t);
      }
    }

    walk(raw, keyHint);
    return out;
  }

  Future<void> _derive(String scope) async {
    if (_busy.isNotEmpty) return;
    if (scope == 'shot' && _shotId.isEmpty) {
      _toast('请先选择镜头');
      return;
    }
    setState(() => _busy = 'derive');
    try {
      final api = ref.read(apiProvider)!;
      final r = scope == 'shot' ? await api.deriveSoundShot(_shotId) : await api.deriveSoundProject(widget.pid, scriptId: _scripts.isEmpty ? '' : _scripts[_scriptIdx].id);
      final prompts = _collectPrompts(r);
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: 'AI 推导音效 / 配乐建议',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (prompts.isEmpty) const Text('没有推导出可用的提示词（可先完善镜头提示词后再试）', style: TextStyle(color: AppColors.muted)),
            ...prompts.take(8).map((p) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: InkWell(
                    onTap: () {
                      setState(() => _audioPromptCtrl.text = p);
                      Navigator.of(context).pop();
                      _toast('已填入提示词，可点「生成」提交');
                    },
                    child: Container(
                      padding: const EdgeInsets.all(10),
                      decoration: cardDecoration(radius: 10),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(p, maxLines: 4, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, height: 1.45)),
                        const SizedBox(height: 4),
                        const Text('点按填入提示词', style: TextStyle(fontSize: 10.5, color: AppColors.accent)),
                      ]),
                    ),
                  ),
                )),
            const Padding(padding: EdgeInsets.only(top: 4), child: Text('推导结果已写回镜头后期设置（已有自定义提示词不覆盖）。', style: TextStyle(fontSize: 11.5, color: AppColors.muted))),
          ],
        ),
      );
      await _loadShotView();
      await _loadScriptPost();
    } catch (e) {
      _toast('推导失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  // ---------------- 混音 / 字幕 ----------------
  Future<void> _applyProjectPost() async {
    if (_scripts.isEmpty || _busy.isNotEmpty) return;
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('本集跟随整集设置'),
        content: const Text('让本集所有镜头跟随项目级后期设置（配乐 / 环境音）？确定？'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('应用')),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    setState(() => _busy = 'apply');
    try {
      final r = await ref.read(apiProvider)!.projectPostApply(widget.pid, scope: 'episode', scriptId: _scripts[_scriptIdx].id);
      _toast('已让 ${asInt(r['updated'])} 个镜头跟随整集设置');
      await _loadScriptPost();
    } catch (e) {
      _toast('应用失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _mix() async {
    if (_scripts.isEmpty || _busy.isNotEmpty) return;
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('执行混音'),
        content: const Text('把本集已采用成片 + 逐句配音 + 配乐 + 环境音（可选字幕）合成为混音成片？\n请确认已为各段采用成片，否则会被跳过。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('开始混音')),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    setState(() => _busy = 'mix');
    try {
      final r = await ref.read(apiProvider)!.mixScript(_scripts[_scriptIdx].id, {
        'subtitle_export': _subtitleExport,
      });
      _toast('混音任务已提交（${asInt(r['count'])} 段）');
      final tid = asStr(r['task_id']);
      if (tid.isNotEmpty) _startPoll(tid);
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (e is! ApiException || !e.isPaymentRequired) _toast('混音失败：$msg');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _loadSrt() async {
    if (_scripts.isEmpty) return;
    try {
      final r = await ref.read(apiProvider)!.scriptSrt(_scripts[_scriptIdx].id, format: _srtFormat);
      setState(() => _srtText = asStr(r['text'] ?? r['srt']));
      _toast('已生成 ${_srtFormat.toUpperCase()} 字幕（${asInt(r['count'])} 条）');
    } catch (e) {
      _toast('读取字幕失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _shareSrt() async {
    if (_srtText.trim().isEmpty) {
      _toast('请先生成字幕');
      return;
    }
    try {
      final fp = '${Directory.systemTemp.path}/miseva_episode_${DateTime.now().millisecondsSinceEpoch}.$_srtFormat';
      await File(fp).writeAsString(_srtText);
      await SharePlus.instance.share(ShareParams(files: [XFile(fp)], text: '本集字幕（$_srtFormat）'));
    } catch (e) {
      _toast('分享失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final perms = ref.watch(permissionsProvider);
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 14, 4),
          child: SegmentedButton<int>(
            segments: const [
              ButtonSegment(value: 0, label: Text('配音', style: TextStyle(fontSize: 12.5))),
              ButtonSegment(value: 1, label: Text('音效配乐', style: TextStyle(fontSize: 12.5))),
              ButtonSegment(value: 2, label: Text('混音字幕', style: TextStyle(fontSize: 12.5))),
            ],
            selected: {_sub},
            onSelectionChanged: (s) => setState(() => _sub = s.first),
          ),
        ),
        if (_scripts.length > 1)
          SizedBox(
            height: 42,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
              itemCount: _scripts.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, i) {
                final on = _scriptIdx == i;
                return ChoiceChip(
                  label: Text('第 ${i + 1} 集 · ${_scripts[i].title}', style: const TextStyle(fontSize: 11.5)),
                  selected: on,
                  selectedColor: AppColors.primary.withValues(alpha: 0.35),
                  visualDensity: VisualDensity.compact,
                  onSelected: (_) => _selectScript(i),
                );
              },
            ),
          ),
        Expanded(
          child: _loading
              ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 46, radius: 12), SizedBox(height: 10), SkeletonBox(height: 160, radius: 16)])
              : _err.isNotEmpty
                  ? ErrorRetry(message: _err, onRetry: _init)
                  : _sub == 0
                      ? _buildVoice(media, perms.canWrite)
                      : _sub == 1
                          ? _buildAudio(media, perms.canWrite)
                          : _buildMix(media, perms.canWrite),
        ),
      ],
    );
  }

  Widget _shotPicker() {
    if (_shots.isEmpty) {
      return const Padding(padding: EdgeInsets.all(12), child: Text('本集还没有镜头（请先在剧本大纲解析分段生成分镜）', style: TextStyle(fontSize: 12.5, color: AppColors.muted)));
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 2, 14, 4),
      child: Row(children: [
        const Icon(Icons.movie_filter_outlined, size: 18, color: AppColors.accent),
        const SizedBox(width: 6),
        Expanded(
          child: DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              value: _shots.any((s) => s.id == _shotId) ? _shotId : _shots.first.id,
              isExpanded: true,
              isDense: true,
              items: _shots
                  .map((s) => DropdownMenuItem(
                        value: s.id,
                        child: Text('#${s.idx + 1} ${s.title.isEmpty ? '镜头' : s.title}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                      ))
                  .toList(),
              onChanged: (v) {
                if (v != null) _selectShot(v);
              },
            ),
          ),
        ),
        if (_shotId.isNotEmpty) Text('#${(_shots.where((s) => s.id == _shotId).map((s) => s.idx + 1).firstOrNull ?? 0)}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
      ]),
    );
  }

  Widget _taskCard(dynamic media) {
    final t = _task;
    if (t == null) return const SizedBox();
    final color = t.isDone ? AppColors.ok : (t.isFailed ? AppColors.danger : AppColors.accent);
    final assetId = asStr(t.result['asset_id']);
    final urlRaw = asStr(t.result['url'] ?? asStr(asMap(t.result['post_bound'])['url']));
    final videoPath = asStr(t.result['audio'] ?? '');
    final audioUrl = media?.resolve(urlRaw) ?? '';
    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.all(12),
      decoration: cardDecoration(borderColor: color.withValues(alpha: 0.4)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            Icon(t.isDone ? Icons.check_circle_outline_rounded : (t.isFailed ? Icons.error_outline_rounded : Icons.hourglass_top_rounded), size: 18, color: color),
            const SizedBox(width: 8),
            Expanded(child: Text(t.isDone ? '任务完成' : (t.isFailed ? '任务失败' : '任务进行中 ${t.progress}%'), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: color))),
            Text(t.type, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
          ]),
          if (t.isRunning) Padding(padding: const EdgeInsets.only(top: 6), child: ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: t.progress <= 0 ? null : (t.progress / 100).clamp(0.0, 1.0), minHeight: 5, backgroundColor: AppColors.cardAlt))),
          if (t.isFailed && t.error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(t.error, style: const TextStyle(fontSize: 12, color: AppColors.danger, height: 1.45))),
          if (t.isDone && audioUrl.isNotEmpty && !audioUrl.contains('.mp4'))
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Row(children: [
                MiniAudioPlayer(url: audioUrl, headers: media?.headers ?? const {}),
                const SizedBox(width: 6),
                const Expanded(child: Text('音频结果试听', style: TextStyle(fontSize: 12, color: AppColors.muted))),
              ]),
            ),
          if (t.isDone && assetId.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: ClipRRect(borderRadius: BorderRadius.circular(12), child: VideoCard(url: media?.asset(assetId) ?? '', headers: media?.headers ?? const {}, radius: 12)),
            )
          else if (t.isDone && videoPath.isNotEmpty)
            Padding(padding: const EdgeInsets.only(top: 6), child: Text('结果文件：$videoPath', style: const TextStyle(fontSize: 11.5, color: AppColors.muted))),
        ],
      ),
    );
  }

  // ---------------- 配音子页 ----------------
  Widget _buildVoice(dynamic media, bool canWrite) {
    final lines = _lines;
    final headers = media?.headers as Map<String, String>? ?? const <String, String>{};
    final toneOptions = (_shotView['tone_options'] is List ? (_shotView['tone_options'] as List) : const []).map((e) => e.toString()).toList();
    return ListView(
      padding: const EdgeInsets.fromLTRB(0, 2, 0, 30),
      children: [
        _shotPicker(),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 4, 14, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: cardDecoration(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(children: [
                      const Text('逐句配音', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                      const Spacer(),
                      TextButton.icon(
                        onPressed: _shotId.isEmpty || _busy.isNotEmpty ? null : _transcribe,
                        icon: _busy == 'asr' ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.graphic_eq_rounded, size: 16),
                        label: const Text('视频转写台词', style: TextStyle(fontSize: 12.5)),
                      ),
                    ]),
                    if (lines.isEmpty)
                      const Padding(padding: EdgeInsets.only(top: 4), child: Text('本段还没有对白（可到镜头详情查看/编辑对白，或直接上传配音音频）', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)))
                    else
                      ...List.generate(lines.length, (i) {
                        final l = lines[i];
                        final on = i == _voiceSubIdx.clamp(0, lines.length - 1);
                        final voice = asMap(l['voice']);
                        final vurl = asStr(voice['url']);
                        return Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(10),
                            onTap: () {
                              setState(() => _voiceSubIdx = i);
                              _syncLineToForm(i);
                            },
                            child: Container(
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: on ? AppColors.primary.withValues(alpha: 0.12) : AppColors.cardAlt,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: on ? AppColors.accent : AppColors.border),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(children: [
                                    Text('#${i + 1}', style: const TextStyle(fontSize: 11, color: AppColors.accent, fontWeight: FontWeight.w700)),
                                    const SizedBox(width: 6),
                                    Expanded(child: Text('${asStr(l['speaker'], '未指定')}${asStr(l['tone']).isEmpty ? '' : '（${asStr(l['tone'])}）'}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted))),
                                    if (voice.isNotEmpty) Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1), decoration: BoxDecoration(color: AppColors.ok.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(5)), child: const Text('已配音', style: TextStyle(fontSize: 10, color: AppColors.ok))),
                                    const SizedBox(width: 4),
                                    InkWell(
                                      onTap: canWrite ? () => _voiceUpload(asInt(l['idx'])) : null,
                                      child: const Padding(padding: EdgeInsets.all(3), child: Icon(Icons.upload_file_rounded, size: 16, color: AppColors.accent)),
                                    ),
                                    if (voice.isNotEmpty)
                                      InkWell(
                                        onTap: canWrite ? () => _voiceClear(asInt(l['idx'])) : null,
                                        child: const Padding(padding: EdgeInsets.all(3), child: Icon(Icons.delete_outline_rounded, size: 16, color: AppColors.danger)),
                                      ),
                                  ]),
                                  const SizedBox(height: 3),
                                  Text(asStr(l['text']), style: const TextStyle(fontSize: 12.5, height: 1.45)),
                                  if (vurl.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: MiniAudioPlayer(url: media?.resolve(vurl) ?? '', headers: headers)),
                                ],
                              ),
                            ),
                          ),
                        );
                      }),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: cardDecoration(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('配音参数', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 8),
                    const Text('配音工作流', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 4),
                    _wfChips(_ttsWfs, _ttsWf, (v) => setState(() => _ttsWf = v)),
                    const SizedBox(height: 8),
                    TextField(controller: _voiceTextCtrl, enabled: canWrite, minLines: 2, maxLines: 4, decoration: const InputDecoration(labelText: '配音文本', isDense: true)),
                    const SizedBox(height: 8),
                    TextField(controller: _toneCtrl, enabled: canWrite, decoration: const InputDecoration(labelText: '语气 tone', hintText: '例如 温柔 / 急促 / 低沉', isDense: true)),
                    if (toneOptions.isNotEmpty) Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Wrap(spacing: 6, runSpacing: 4, children: toneOptions.take(8).map((t) => ActionChip(label: Text(t, style: const TextStyle(fontSize: 11)), onPressed: canWrite ? () => setState(() => _toneCtrl.text = t) : null, visualDensity: VisualDensity.compact)).toList()),
                    ),
                    const SizedBox(height: 6),
                    Row(children: [
                      const SizedBox(width: 52, child: Text('语速', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                      Expanded(child: Slider(value: _rate.clamp(-40, 60).toDouble(), min: -40, max: 60, divisions: 20, label: '${_rate.round()}', onChanged: canWrite ? (v) => setState(() => _rate = v) : null)),
                      SizedBox(width: 34, child: Text('${_rate.round()}', textAlign: TextAlign.right, style: const TextStyle(fontSize: 12))),
                    ]),
                    Row(children: [
                      const SizedBox(width: 52, child: Text('强度', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                      Expanded(child: Slider(value: _strength.clamp(0, 1).toDouble(), min: 0, max: 1, divisions: 20, label: _strength.toStringAsFixed(2), onChanged: canWrite ? (v) => setState(() => _strength = v) : null)),
                      SizedBox(width: 34, child: Text(_strength.toStringAsFixed(2), textAlign: TextAlign.right, style: const TextStyle(fontSize: 12))),
                    ]),
                    Row(children: [
                      Expanded(child: TextField(controller: _seedCtrl, enabled: canWrite, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: '种子 seed（留空随机）', isDense: true))),
                      const SizedBox(width: 8),
                      Expanded(child: DropdownButtonFormField<String>(
                        // ignore: deprecated_member_use
                        value: _lang,
                        decoration: const InputDecoration(labelText: '语言 lang', isDense: true),
                        items: _langs.map((l) => DropdownMenuItem(value: l, child: Text(l, style: const TextStyle(fontSize: 13)))).toList(),
                        onChanged: canWrite ? (v) => setState(() => _lang = v ?? 'zh') : null,
                      )),
                    ]),
                    const SizedBox(height: 8),
                    const Text('字幕处理', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 4),
                    Wrap(spacing: 8, children: [
                      for (final o in const [('none', '不导出'), ('soft', '内嵌软字幕'), ('burn', '烧录进画面')])
                        ChoiceChip(label: Text(o.$2), selected: _subtitleExport == o.$1, onSelected: canWrite ? (_) => setState(() => _subtitleExport = o.$1) : null),
                    ]),
                    SwitchListTile(contentPadding: EdgeInsets.zero, dense: true, title: const Text('保留原声（keep_original）', style: TextStyle(fontSize: 12.5)), value: _keepOriginal, onChanged: canWrite ? (v) => setState(() => _keepOriginal = v) : null),
                    SwitchListTile(contentPadding: EdgeInsets.zero, dense: true, title: const Text('保持分辨率（keep_resolution）', style: TextStyle(fontSize: 12.5)), value: _keepResolution, onChanged: canWrite ? (v) => setState(() => _keepResolution = v) : null),
                    const SizedBox(height: 6),
                    FilledButton.icon(
                      onPressed: !canWrite || _busy.isNotEmpty || _shotId.isEmpty ? null : _voiceGenerate,
                      icon: _busy == 'voice' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.record_voice_over_rounded, size: 18),
                      label: const Text('生成配音（当前选中句）'),
                    ),
                  ],
                ),
              ),
              _taskCard(media),
            ],
          ),
        ),
      ],
    );
  }

  Widget _wfChips(List<Map<String, dynamic>> wfs, String sel, ValueChanged<String> onPick) {
    if (wfs.isEmpty) return const Text('暂无可用工作流', style: TextStyle(fontSize: 12, color: AppColors.danger));
    return Wrap(
      spacing: 8,
      runSpacing: 6,
      children: wfs.map((w) {
        final id = asStr(w['id']);
        final runnable = asBool(w['runnable'], true);
        return ChoiceChip(
          label: Text('${asStr(w['name'], id)}${runnable ? '' : '（不可运行）'}', style: const TextStyle(fontSize: 11.5)),
          selected: sel == id,
          onSelected: runnable ? (_) => onPick(id) : null,
        );
      }).toList(),
    );
  }

  // ---------------- 音效配乐子页 ----------------
  Widget _buildAudio(dynamic media, bool canWrite) {
    final headers = media?.headers as Map<String, String>? ?? const <String, String>{};
    return ListView(
      padding: const EdgeInsets.fromLTRB(0, 2, 0, 30),
      children: [
        if (_audioScope == 'shot') _shotPicker(),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 4, 14, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: cardDecoration(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('类型与范围', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 6),
                    Wrap(spacing: 8, children: [
                      for (final k in _kindOptions) ChoiceChip(label: Text(k.$2), selected: _audioKind == k.$1, onSelected: canWrite ? (_) => setState(() => _audioKind = k.$1) : null),
                    ]),
                    const SizedBox(height: 6),
                    Wrap(spacing: 8, children: [
                      ChoiceChip(label: const Text('项目级'), selected: _audioScope == 'project', onSelected: canWrite ? (_) => setState(() => _audioScope = 'project') : null),
                      ChoiceChip(label: const Text('仅当前镜头'), selected: _audioScope == 'shot', onSelected: canWrite ? (_) => setState(() => _audioScope = 'shot') : null),
                    ]),
                    const SizedBox(height: 8),
                    const Text('音频工作流', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                    const SizedBox(height: 4),
                    _wfChips(_audioWfs, _audioWf, (v) => setState(() => _audioWf = v)),
                    const SizedBox(height: 8),
                    TextField(controller: _audioPromptCtrl, enabled: canWrite, minLines: 2, maxLines: 5, decoration: InputDecoration(labelText: '${_audioKind == 'music' ? '配乐' : '环境音'}提示词', hintText: '例如：雨夜街道低沉氛围，远处车流声', isDense: true)),
                    const SizedBox(height: 6),
                    Row(children: [
                      const SizedBox(width: 52, child: Text('时长', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                      Expanded(child: Slider(value: _audioSeconds.clamp(3, 60).toDouble(), min: 3, max: 60, divisions: 57, label: '${_audioSeconds.round()}s', onChanged: canWrite ? (v) => setState(() => _audioSeconds = v) : null)),
                      SizedBox(width: 34, child: Text('${_audioSeconds.round()}s', textAlign: TextAlign.right, style: const TextStyle(fontSize: 12))),
                    ]),
                    const SizedBox(height: 4),
                    Row(children: [
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: !canWrite || _busy.isNotEmpty ? null : _audioGenerate,
                          icon: _busy == 'audio' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.music_note_rounded, size: 18),
                          label: const Text('生成音频'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      OutlinedButton.icon(
                        onPressed: !canWrite || _busy.isNotEmpty ? null : () => _derive(_audioScope),
                        icon: _busy == 'derive' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_awesome_rounded, size: 16),
                        label: Text(_audioScope == 'shot' ? '从本镜提示词推导' : '整集推导建议'),
                      ),
                    ]),
                  ],
                ),
              ),
              _taskCard(media),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: cardDecoration(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('当前镜头后期设置摘要', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 6),
                    Text('配乐：${_mediaSummary(_shotView['music'])}', style: const TextStyle(fontSize: 12.5, height: 1.5)),
                    Text('环境音：${_mediaSummary(_shotView['ambience'])}', style: const TextStyle(fontSize: 12.5, height: 1.5)),
                    const SizedBox(height: 6),
                    Text('可用音频素材：${asMapList(_shotView['audio_assets']).length} 个 · 音色参考：${_voiceRefSummary()}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.45)),
                    if (asMapList(_shotView['audio_assets']).isNotEmpty) ...[
                      const SizedBox(height: 6),
                      ...asMapList(_shotView['audio_assets']).take(5).map((a) {
                        final url = asStr(a['url']);
                        return Row(children: [
                          Expanded(child: Text(asStr(a['name'], '音频素材'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12))),
                          if (url.isNotEmpty) MiniAudioPlayer(url: media?.resolve(url) ?? '', headers: headers),
                        ]);
                      }),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  String _mediaSummary(dynamic raw) {
    final m = asMap(raw);
    if (m.isEmpty) return '未设置';
    final mode = asStr(m['mode'], '');
    final prompt = asStr(m['prompt']).trim();
    final name = asStr(m['name']).trim();
    return '${mode.isEmpty ? '' : '[$mode] '}${prompt.isNotEmpty ? prompt : (name.isNotEmpty ? '已生成：$name' : '已设置')}';
  }

  String _voiceRefSummary() {
    final map = asMap(_shotView['voice_refs']);
    final def = asMap(_shotView['voice_ref']);
    final parts = <String>[];
    if (def.isNotEmpty) parts.add('项目默认 ${asStr(def['name'], '')}'.trim());
    map.forEach((k, v) => parts.add('$k→${asStr(asMap(v)['name'], '')}'));
    return parts.isEmpty ? '未设置' : parts.join('，');
  }

  // ---------------- 混音字幕子页 ----------------
  Widget _buildMix(dynamic media, bool canWrite) {
    final cues = asMapList(_scriptPost['cues']);
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 6, 14, 30),
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: cardDecoration(),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('本集后期概览', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              Text('本集：${asStr(_scriptPost['title'], '—')} · 时长 ${asDouble(_scriptPost['duration']).toStringAsFixed(1)}s · 字幕 ${cues.length} 条', style: const TextStyle(fontSize: 12.5, height: 1.5)),
              const SizedBox(height: 4),
              Text('项目配乐：${_mediaSummary(_projectPost['music'])}', style: const TextStyle(fontSize: 12.5, height: 1.5)),
              Text('项目环境音：${_mediaSummary(_projectPost['ambience'])}', style: const TextStyle(fontSize: 12.5, height: 1.5)),
              if (_fonts != null) Text('字幕字体：${asMapList(_fonts!['fonts']).length} 个可选（保持分辨率 / 烧录字幕在桌面端可细调）', style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.45)),
              const SizedBox(height: 8),
              Wrap(spacing: 8, runSpacing: 8, children: [
                OutlinedButton.icon(
                  onPressed: !canWrite || _busy.isNotEmpty || _scripts.isEmpty ? null : _applyProjectPost,
                  icon: _busy == 'apply' ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.sync_rounded, size: 17),
                  label: const Text('本集跟随整集设置'),
                ),
                FilledButton.icon(
                  onPressed: !canWrite || _busy.isNotEmpty || _scripts.isEmpty ? null : _mix,
                  icon: _busy == 'mix' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.merge_type_rounded, size: 18),
                  label: Text(_busy == 'mix' ? '提交中…' : '执行混音导出成片'),
                ),
              ]),
            ],
          ),
        ),
        _taskCard(media),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: cardDecoration(),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(children: [
                const Text('字幕 SRT / VTT / ASS', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                const Spacer(),
                for (final f in const ['srt', 'vtt', 'ass'])
                  Padding(
                    padding: const EdgeInsets.only(left: 4),
                    child: ChoiceChip(label: Text(f.toUpperCase(), style: const TextStyle(fontSize: 10.5)), selected: _srtFormat == f, onSelected: (_) => setState(() => _srtFormat = f), visualDensity: VisualDensity.compact),
                  ),
              ]),
              const SizedBox(height: 6),
              Row(children: [
                Expanded(child: OutlinedButton.icon(onPressed: _scripts.isEmpty ? null : _loadSrt, icon: const Icon(Icons.subtitles_rounded, size: 17), label: const Text('生成 / 刷新字幕'))),
                const SizedBox(width: 8),
                Expanded(child: OutlinedButton.icon(onPressed: _srtText.trim().isEmpty ? null : () async {
                  await Clipboard.setData(ClipboardData(text: _srtText));
                  _toast('字幕已复制');
                }, icon: const Icon(Icons.copy_rounded, size: 17), label: const Text('复制字幕'))),
                const SizedBox(width: 8),
                Expanded(child: OutlinedButton.icon(onPressed: _srtText.trim().isEmpty ? null : _shareSrt, icon: const Icon(Icons.ios_share_rounded, size: 17), label: Text('分享 .${_srtFormat}'))),
              ]),
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
                constraints: const BoxConstraints(maxHeight: 260),
                child: SingleChildScrollView(
                  child: SelectableText(_srtText.isEmpty ? '（还没有字幕：点上方「生成 / 刷新字幕」）' : _srtText, style: const TextStyle(fontSize: 11.5, height: 1.5, fontFamily: 'monospace')),
                ),
              ),
              if (cues.isNotEmpty) Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text('字幕时间轴：${cues.take(3).map((c) => '${asDouble(c['start']).toStringAsFixed(1)}s').join('、')}…（共 ${cues.length} 条）', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
