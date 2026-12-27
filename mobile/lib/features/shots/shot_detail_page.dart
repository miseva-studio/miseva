import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/media/media_url.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';
import 'duration_selector.dart';

class ShotDetailPage extends ConsumerStatefulWidget {
  final String pid;
  final String sid;
  const ShotDetailPage({super.key, required this.pid, required this.sid});

  @override
  ConsumerState<ShotDetailPage> createState() => _ShotDetailPageState();
}

class _ShotDetailPageState extends ConsumerState<ShotDetailPage> {
  ShotItem? _shot;
  List<TakeItem> _takes = [];
  String _chosenId = '';
  ReviewInfo? _review;
  DialogueView? _dialogue;
  List<Map<String, dynamic>> _keyframes = [];
  String _kfActive = '';
  final _promptCtrl = TextEditingController();
  bool _promptDirty = false;
  bool _loading = true;
  String _err = '';
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _promptCtrl.dispose();
    super.dispose();
  }

  void _toast(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _load({bool keepPrompt = false}) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final d = await api.directorGet(widget.sid);
      final shot = ShotItem.fromJson(asMap(d['shot']));
      final takesMap = await api.takes(widget.sid);
      final takes = asMapList(takesMap['items']).map(TakeItem.fromJson).toList();
      final chosen = asStr(takesMap['chosen_id']);
      ReviewInfo? rev;
      try {
        rev = await api.review(widget.sid);
      } catch (_) {}
      DialogueView? dlg;
      try {
        dlg = await api.dialogue(widget.sid);
      } catch (_) {}
      List<Map<String, dynamic>> kfs = [];
      String active = '';
      try {
        final k = await api.keyframes(widget.sid);
        kfs = asMapList(k['items']);
        active = asStr(k['active_id']);
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _shot = shot;
        _takes = takes;
        _chosenId = chosen.isNotEmpty ? chosen : shot.chosenTakeId;
        if (!keepPrompt || !_promptDirty) {
          _promptCtrl.text = shot.prompt;
          _promptDirty = false;
        }
        _review = rev;
        _dialogue = dlg;
        _keyframes = kfs;
        _kfActive = active;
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

  TakeItem? get _chosenTake {
    for (final t in _takes) {
      if (t.id == _chosenId || t.chosen) return t;
    }
    return null;
  }

  String _takeUrl(TakeItem t, MediaUrlResolver? m) {
    if (m == null) return '';
    if (t.url.trim().isNotEmpty) return m.resolve(t.url);
    if (t.assetId.trim().isNotEmpty) return m.asset(t.assetId);
    if (t.file.trim().isNotEmpty) return m.resolve('/media/${t.file.replaceFirst(RegExp(r'^/+'), '')}');
    return '';
  }

  // ---------------- 提示词 ----------------
  Future<void> _genPrompt() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'prompt');
    try {
      final r = await ref.read(apiProvider)!.promptGenerate(widget.sid);
      final newPrompt = asStr(r['prompt']);
      await _load(keepPrompt: false);
      if (newPrompt.isNotEmpty && mounted) {
        setState(() {
          _promptCtrl.text = newPrompt;
          _promptDirty = false;
        });
      }
      _toast('提示词已生成');
    } catch (e) {
      _toast('生成提示词失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _savePrompt() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'savePrompt');
    try {
      await ref.read(apiProvider)!.patchShot(widget.sid, prompt: _promptCtrl.text);
      setState(() => _promptDirty = false);
      _toast('提示词已保存');
      _load(keepPrompt: false);
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _promptTool(String kind) async {
    if (_busy.isNotEmpty) return;
    final api = ref.read(apiProvider)!;
    setState(() => _busy = kind);
    try {
      Map<String, dynamic> r;
      if (kind == 'check') {
        r = await api.promptCheck(widget.sid);
      } else if (kind == 'fix') {
        r = await api.promptFix(widget.sid);
      } else if (kind == 'translate') {
        r = await api.promptTranslate(widget.sid);
      } else {
        r = await api.promptBasis(widget.sid);
      }
      final newPrompt = asStr(r['prompt']);
      if (newPrompt.isNotEmpty) {
        await _load(keepPrompt: true);
        if (mounted) {
          setState(() {
            _promptCtrl.text = newPrompt;
            _promptDirty = true;
          });
        }
      }
      if (!mounted) return;
      final title = kind == 'check' ? '提示词检查' : (kind == 'fix' ? '一键修正' : (kind == 'translate' ? '翻译' : '提示词依据'));
      await showAppSheet<void>(context, title: title, child: _prettySheet(r));
    } catch (e) {
      _toast('${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _promptVersions() async {
    try {
      final list = await ref.read(apiProvider)!.promptVersions(widget.sid);
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '提示词历史版本（${list.length}）',
        child: list.isEmpty
            ? const Text('暂无历史版本', style: TextStyle(color: AppColors.muted))
            : Column(
                children: list.map((v) {
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(v.prompt.isEmpty ? '（空提示词）' : v.prompt, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, height: 1.45)),
                    subtitle: Text('${v.source} · ${DateTime.fromMillisecondsSinceEpoch(v.createdAt < 100000000000 ? v.createdAt * 1000 : v.createdAt)}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                    trailing: TextButton(
                      onPressed: () async {
                        final ok = await showDialog<bool>(
                          context: context,
                          builder: (ctx) => AlertDialog(
                            backgroundColor: AppColors.card,
                            title: const Text('恢复历史版本'),
                            content: const Text('用这个版本覆盖当前提示词？当前提示词会先自动存档。'),
                            actions: [
                              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
                              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('恢复')),
                            ],
                          ),
                        );
                        if (ok != true) return;
                        try {
                          await ref.read(apiProvider)!.promptRestore(widget.sid, v.id);
                          if (mounted) Navigator.of(context).pop();
                          _toast('已恢复该版本');
                          _load();
                        } catch (e) {
                          _toast(e is ApiException ? e.message : '恢复失败');
                        }
                      },
                      child: const Text('恢复'),
                    ),
                  );
                }).toList(),
              ),
      );
    } catch (e) {
      _toast('读取历史版本失败：${e is ApiException ? e.message : e}');
    }
  }

  // ---------------- 导演参数 ----------------
  Future<void> _openDirectorSheet() async {
    final shot = _shot;
    if (shot == null) return;
    final res = await showAppSheet<Map<String, dynamic>>(
      context,
      title: '导演参数（镜头参数微调）',
      child: _DirectorForm(shot: shot),
    );
    if (res == null || !mounted) return;
    try {
      await ref.read(apiProvider)!.directorPatch(widget.sid, {'params': res});
      _toast('已应用到本镜头');
      _load(keepPrompt: true);
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    }
  }

  // ---------------- 生成新版本 ----------------
  Future<void> _openGenerateSheet() async {
    final shot = _shot;
    if (shot == null || _busy.isNotEmpty) return;
    if (_promptCtrl.text.trim().isEmpty) {
      _toast('请先填写或生成提示词');
      return;
    }
    final api = ref.read(apiProvider)!;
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
      _toast('没有可运行的视频工作流（请检查缺失节点/模型）');
      return;
    }
    final opts = await showAppSheet<Map<String, dynamic>>(
      context,
      title: '生成新版本',
      child: _GenerateForm(workflows: wfs, shot: shot, hasChosen: _chosenTake != null),
    );
    if (opts == null || !mounted) return;
    setState(() => _busy = 'gen');
    try {
      final body = <String, dynamic>{
        'prompt': _promptCtrl.text.trim(),
        'workflowId': opts['workflowId'],
        'endpoint': 'local',
        'count': opts['count'],
        'params': {
          'duration': '${opts['duration']}',
          'ratio': opts['ratio'],
          'resolution': opts['resolution'],
          'workflowId': opts['workflowId'],
        },
      };
      if (opts['sameSeed'] == true && _chosenTake != null) {
        body['same_seed'] = true;
        body['seed_from_take_id'] = _chosenTake!.id;
      }
      await api.takesGenerate(widget.sid, body);
      _toast('已提交生成任务（可在任务中心查看进度）');
      await Future<void>.delayed(const Duration(milliseconds: 400));
      _load(keepPrompt: true);
    } catch (e) {
      _toast('提交失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  // ---------------- Takes ----------------
  Future<void> _openTakeSheet(TakeItem t) async {
    final media = ref.read(mediaProvider);
    final perms = ref.read(permissionsProvider);
    final url = _takeUrl(t, media);
    final action = await showAppSheet<String>(
      context,
      title: '第 ${t.number} 版 · ${t.status}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (t.isReady && url.isNotEmpty) VideoCard(url: url, headers: media?.headers ?? const {}, radius: 14),
          if (t.error.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('失败原因：${t.error}', style: const TextStyle(fontSize: 12, color: AppColors.danger))),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            if (!t.chosen && perms.canAdopt) FilledButton.tonal(onPressed: () => Navigator.pop(context, 'adopt'), child: const Text('采纳为本段成片')),
            if (t.chosen) const Chip(label: Text('当前已采用')),
            OutlinedButton(onPressed: () => Navigator.pop(context, 'star'), child: Text(t.starred ? '取消星标' : '星标')),
            OutlinedButton(onPressed: () => Navigator.pop(context, 'shelve'), child: Text(t.shelved ? '上架' : '下架')),
          ]),
          const SizedBox(height: 4),
          const Divider(),
          if (t.isReady) ...[
            ListTile(contentPadding: EdgeInsets.zero, dense: true, leading: const Icon(Icons.flag_outlined, color: AppColors.accent), title: const Text('设为起始帧'), onTap: () => Navigator.pop(context, 'startFrame')),
            ListTile(contentPadding: EdgeInsets.zero, dense: true, leading: const Icon(Icons.outlined_flag_rounded, color: AppColors.accent), title: const Text('设为尾帧'), onTap: () => Navigator.pop(context, 'tailFrame')),
            ListTile(contentPadding: EdgeInsets.zero, dense: true, leading: const Icon(Icons.add_photo_alternate_outlined, color: AppColors.accent), title: const Text('在指定时间点添加关键帧'), onTap: () => Navigator.pop(context, 'keyframe')),
            ListTile(contentPadding: EdgeInsets.zero, dense: true, leading: const Icon(Icons.content_cut_rounded, color: AppColors.warn), title: const Text('以此版本局部重拍'), onTap: () => Navigator.pop(context, 'reshoot')),
            ListTile(contentPadding: EdgeInsets.zero, dense: true, leading: const Icon(Icons.compare_rounded, color: AppColors.primary), title: const Text('与另一版本双屏对比'), onTap: () => Navigator.pop(context, 'compare')),
          ],
        ],
      ),
    );
    if (action == null || !mounted) return;
    await _takeAction(t, action);
  }

  Future<void> _takeAction(TakeItem t, String action) async {
    final api = ref.read(apiProvider)!;
    try {
      switch (action) {
        case 'adopt':
          await api.adoptTake(widget.sid, t.id);
          _toast('已采纳第 ${t.number} 版为本段成片');
          if (_review != null && _review!.chosenId != t.id) _toast('已切换成片，审核状态保持原样；新版可重新审片');
          _load(keepPrompt: true);
          break;
        case 'star':
          await api.starTake(widget.sid, t.id);
          _load(keepPrompt: true);
          break;
        case 'shelve':
          await api.shelveTake(widget.sid, t.id);
          _toast(t.shelved ? '已上架' : '已下架');
          _load(keepPrompt: true);
          break;
        case 'startFrame':
          await api.startFrame(widget.sid, t.id);
          _toast('已设为起始帧');
          _load(keepPrompt: true);
          break;
        case 'tailFrame':
          final tt = t.duration > 0.3 ? t.duration - 0.2 : 0.1;
          await api.tailFrame(widget.sid, t.id, t: tt);
          _toast('已设为尾帧');
          _load(keepPrompt: true);
          break;
        case 'keyframe':
          final res = await _inputSheet(title: '添加关键帧', label: '时间点（秒，0–${t.duration.toStringAsFixed(1)}）', initial: '0.5', number: true);
          if (res == null) return;
          final at = double.tryParse(res.trim()) ?? 0.1;
          await api.addKeyframe(widget.sid, t.id, t: at);
          _toast('关键帧已添加并激活');
          _load(keepPrompt: true);
          break;
        case 'reshoot':
          await _openReshootSheet(t);
          break;
        case 'compare':
          await _openCompare(t);
          break;
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _openReshootSheet(TakeItem base) async {
    final shot = _shot;
    if (shot == null) return;
    final dur = base.duration > 0 ? base.duration : 5.0;
    final promptCtrl = TextEditingController(text: _promptCtrl.text.trim());
    double start = 0;
    double end = dur;
    final ok = await showAppSheet<bool>(
      context,
      title: '局部重拍 · 第 ${base.number} 版（${dur.toStringAsFixed(1)}s）',
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('重拍区间：${start.toStringAsFixed(1)}s – ${end.toStringAsFixed(1)}s', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
            RangeSlider(
              values: RangeValues(start.clamp(0, dur), end.clamp(0, dur)),
              min: 0,
              max: dur <= 0 ? 1 : dur,
              divisions: (dur * 2).round().clamp(1, 120),
              labels: RangeLabels('${start.toStringAsFixed(1)}s', '${end.toStringAsFixed(1)}s'),
              onChanged: (v) => setS(() {
                start = v.start;
                end = v.end;
              }),
            ),
            TextField(controller: promptCtrl, maxLines: 4, minLines: 2, decoration: const InputDecoration(labelText: '重拍提示词')),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: () {
                if (!(start >= 0 && start < end && end <= dur + 0.001)) {
                  ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('请保证 0 ≤ 开始 < 结束 ≤ 基准片长')));
                  return;
                }
                Navigator.of(context).pop(true);
              },
              child: const Text('提交局部重拍'),
            ),
          ],
        );
      }),
    );
    final prompt = promptCtrl.text.trim();
    promptCtrl.dispose();
    if (ok != true || !mounted) return;
    if (prompt.isEmpty) {
      _toast('请填写重拍提示词');
      return;
    }
    try {
      await ref.read(apiProvider)!.partialReshoot(widget.sid, {
        'base_take_id': base.id,
        'start': double.parse(start.toStringAsFixed(2)),
        'end': double.parse(end.toStringAsFixed(2)),
        'prompt': prompt,
      });
      _toast('局部重拍任务已提交');
      _load(keepPrompt: true);
    } catch (e) {
      _toast('提交失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _openCompare(TakeItem a) async {
    final others = _takes.where((t) => t.id != a.id && t.isReady).toList();
    if (others.isEmpty) {
      _toast('没有其他可用版本可对比');
      return;
    }
    final b = await showAppSheet<TakeItem>(
      context,
      title: '选择对比版本',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: others
            .map((t) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.play_circle_outline_rounded, color: AppColors.accent),
                  title: Text('第 ${t.number} 版${t.chosen ? '（当前成片）' : ''}'),
                  subtitle: Text('${t.duration.toStringAsFixed(1)}s · ${t.status}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                  onTap: () => Navigator.of(context).pop(t),
                ))
            .toList(),
      ),
    );
    if (b == null || !mounted) return;
    final media = ref.read(mediaProvider);
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => _ComparePage(
        aTitle: '第 ${a.number} 版',
        aUrl: _takeUrl(a, media),
        bTitle: '第 ${b.number} 版',
        bUrl: _takeUrl(b, media),
        headers: media?.headers ?? const {},
      ),
    ));
  }

  // ---------------- 关键帧 ----------------
  Future<void> _activateKf(String kid) async {
    try {
      await ref.read(apiProvider)!.activateKeyframe(widget.sid, kid);
      _toast('关键帧已激活');
      _load(keepPrompt: true);
    } catch (e) {
      _toast(e is ApiException ? e.message : '操作失败');
    }
  }

  Future<void> _deleteKf(String kid) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('删除关键帧'),
        content: const Text('确定删除这个关键帧？'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ref.read(apiProvider)!.deleteKeyframe(widget.sid, kid);
      _toast('关键帧已删除');
      _load(keepPrompt: true);
    } catch (e) {
      _toast(e is ApiException ? e.message : '删除失败');
    }
  }

  // ---------------- 审片 ----------------
  Future<void> _decide(String decision) async {
    String reason = '';
    if (decision == 'rework') {
      final r = await _inputSheet(title: '打回原因', label: '请填写打回原因（会显示在镜头卡上）', multiline: true);
      if (r == null) return;
      reason = r.trim();
    }
    try {
      await ref.read(apiProvider)!.reviewDecision(widget.sid, decision, reason: reason);
      _toast(decision == 'accepted' ? '审片通过' : (decision == 'rework' ? '已打回' : '已设为待审'));
      _load(keepPrompt: true);
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _addNote() async {
    final media = ref.read(mediaProvider);
    final ct = TextEditingController();
    String kind = 'visual';
    double at = 0;
    final maxDur = (_chosenTake?.duration ?? 0) > 0 ? _chosenTake!.duration : 10.0;
    final ok = await showAppSheet<bool>(
      context,
      title: '添加审片批注',
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Wrap(spacing: 8, children: [
              for (final k in const [('visual', '画面'), ('subtitle', '字幕'), ('sound', '声音')])
                ChoiceChip(label: Text(k.$2), selected: kind == k.$1, onSelected: (_) => setS(() => kind = k.$1)),
            ]),
            const SizedBox(height: 10),
            Text('问题时间点：${at.toStringAsFixed(1)}s', style: const TextStyle(fontSize: 12.5)),
            Slider(value: at.clamp(0, maxDur), min: 0, max: maxDur, divisions: (maxDur * 2).round().clamp(1, 120), label: '${at.toStringAsFixed(1)}s', onChanged: (v) => setS(() => at = v)),
            TextField(controller: ct, maxLines: 3, decoration: const InputDecoration(labelText: '问题描述', hintText: '例如：第 2 秒人物手指穿模')),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: () {
                if (ct.text.trim().isEmpty) return;
                Navigator.of(context).pop(true);
              },
              child: const Text('添加批注'),
            ),
          ],
        );
      }),
    );
    final text = ct.text.trim();
    ct.dispose();
    if (ok != true || !mounted) return;
    try {
      await ref.read(apiProvider)!.reviewAddNote(widget.sid, text: text, at: at, kind: kind);
      _toast('批注已添加');
      _load(keepPrompt: true);
    } catch (e) {
      _toast('添加失败：${e is ApiException ? e.message : e}');
    }
    // 避免未使用告警
    assert(media != null || media == null);
  }

  Future<void> _deleteNote(String id) async {
    try {
      await ref.read(apiProvider)!.reviewDeleteNote(widget.sid, id);
      _load(keepPrompt: true);
    } catch (e) {
      _toast('删除失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _seen() async {
    try {
      await ref.read(apiProvider)!.reviewSeen(widget.sid);
      _toast('已核对当前版本');
      _load(keepPrompt: true);
    } catch (e) {
      _toast(e is ApiException ? e.message : '操作失败');
    }
  }

  // ---------------- 对白 ----------------
  Future<void> _editDialogueLine(DialogueLine l) async {
    final speaker = TextEditingController(text: l.speaker);
    final tone = TextEditingController(text: l.tone);
    String kind = l.kind;
    bool speak = l.speak;
    final ok = await showAppSheet<bool>(
      context,
      title: '对白标注 · 第 ${l.idx + 1} 句',
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.raw, style: const TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
            const SizedBox(height: 10),
            Wrap(spacing: 8, children: [
              for (final k in const [('on', '画内对白'), ('off', '画外人物声'), ('inner', '内心独白'), ('narration', '旁白')])
                ChoiceChip(label: Text(k.$2), selected: kind == k.$1, onSelected: (_) => setS(() => kind = k.$1)),
            ]),
            const SizedBox(height: 8),
            SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('参与配音', style: TextStyle(fontSize: 13.5)), value: speak, onChanged: (v) => setS(() => speak = v)),
            Row(children: [
              Expanded(child: TextField(controller: speaker, decoration: const InputDecoration(labelText: '说话人'))),
              const SizedBox(width: 8),
              Expanded(child: TextField(controller: tone, decoration: const InputDecoration(labelText: '语气'))),
            ]),
            const SizedBox(height: 12),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('保存本句标注')),
          ],
        );
      }),
    );
    final sp = speaker.text.trim();
    final tn = tone.text.trim();
    speaker.dispose();
    tone.dispose();
    if (ok != true || !mounted) return;
    try {
      await ref.read(apiProvider)!.saveDialogue(widget.sid, {
        '${l.idx}': {'kind': kind, 'speak': speak, 'speaker': sp, 'tone': tn},
      });
      _toast('对白标注已保存');
      _load(keepPrompt: true);
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    }
  }

  // ---------------- 通用 ----------------
  Future<String?> _inputSheet({required String title, required String label, String initial = '', bool number = false, bool multiline = false}) async {
    final c = TextEditingController(text: initial);
    final ok = await showAppSheet<bool>(
      context,
      title: title,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(controller: c, keyboardType: number ? TextInputType.number : TextInputType.multiline, maxLines: multiline ? 4 : 1, decoration: InputDecoration(labelText: label)),
          const SizedBox(height: 12),
          FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('确定')),
        ],
      ),
    );
    final txt = c.text;
    c.dispose();
    return ok == true ? txt : null;
  }

  Widget _prettySheet(Map<String, dynamic> r) {
    final issues = asMapList(r['issues'] ?? r['problems'] ?? r['items']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (issues.isNotEmpty)
          ...issues.map((it) => Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Icon(Icons.info_outline_rounded, size: 16, color: AppColors.warn),
                  const SizedBox(width: 6),
                  Expanded(child: Text(asStr(it['message'] ?? it['text'] ?? it['detail'] ?? it.toString()), style: const TextStyle(fontSize: 12.5, height: 1.5))),
                ]),
              )),
        Container(
          padding: const EdgeInsets.all(10),
          decoration: cardDecoration(),
          child: Text(const JsonEncoder.withIndent('  ').convert(r), style: const TextStyle(fontSize: 11.5, height: 1.5, fontFamily: 'monospace')),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final perms = ref.watch(permissionsProvider);
    final shot = _shot;
    return Scaffold(
      appBar: AppBar(
        title: Text(shot == null ? '镜头详情' : '#${shot.idx + 1} ${shot.title.isEmpty ? '镜头' : shot.title}', maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(tooltip: '去配音 / 后期', onPressed: shot == null ? null : () => context.push('/p/${widget.pid}/post?shot=${widget.sid}'), icon: const Icon(Icons.record_voice_over_outlined)),
          IconButton(tooltip: '导演参数', onPressed: shot == null ? null : _openDirectorSheet, icon: const Icon(Icons.tune_rounded)),
          IconButton(tooltip: '刷新', onPressed: () => _load(keepPrompt: true), icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 200, radius: 16), SizedBox(height: 12), SkeletonBox(height: 140, radius: 16), SizedBox(height: 12), SkeletonBox(height: 160, radius: 16)])
          : _err.isNotEmpty && shot == null
              ? ErrorRetry(message: _err, onRetry: _load)
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 40),
                  children: [
                    _buildPreview(shot!, media, perms),
                    const SizedBox(height: 12),
                    _buildPromptCard(),
                    const SizedBox(height: 14),
                    _buildTakes(media, perms),
                    const SizedBox(height: 14),
                    _buildKeyframes(),
                    const SizedBox(height: 14),
                    _buildReview(),
                    if ((_dialogue?.lines ?? const []).isNotEmpty) ...[
                      const SizedBox(height: 14),
                      _buildDialogue(),
                    ],
                  ],
                ),
    );
  }

  Widget _buildPreview(ShotItem shot, MediaUrlResolver? media, perms) {
    final chosen = _chosenTake;
    final url = chosen != null ? _takeUrl(chosen, media) : '';
    final headers = media?.headers ?? const <String, String>{};
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: cardDecoration(radius: AppColors.radiusLarge),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (chosen != null && chosen.isReady && url.isNotEmpty)
            VideoCard(url: url, headers: headers, radius: 14)
          else if (shot.assetId.isNotEmpty && media != null)
            AspectRatio(aspectRatio: 16 / 9, child: AuthImage(url: media.asset(shot.assetId), headers: headers, radius: 14, fit: BoxFit.cover))
          else
            AspectRatio(
              aspectRatio: 16 / 9,
              child: Container(
                decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(14)),
                alignment: Alignment.center,
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.movie_creation_outlined, color: AppColors.muted, size: 34),
                  const SizedBox(height: 6),
                  Text(chosen != null ? '已采纳成片是视频，但资源尚未就绪（${chosen.status}）' : '尚未生成视频成片', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                ]),
              ),
            ),
          const SizedBox(height: 10),
          SizedBox(
            height: AppColors.buttonHeight,
            child: FilledButton.icon(
              onPressed: _busy.isNotEmpty || !perms.canWrite
                  ? null
                  : () async {
                      if (_promptCtrl.text.trim().isEmpty) {
                        await _genPrompt();
                      }
                      if (_promptCtrl.text.trim().isNotEmpty) await _openGenerateSheet();
                    },
              icon: _busy == 'gen' || _busy == 'prompt'
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : Icon((chosen != null && chosen.isReady) ? Icons.sync_rounded : Icons.movie_creation_outlined, size: 18),
              label: Text((chosen != null && chosen.isReady) ? '更新视频' : (shot.hasPrompt ? '生成视频（5–15s）' : '✦ 生成提示词')),
            ),
          ),
          const SizedBox(height: 6),
          Text('提示词 ${_promptCtrl.text.length} 字符 · 方案工作流 ${shot.workflowId.isEmpty ? '未指定' : shot.workflowId} · ${shot.ratio} · ${shot.durationParam.isEmpty ? '默认时长' : shot.durationParam + 's'}',
              style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        ],
      ),
    );
  }

  Widget _buildPromptCard() {
    final hasPrompt = _promptCtrl.text.trim().isNotEmpty;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            const Icon(Icons.auto_awesome_rounded, size: 18, color: AppColors.accent),
            const SizedBox(width: 6),
            const Text('提示词', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
            const SizedBox(width: 8),
            if (_promptDirty)
              Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: AppColors.warn.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(5)), child: const Text('未保存', style: TextStyle(fontSize: 10.5, color: AppColors.warn))),
            const Spacer(),
            if (_shot?.promptLocked == true) const Icon(Icons.lock_rounded, size: 15, color: AppColors.warn),
          ]),
          const SizedBox(height: 8),
          TextField(
            controller: _promptCtrl,
            onChanged: (_) => setState(() => _promptDirty = true),
            minLines: 3,
            maxLines: 6,
            decoration: const InputDecoration(hintText: '输入或生成本镜头提示词…'),
          ),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            FilledButton.icon(
              onPressed: _busy.isNotEmpty ? null : _genPrompt,
              icon: _busy == 'prompt' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.auto_awesome_rounded, size: 17),
              label: Text(hasPrompt ? '重新生成' : '✦ 生成提示词'),
            ),
            if (hasPrompt) ...[
              OutlinedButton(onPressed: _busy.isEmpty ? () => _promptTool('check') : null, child: const Text('检查')),
              OutlinedButton(onPressed: _busy.isEmpty ? () => _promptTool('fix') : null, child: const Text('修复')),
              OutlinedButton(onPressed: _busy.isEmpty ? () => _promptTool('translate') : null, child: const Text('翻译')),
              OutlinedButton(onPressed: _busy.isEmpty ? () => _promptTool('basis') : null, child: const Text('依据')),
              OutlinedButton(onPressed: _promptVersions, child: const Text('历史版本')),
            ],
            FilledButton.tonal(
              onPressed: _busy.isEmpty ? _savePrompt : null,
              child: _busy == 'savePrompt' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('保存提示词'),
            ),
          ]),
        ],
      ),
    );
  }

  Widget _buildTakes(MediaUrlResolver? media, perms) {
    final headers = media?.headers ?? const <String, String>{};
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            const Icon(Icons.photo_library_outlined, size: 18, color: AppColors.accent),
            const SizedBox(width: 6),
            Text('版本选片（${_takes.length}）', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
            const Spacer(),
            if (perms.canWrite)
              FilledButton.tonalIcon(
                onPressed: _busy.isEmpty ? _openGenerateSheet : null,
                icon: const Icon(Icons.add_rounded, size: 17),
                label: const Text('生成新版本', style: TextStyle(fontSize: 12.5)),
              ),
          ]),
          const SizedBox(height: 10),
          if (_takes.isEmpty)
            const Text('还没有生成过版本。填好提示词后点「生成新版本」，时长可选 5–15 秒。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))
          else
            SizedBox(
              height: 156,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _takes.length,
                separatorBuilder: (_, __) => const SizedBox(width: 10),
                itemBuilder: (context, i) {
                  final t = _takes[i];
                  final url = _takeUrl(t, media);
                  final thumb = media?.shotThumb(widget.sid, takeId: t.id, t: 0.1) ?? '';
                  final ready = t.isReady;
                  return GestureDetector(
                    onTap: () => _openTakeSheet(t),
                    child: Container(
                      width: 132,
                      decoration: cardDecoration(radius: 12, borderColor: t.chosen ? AppColors.ok : null),
                      clipBehavior: Clip.antiAlias,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          SizedBox(
                            height: 86,
                            child: Stack(
                              fit: StackFit.expand,
                              children: [
                                if (ready && thumb.isNotEmpty) AuthImage(url: thumb, headers: headers) else Container(color: AppColors.cardAlt, alignment: Alignment.center, child: Icon(t.status == 'failed' ? Icons.error_outline_rounded : Icons.hourglass_top_rounded, color: t.status == 'failed' ? AppColors.danger : AppColors.muted)),
                                if (ready && url.isNotEmpty && thumb.isEmpty) const Center(child: Icon(Icons.play_circle_fill_rounded, color: AppColors.accent, size: 30)),
                                Positioned(
                                  left: 6,
                                  top: 5,
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                                    decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(5)),
                                    child: Text('第${t.number}版', style: const TextStyle(fontSize: 10, color: Colors.white)),
                                  ),
                                ),
                                if (t.starred) const Positioned(right: 6, top: 4, child: Icon(Icons.star_rounded, color: AppColors.warn, size: 16)),
                              ],
                            ),
                          ),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(8, 6, 8, 6),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('${t.duration.toStringAsFixed(1)}s · ${t.status}${t.chosen ? ' · 已采用' : ''}${t.shelved ? ' · 已下架' : ''}',
                                    style: TextStyle(fontSize: 10.5, color: t.chosen ? AppColors.ok : AppColors.muted), maxLines: 1, overflow: TextOverflow.ellipsis),
                                const SizedBox(height: 3),
                                const Text('点击查看 / 采纳 / 重拍', style: TextStyle(fontSize: 10, color: AppColors.muted)),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildKeyframes() {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            const Icon(Icons.flag_rounded, size: 18, color: AppColors.accent),
            const SizedBox(width: 6),
            Text('首尾帧 / 关键帧（${_keyframes.length}）', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
          ]),
          const SizedBox(height: 8),
          if (_keyframes.isEmpty)
            const Text('还没有关键帧。在版本操作里选「设为起始帧 / 设为尾帧 / 添加关键帧」。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))
          else
            Wrap(spacing: 8, runSpacing: 8, children: _keyframes.map((k) {
              final id = asStr(k['id']);
              final active = id.isNotEmpty && id == _kfActive;
              final t = asDouble(k['t']);
              return GestureDetector(
                onTap: () => _activateKf(id),
                onLongPress: () => _deleteKf(id),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: active ? AppColors.primary.withValues(alpha: 0.28) : AppColors.cardAlt,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: active ? AppColors.accent : AppColors.border),
                  ),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Icon(active ? Icons.check_circle_rounded : Icons.flag_outlined, size: 15, color: active ? AppColors.accent : AppColors.muted),
                    const SizedBox(width: 5),
                    Text('${asStr(k['kind'], '关键帧')} · ${t.toStringAsFixed(1)}s', style: TextStyle(fontSize: 12, color: active ? Colors.white : AppColors.text)),
                  ]),
                ),
              );
            }).toList()),
          const SizedBox(height: 6),
          const Text('点按激活 · 长按删除', style: TextStyle(fontSize: 10.5, color: AppColors.muted)),
        ],
      ),
    );
  }

  Widget _buildReview() {
    final r = _review;
    final state = r?.state ?? 'pending';
    final color = state == 'accepted' ? AppColors.ok : (state == 'rework' ? AppColors.danger : AppColors.warn);
    final label = state == 'accepted' ? '已通过' : (state == 'rework' ? '已打回' : '待审');
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            const Icon(Icons.rate_review_outlined, size: 18, color: AppColors.accent),
            const SizedBox(width: 6),
            const Text('审片', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
            const SizedBox(width: 8),
            Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2), decoration: BoxDecoration(color: color.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)), child: Text(label, style: TextStyle(fontSize: 11, color: color, fontWeight: FontWeight.w700))),
            if (r?.newVersionPending == true) ...[
              const SizedBox(width: 6),
              Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2), decoration: BoxDecoration(color: AppColors.warn.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)), child: const Text('新版待复核', style: TextStyle(fontSize: 11, color: AppColors.warn, fontWeight: FontWeight.w700))),
            ],
          ]),
          if ((r?.reworkReason ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('打回原因：${r!.reworkReason}', style: const TextStyle(fontSize: 12.5, color: Color(0xFFFFC2C7), height: 1.5))),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(child: FilledButton.icon(onPressed: () => _decide('accepted'), icon: const Icon(Icons.check_rounded, size: 18), label: const Text('通过'))),
            const SizedBox(width: 8),
            Expanded(
              child: OutlinedButton.icon(
                onPressed: () => _decide('rework'),
                style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger, side: BorderSide(color: AppColors.danger.withValues(alpha: 0.5))),
                icon: const Icon(Icons.undo_rounded, size: 18),
                label: const Text('打回'),
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton(onPressed: () => _decide('pending'), child: const Text('待审')),
          ]),
          if (r?.newVersionPending == true)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: OutlinedButton.icon(onPressed: _seen, icon: const Icon(Icons.visibility_outlined, size: 17), label: const Text('已看当前版本，清除「新版待复核」')),
            ),
          const SizedBox(height: 12),
          Row(children: [
            Text('批注（${r?.notes.length ?? 0}）', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
            const Spacer(),
            TextButton.icon(onPressed: _addNote, icon: const Icon(Icons.add_comment_outlined, size: 17), label: const Text('添加批注')),
          ]),
          if ((r?.notes ?? const []).isEmpty)
            const Text('暂无批注', style: TextStyle(fontSize: 12, color: AppColors.muted))
          else
            ...r!.notes.map((n) {
              final kindLabel = n.kind == 'subtitle' ? '字幕' : (n.kind == 'sound' ? '声音' : '画面');
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(5)), child: Text('${n.at.toStringAsFixed(1)}s · $kindLabel', style: const TextStyle(fontSize: 10.5, color: AppColors.accent))),
                  const SizedBox(width: 8),
                  Expanded(child: Text(n.text, style: const TextStyle(fontSize: 12.5, height: 1.45))),
                  IconButton(visualDensity: VisualDensity.compact, constraints: const BoxConstraints(minWidth: 36, minHeight: 36), onPressed: () => _deleteNote(n.id), icon: const Icon(Icons.close_rounded, size: 16, color: AppColors.muted)),
                ]),
              );
            }),
        ],
      ),
    );
  }

  Widget _buildDialogue() {
    final d = _dialogue!;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            const Icon(Icons.record_voice_over_outlined, size: 18, color: AppColors.accent),
            const SizedBox(width: 6),
            const Text('对白核对', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
            const Spacer(),
            Text('预估 ${d.totalEst.toStringAsFixed(1)}s / 片长 ${d.duration.toStringAsFixed(1)}s', style: TextStyle(fontSize: 11, color: d.overflow ? AppColors.warn : AppColors.muted)),
          ]),
          if (d.overflow) const Padding(padding: EdgeInsets.only(top: 6), child: Text('对白预估时长超过片长，可能说不完，建议精简或调低语速。', style: TextStyle(fontSize: 12, color: AppColors.warn))),
          const SizedBox(height: 8),
          ...d.lines.map((l) {
            final kindLabel = l.kind == 'off' ? '画外' : (l.kind == 'inner' ? '独白' : (l.kind == 'narration' ? '旁白' : '画内'));
            return InkWell(
              onTap: () => _editDialogueLine(l),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 7),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: (l.speak ? AppColors.accent : AppColors.muted).withValues(alpha: 0.14), borderRadius: BorderRadius.circular(5)), child: Text(kindLabel, style: TextStyle(fontSize: 10.5, color: l.speak ? AppColors.accent : AppColors.muted))),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (l.speaker.isNotEmpty) Text('${l.speaker}${l.tone.isEmpty ? '' : '（${l.tone}）'}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted, fontWeight: FontWeight.w600)),
                        Text(l.text, style: TextStyle(fontSize: 13, height: 1.45, color: l.speak ? AppColors.text : AppColors.muted)),
                      ],
                    ),
                  ),
                  Text('${l.est.toStringAsFixed(1)}s', style: TextStyle(fontSize: 11, color: l.overflow ? AppColors.warn : AppColors.muted)),
                ]),
              ),
            );
          }),
          const Text('点按某句可修改对白类型 / 说话人 / 语气 / 是否参与配音', style: TextStyle(fontSize: 10.5, color: AppColors.muted)),
        ],
      ),
    );
  }
}

class _ComparePage extends StatelessWidget {
  final String aTitle;
  final String aUrl;
  final String bTitle;
  final String bUrl;
  final Map<String, String> headers;
  const _ComparePage({required this.aTitle, required this.aUrl, required this.bTitle, required this.bUrl, required this.headers});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('双版本对比')),
      body: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          Text(aTitle, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          if (aUrl.isNotEmpty) VideoCard(url: aUrl, headers: headers, radius: 14) else const Text('资源不可用'),
          const SizedBox(height: 16),
          Text(bTitle, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          if (bUrl.isNotEmpty) VideoCard(url: bUrl, headers: headers, radius: 14) else const Text('资源不可用'),
          const SizedBox(height: 10),
          const Text('两个播放器独立控制，可分别拖动进度条逐段对比。', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
        ],
      ),
    );
  }
}

class _DirectorForm extends StatefulWidget {
  final ShotItem shot;
  const _DirectorForm({required this.shot});

  @override
  State<_DirectorForm> createState() => _DirectorFormState();
}

class _DirectorFormState extends State<_DirectorForm> {
  late String _ratio;
  late String _res;
  int _duration = 10;
  final _wf = TextEditingController();

  @override
  void initState() {
    super.initState();
    _ratio = widget.shot.ratio;
    _res = widget.shot.resolution;
    _duration = DurationRange(min: 5, max: 15).clampValue(int.tryParse(widget.shot.durationParam.replaceAll(RegExp(r'[^0-9]'), '')) ?? 10);
    _wf.text = widget.shot.workflowId;
  }

  @override
  void dispose() {
    _wf.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('画面比例', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [
          for (final r in const ['16:9', '9:16', '1:1', '4:3', '21:9']) ChoiceChip(label: Text(r), selected: _ratio == r, onSelected: (_) => setState(() => _ratio = r)),
        ]),
        const SizedBox(height: 10),
        const Text('分辨率', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [
          for (final r in const ['480p', '720p', '1080p']) ChoiceChip(label: Text(r), selected: _res == r, onSelected: (_) => setState(() => _res = r)),
        ]),
        const SizedBox(height: 12),
        DurationSelector(range: const DurationRange(min: 5, max: 15), initial: _duration, onChanged: (v) => setState(() => _duration = v)),
        const SizedBox(height: 10),
        TextField(controller: _wf, decoration: const InputDecoration(labelText: '视频工作流 ID（留空不改）', hintText: '例如 cinecore-v24')),
        const SizedBox(height: 14),
        FilledButton(
          onPressed: () => Navigator.of(context).pop({
            'ratio': _ratio,
            'resolution': _res,
            'duration': '$_duration',
            if (_wf.text.trim().isNotEmpty) 'workflowId': _wf.text.trim(),
          }),
          child: const Text('应用到本镜头'),
        ),
      ],
    );
  }
}

/// 生成新版本参数面板（视频时长锁 5–15s ∩ 工作流区间）
class _GenerateForm extends StatefulWidget {
  final List<WorkflowItem> workflows;
  final ShotItem shot;
  final bool hasChosen;
  const _GenerateForm({required this.workflows, required this.shot, required this.hasChosen});

  @override
  State<_GenerateForm> createState() => _GenerateFormState();
}

class _GenerateFormState extends State<_GenerateForm> {
  int _wfIdx = 0;
  int _duration = 10;
  int _count = 1;
  bool _sameSeed = false;
  late String _ratio;
  late String _res;

  @override
  void initState() {
    super.initState();
    final id = widget.shot.workflowId;
    final idx = widget.workflows.indexWhere((w) => w.id == id);
    _wfIdx = idx >= 0 ? idx : 0;
    final wf = widget.workflows[_wfIdx];
    _ratio = wf.aspects.isNotEmpty && !wf.aspects.contains(widget.shot.ratio) ? wf.aspects.first : widget.shot.ratio;
    _res = widget.shot.resolution;
    final r = DurationRange.forWorkflow(wf);
    _duration = r.clampValue(int.tryParse(widget.shot.durationParam.replaceAll(RegExp(r'[^0-9]'), '')) ?? (wf.defaultSeconds > 0 ? wf.defaultSeconds : 10));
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
              onSelected: (_) => setState(() {
                _wfIdx = i;
                final w = widget.workflows[i];
                if (w.aspects.isNotEmpty && !w.aspects.contains(_ratio)) _ratio = w.aspects.first;
                _duration = DurationRange.forWorkflow(w).clampValue(_duration);
              }),
            ),
        ]),
        const SizedBox(height: 12),
        DurationSelector(key: ValueKey('gen-dur-$_wfIdx'), range: _range, initial: _duration, onChanged: (v) => setState(() => _duration = v)),
        const SizedBox(height: 10),
        const Text('画面比例', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [for (final r in ratios) ChoiceChip(label: Text(r), selected: _ratio == r, onSelected: (_) => setState(() => _ratio = r))]),
        const SizedBox(height: 10),
        const Text('分辨率', style: TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, children: [for (final r in const ['480p', '720p', '1080p']) ChoiceChip(label: Text(r), selected: _res == r, onSelected: (_) => setState(() => _res = r))]),
        const SizedBox(height: 10),
        Row(children: [
          const Text('生成数量', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
          const Spacer(),
          for (final n in const [1, 2, 3, 4]) ChoiceChip(label: Text('$n'), selected: _count == n, onSelected: (_) => setState(() => _count = n)),
        ]),
        if (widget.hasChosen)
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            title: const Text('沿用当前成片的种子（同种子对比）', style: TextStyle(fontSize: 12.5)),
            value: _sameSeed,
            onChanged: (v) => setState(() => _sameSeed = v),
          ),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _range.empty
              ? null
              : () => Navigator.of(context).pop({
                    'workflowId': wf.id,
                    'duration': _duration,
                    'ratio': _ratio,
                    'resolution': _res,
                    'count': _count,
                    'sameSeed': _sameSeed,
                  }),
          child: Text(_range.empty ? '请更换工作流' : '提交生成 $_count 版（${_duration}s）'),
        ),
      ],
    );
  }
}
