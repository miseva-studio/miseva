import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';
import '../studio/media_pick.dart';

const _statusColors = {
  'dispatched': AppColors.accent,
  'submitted': AppColors.warn,
  'accepted': AppColors.ok,
  'rework': AppColors.danger,
  'cancelled': AppColors.muted,
};

class TeamPage extends ConsumerStatefulWidget {
  final String pid;
  final List<ScriptItem> scripts;
  const TeamPage({super.key, required this.pid, this.scripts = const []});

  @override
  ConsumerState<TeamPage> createState() => _TeamPageState();
}

class _TeamPageState extends ConsumerState<TeamPage> {
  List<TeamTask> _tasks = [];
  List<Map<String, dynamic>> _categories = [];
  Map<String, int> _stats = {};
  List<ScriptItem> _scripts = [];
  String _filter = '';
  bool _loading = true;
  String _err = '';
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _scripts = widget.scripts;
    _load();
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
      if (_scripts.isEmpty) _scripts = await api.scripts(widget.pid);
      final r = await api.teamList(widget.pid);
      if (!mounted) return;
      setState(() {
        _tasks = asMapList(r['tasks']).map(TeamTask.fromJson).toList();
        _categories = asMapList(r['categories']);
        _stats = asMap(r['stats']).map((k, v) => MapEntry(k, asInt(v)));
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

  List<TeamTask> get _visible => _filter.isEmpty ? _tasks : _tasks.where((t) => t.status == _filter).toList();

  Future<void> _create() async {
    if (_busy.isNotEmpty) return;
    final cats = _categories.isEmpty ? const [{'key': 'prompt', 'label': '提示词与镜头'}, {'key': 'script', 'label': '剧本与分段'}, {'key': 'assets', 'label': '美术与素材'}, {'key': 'edit_sound', 'label': '剪辑与声音'}, {'key': 'mix', 'label': '综合制作'}] : _categories;
    String scriptId = _scripts.isEmpty ? '' : _scripts.first.id;
    String category = asStr(cats.first['key'], 'prompt');
    String scope = 'episode';
    final titleCtrl = TextEditingController();
    final assigneeCtrl = TextEditingController();
    final reqCtrl = TextEditingController();
    final shotSel = <String>{};
    List<ShotItem> shots = [];
    if (scriptId.isNotEmpty) {
      try {
        shots = await ref.read(apiProvider)!.shots(widget.pid, scriptId: scriptId);
      } catch (_) {}
    }
    if (!mounted) return;
    final ok = await showAppSheet<bool>(
      context,
      title: '新建分工任务',
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_scripts.isNotEmpty) ...[
              const Text('所属集', style: TextStyle(fontSize: 12, color: AppColors.muted)),
              const SizedBox(height: 4),
              Wrap(spacing: 6, runSpacing: 4, children: [
                for (var i = 0; i < _scripts.length; i++)
                  ChoiceChip(
                    label: Text('第 ${i + 1} 集 · ${_scripts[i].title}', style: const TextStyle(fontSize: 11.5)),
                    selected: scriptId == _scripts[i].id,
                    onSelected: (_) async {
                      setS(() {
                        scriptId = _scripts[i].id;
                        shotSel.clear();
                      });
                      try {
                        final ls = await ref.read(apiProvider)!.shots(widget.pid, scriptId: scriptId);
                        if (ctx.mounted) setS(() => shots = ls);
                      } catch (_) {}
                    },
                  ),
              ]),
              const SizedBox(height: 8),
            ],
            const Text('分工类别', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 4),
            Wrap(spacing: 6, runSpacing: 4, children: [
              for (final c in cats)
                ChoiceChip(label: Text(asStr(c['label'], asStr(c['key'])), style: const TextStyle(fontSize: 11.5)), selected: category == asStr(c['key']), onSelected: (_) => setS(() => category = asStr(c['key']))),
            ]),
            const SizedBox(height: 8),
            const Text('范围', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 4),
            Wrap(spacing: 8, children: [
              ChoiceChip(label: const Text('整集'), selected: scope == 'episode', onSelected: (_) => setS(() => scope = 'episode')),
              ChoiceChip(label: const Text('指定镜头'), selected: scope == 'shots', onSelected: (_) => setS(() => scope = 'shots')),
            ]),
            if (scope == 'shots') ...[
              const SizedBox(height: 6),
              if (shots.isEmpty)
                const Text('本集暂无镜头', style: TextStyle(fontSize: 12, color: AppColors.muted))
              else
                ...shots.take(30).map((s) => CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      value: shotSel.contains(s.id),
                      title: Text('#${s.idx + 1} ${s.title.isEmpty ? '镜头' : s.title}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5)),
                      onChanged: (v) => setS(() => v == true ? shotSel.add(s.id) : shotSel.remove(s.id)),
                    )),
            ],
            const SizedBox(height: 6),
            TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: '任务标题（留空自动生成）', isDense: true)),
            const SizedBox(height: 6),
            TextField(controller: assigneeCtrl, decoration: const InputDecoration(labelText: '负责人 / 接收人', isDense: true)),
            const SizedBox(height: 6),
            TextField(controller: reqCtrl, minLines: 2, maxLines: 4, decoration: const InputDecoration(labelText: '要求说明', isDense: true)),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: () {
                if (scope == 'shots' && shotSel.isEmpty) {
                  _toast('请选择至少一个镜头');
                  return;
                }
                Navigator.of(ctx).pop(true);
              },
              child: const Text('创建并派单'),
            ),
          ],
        );
      }),
    );
    final title = titleCtrl.text.trim();
    final assignee = assigneeCtrl.text.trim();
    final req = reqCtrl.text.trim();
    titleCtrl.dispose();
    assigneeCtrl.dispose();
    reqCtrl.dispose();
    if (ok != true || !mounted) return;
    setState(() => _busy = 'create');
    try {
      await ref.read(apiProvider)!.teamCreate(widget.pid, {
        'script_id': scriptId,
        'scope': scope,
        'category': category,
        'title': title,
        'assignee': assignee,
        'requirement': req,
        if (scope == 'shots') 'shot_ids': shotSel.toList(),
      });
      _toast('分工任务已创建');
      await _load();
    } catch (e) {
      _toast('创建失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final visible = _visible;
    final filters = <({String key, String label})>[
      (key: '', label: '全部'),
      (key: 'dispatched', label: '已派单'),
      (key: 'submitted', label: '待验收'),
      (key: 'rework', label: '需返修'),
      (key: 'accepted', label: '已验收'),
      (key: 'cancelled', label: '已取消'),
    ];
    return Scaffold(
      appBar: AppBar(
        title: const Text('项目分工'),
        actions: [
          if (perms.canWrite)
            IconButton(tooltip: '新建分工', onPressed: _busy.isEmpty ? _create : null, icon: const Icon(Icons.add_task_rounded)),
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 86, radius: 16), SizedBox(height: 10), SkeletonBox(height: 86, radius: 16), SizedBox(height: 10), SkeletonBox(height: 86, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : Column(
                  children: [
                    SizedBox(
                      height: 46,
                      child: ListView(
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                        children: [
                          for (final f in filters)
                            Padding(
                              padding: const EdgeInsets.only(right: 7),
                              child: ChoiceChip(
                                label: Text(f.key.isEmpty ? f.label : '${f.label} ${_stats[f.key] ?? 0}', style: const TextStyle(fontSize: 11.5)),
                                selected: _filter == f.key,
                                onSelected: (_) => setState(() => _filter = f.key),
                                visualDensity: VisualDensity.compact,
                              ),
                            ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: RefreshIndicator(
                        onRefresh: _load,
                        child: visible.isEmpty
                            ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
                                const SizedBox(height: 80),
                                EmptyState(
                                  icon: Icons.groups_outlined,
                                  title: _tasks.isEmpty ? '还没有分工任务' : '该状态下没有任务',
                                  desc: '把剧本/素材/提示词/剪辑配音等任务派给协作成员，交付后在手机验收。',
                                  actionLabel: perms.canWrite && _tasks.isEmpty ? '新建分工' : null,
                                  onAction: perms.canWrite ? _create : null,
                                ),
                              ])
                            : ListView.separated(
                                physics: const AlwaysScrollableScrollPhysics(),
                                padding: const EdgeInsets.fromLTRB(14, 8, 14, 30),
                                itemCount: visible.length,
                                separatorBuilder: (_, __) => const SizedBox(height: 8),
                                itemBuilder: (context, i) {
                                  final t = visible[i];
                                  final color = _statusColors[t.status] ?? AppColors.muted;
                                  return Material(
                                    color: Colors.transparent,
                                    child: InkWell(
                                      borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                                      onTap: () async {
                                        await context.push('/team/${t.id}', extra: t);
                                        _load();
                                      },
                                      child: Container(
                                        padding: const EdgeInsets.all(12),
                                        decoration: cardDecoration(),
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Row(children: [
                                              Container(
                                                width: 36,
                                                height: 36,
                                                decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(10)),
                                                child: Icon(t.status == 'accepted' ? Icons.verified_rounded : (t.status == 'rework' ? Icons.replay_rounded : Icons.assignment_outlined), size: 19, color: color),
                                              ),
                                              const SizedBox(width: 10),
                                              Expanded(
                                                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                                  Text(t.title.isEmpty ? '未命名任务' : t.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                                                  const SizedBox(height: 2),
                                                  Text('${t.categoryLabel.isEmpty ? t.category : t.categoryLabel}${t.assignee.isEmpty ? '' : ' · 负责人：${t.assignee}'} · ${t.scope == 'shots' ? '指定镜头' : '整集'}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                                                ]),
                                              ),
                                              Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                                decoration: BoxDecoration(color: color.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)),
                                                child: Text(t.label, style: TextStyle(fontSize: 11, color: color, fontWeight: FontWeight.w700)),
                                              ),
                                            ]),
                                            if (t.requirement.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 7), child: Text(t.requirement, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.45))),
                                            const SizedBox(height: 6),
                                            Text('交付项 ${t.submittedCount}/${t.itemCount}${t.files.isNotEmpty ? ' · 附件 ${t.files.length}' : ''}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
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
}

class TeamDetailPage extends ConsumerStatefulWidget {
  final String tid;
  final TeamTask? task;
  const TeamDetailPage({super.key, required this.tid, this.task});

  @override
  ConsumerState<TeamDetailPage> createState() => _TeamDetailPageState();
}

class _TeamDetailPageState extends ConsumerState<TeamDetailPage> {
  TeamTask? _task;
  bool _loading = true;
  String _err = '';
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _task = widget.task;
    _load();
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
      final r = await api.teamGet(widget.tid);
      if (!mounted) return;
      setState(() {
        _task = TeamTask.fromJson(asMap(r['task']));
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (_task == null) _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _submit() async {
    final t = _task;
    if (t == null || _busy.isNotEmpty) return;
    final items = asMapList(t.package['items']);
    final ctrls = <int, TextEditingController>{};
    for (var i = 0; i < items.length; i++) {
      final it = items[i];
      ctrls[i] = TextEditingController(text: asStr(it['content'] ?? it['prompt'] ?? ''));
    }
    final noteCtrl = TextEditingController();
    final ok = await showAppSheet<bool>(
      context,
      title: '提交成果（${items.length} 项）',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (items.isEmpty) const Text('该任务没有可逐项交付的素材项，可直接填写说明提交。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
          ...List.generate(items.length, (i) {
            final it = items[i];
            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('#${i + 1} ${asStr(it['title'] ?? it['name'] ?? it['shot_id'] ?? '任务项')}', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                TextField(controller: ctrls[i], minLines: 2, maxLines: 6, decoration: const InputDecoration(hintText: '填写该项交付内容（提示词 / 文案 / 说明）', isDense: true)),
              ]),
            );
          }),
          TextField(controller: noteCtrl, minLines: 2, maxLines: 4, decoration: const InputDecoration(labelText: '交付说明 note', isDense: true)),
          const SizedBox(height: 10),
          FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('提交成果')),
        ],
      ),
    );
    final note = noteCtrl.text.trim();
    final outItems = <Map<String, dynamic>>[];
    for (var i = 0; i < items.length; i++) {
      final it = items[i];
      final sid = asStr(it['shot_id'] ?? it['id']);
      final text = ctrls[i]!.text.trim();
      if (sid.isEmpty || text.isEmpty) continue;
      outItems.add({'shot_id': sid, 'title': asStr(it['title'] ?? it['name']), 'content': text, 'prompt': text});
    }
    for (final c in ctrls.values) {
      c.dispose();
    }
    noteCtrl.dispose();
    if (ok != true || !mounted) return;
    setState(() => _busy = 'submit');
    try {
      await ref.read(apiProvider)!.teamSubmit(widget.tid, {'note': note, 'items': outItems});
      _toast('成果已提交，等待验收');
      await _load();
    } catch (e) {
      _toast('提交失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _review(String decision) async {
    if (_busy.isNotEmpty) return;
    final noteCtrl = TextEditingController();
    final ok = await showAppSheet<bool>(
      context,
      title: decision == 'accepted' ? '验收通过' : '打回返修',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(controller: noteCtrl, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: decision == 'accepted' ? '验收意见（可选）' : '返修意见（建议填写）', isDense: true)),
          const SizedBox(height: 10),
          FilledButton(onPressed: () => Navigator.of(context).pop(true), child: Text(decision == 'accepted' ? '通过并应用成果' : '打回返修')),
        ],
      ),
    );
    final note = noteCtrl.text.trim();
    noteCtrl.dispose();
    if (ok != true || !mounted) return;
    setState(() => _busy = 'review');
    try {
      await ref.read(apiProvider)!.teamReview(widget.tid, decision, notes: note);
      _toast(decision == 'accepted' ? '已验收通过并应用成果' : '已打回返修');
      await _load();
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _cancel() async {
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('取消任务'),
        content: const Text('取消该分工任务？取消后不可恢复（历史提交记录保留）。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('再想想')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('取消任务')),
        ],
      ),
    );
    if (sure != true) return;
    try {
      await ref.read(apiProvider)!.teamCancel(widget.tid);
      _toast('任务已取消');
      await _load();
    } catch (e) {
      _toast('取消失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _uploadFile() async {
    if (_busy.isNotEmpty) return;
    String kind = 'deliver';
    final act = await showAppSheet<String>(
      context,
      title: '上传附件',
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Wrap(spacing: 8, children: [
              for (final k in const [('deliver', '交付文件'), ('rework', '返修文件'), ('ref', '参考文件')])
                ChoiceChip(label: Text(k.$2), selected: kind == k.$1, onSelected: (_) => setS(() => kind = k.$1)),
            ]),
            const SizedBox(height: 12),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(kind),
              child: const Text('选择文件并上传'),
            ),
          ],
        );
      }),
    );
    if (act == null || !mounted) return;
    try {
      final p = await pickAnyFile();
      if (p == null || !mounted) return;
      setState(() => _busy = 'file');
      await ref.read(apiProvider)!.teamUploadFile(widget.tid, p.bytes, p.name, kind: act);
      _toast('附件已上传：${p.name}');
      await _load();
    } catch (e) {
      _toast('上传失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _export() async {
    try {
      final r = await ref.read(apiProvider)!.teamExport(widget.tid);
      final payload = r['payload'] ?? r;
      final text = const JsonEncoder.withIndent('  ').convert(payload);
      final fn = asStr(r['filename'], 'team_${widget.tid}.json');
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '导出清单：$fn',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: cardDecoration(),
              constraints: const BoxConstraints(maxHeight: 300),
              child: SingleChildScrollView(child: SelectableText(text, style: const TextStyle(fontSize: 11, height: 1.5, fontFamily: 'monospace'))),
            ),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(child: OutlinedButton.icon(onPressed: () async {
                await Clipboard.setData(ClipboardData(text: text));
                _toast('清单已复制');
              }, icon: const Icon(Icons.copy_rounded, size: 16), label: const Text('复制'))),
              const SizedBox(width: 8),
              Expanded(child: FilledButton.icon(onPressed: () => SharePlus.instance.share(ShareParams(text: text, title: fn)), icon: const Icon(Icons.ios_share_rounded, size: 16), label: const Text('系统分享'))),
            ]),
          ],
        ),
      );
    } catch (e) {
      _toast('导出失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _import() async {
    try {
      final p = await pickAnyFile(exts: ['json']);
      if (p == null || !mounted) return;
      final raw = utf8.decode(p.bytes, allowMalformed: true);
      dynamic parsed;
      try {
        parsed = jsonDecode(raw);
      } catch (_) {
        _toast('不是合法的 JSON 清单文件');
        return;
      }
      if (parsed is! Map) {
        _toast('清单格式不正确（需为 JSON 对象）');
        return;
      }
      final sure = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: AppColors.card,
          title: const Text('导入成果清单'),
          content: const Text('将把该 JSON 清单作为成果提交到本任务（会进入待验收）。确定导入？'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('导入')),
          ],
        ),
      );
      if (sure != true || !mounted) return;
      setState(() => _busy = 'import');
      await ref.read(apiProvider)!.teamImport(widget.tid, Map<String, dynamic>.from(parsed));
      _toast('已导入成果清单');
      await _load();
    } catch (e) {
      _toast('导入失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final t = _task;
    return Scaffold(
      appBar: AppBar(
        title: Text(t == null ? '分工详情' : (t.title.isEmpty ? '分工详情' : t.title), maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(tooltip: '导出清单', onPressed: t == null ? null : _export, icon: const Icon(Icons.ios_share_rounded)),
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: _loading && t == null
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 110, radius: 16), SizedBox(height: 10), SkeletonBox(height: 140, radius: 16)])
          : _err.isNotEmpty && t == null
              ? ErrorRetry(message: _err, onRetry: _load)
              : t == null
                  ? const SizedBox()
                  : ListView(
                      padding: const EdgeInsets.fromLTRB(14, 8, 14, 36),
                      children: [
                        Container(
                          padding: const EdgeInsets.all(13),
                          decoration: cardDecoration(radius: AppColors.radiusLarge),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(children: [
                                Expanded(child: Text(t.title.isEmpty ? '未命名任务' : t.title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                                  decoration: BoxDecoration(color: (_statusColors[t.status] ?? AppColors.muted).withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)),
                                  child: Text(t.label, style: TextStyle(fontSize: 11.5, color: _statusColors[t.status] ?? AppColors.muted, fontWeight: FontWeight.w700)),
                                ),
                              ]),
                              const SizedBox(height: 6),
                              Text('${t.categoryLabel.isEmpty ? t.category : t.categoryLabel} · ${t.scope == 'shots' ? '指定镜头' : '整集'} · 负责人：${t.assignee.isEmpty ? '未指定' : t.assignee}', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                              if (t.requirement.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(t.requirement, style: const TextStyle(fontSize: 13, height: 1.55))),
                              const SizedBox(height: 8),
                              Text('交付项 ${t.submittedCount}/${t.itemCount} · 附件 ${t.files.length}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                            ],
                          ),
                        ),
                        if (t.status == 'dispatched' || t.status == 'rework')
                          Padding(
                            padding: const EdgeInsets.only(top: 12),
                            child: Row(children: [
                              Expanded(
                                child: FilledButton.icon(
                                  onPressed: perms.canWrite && _busy.isEmpty ? _submit : null,
                                  icon: _busy == 'submit' ? const SizedBox(width: 15, height: 15, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.upload_file_rounded, size: 18),
                                  label: Text(perms.canWrite ? '提交成果' : '当前角色不可提交'),
                                ),
                              ),
                              const SizedBox(width: 8),
                              OutlinedButton(onPressed: perms.canWrite && _busy.isEmpty ? _uploadFile : null, child: const Text('上传附件')),
                              if (perms.canWrite) ...[
                                const SizedBox(width: 6),
                                OutlinedButton(
                                  onPressed: _busy.isEmpty ? _cancel : null,
                                  style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger, side: BorderSide(color: AppColors.danger.withValues(alpha: 0.5))),
                                  child: const Text('取消'),
                                ),
                              ],
                            ]),
                          ),
                        if (t.status == 'submitted') ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: cardDecoration(),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                const Text('待验收：提交成果', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                const SizedBox(height: 6),
                                if (asStr(t.submission['note']).isNotEmpty) Text('交付说明：${asStr(t.submission['note'])}', style: const TextStyle(fontSize: 12.5, height: 1.5)),
                                ...asMapList(t.submission['items']).take(20).map((it) => Padding(
                                      padding: const EdgeInsets.only(top: 6),
                                      child: Text('· ${asStr(it['title'] ?? it['shot_id'] ?? '项')}：${asStr(it['content'] ?? it['prompt'] ?? '').replaceAll('\n', ' ')}', maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.45)),
                                    )),
                                const SizedBox(height: 10),
                                Row(children: [
                                  Expanded(
                                    child: FilledButton.icon(
                                      onPressed: perms.canWrite && _busy.isEmpty ? () => _review('accepted') : null,
                                      icon: const Icon(Icons.check_rounded, size: 18),
                                      label: const Text('验收通过'),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: OutlinedButton.icon(
                                      onPressed: perms.canWrite && _busy.isEmpty ? () => _review('rework') : null,
                                      style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger, side: BorderSide(color: AppColors.danger.withValues(alpha: 0.5))),
                                      icon: const Icon(Icons.replay_rounded, size: 18),
                                      label: const Text('打回返修'),
                                    ),
                                  ),
                                ]),
                                if (!perms.canWrite) const Padding(padding: EdgeInsets.only(top: 6), child: Text('当前角色只读，不可验收', style: TextStyle(fontSize: 11.5, color: AppColors.muted))),
                              ],
                            ),
                          ),
                        ],
                        if (t.status == 'accepted' || t.status == 'rework' || t.status == 'cancelled') ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: cardDecoration(),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text('验收结果', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                const SizedBox(height: 6),
                                Text('结论：${asStr(t.review['decision']) == 'accepted' ? '通过并已应用成果' : (asStr(t.review['decision']) == 'rework' ? '打回返修' : (t.status == 'cancelled' ? '任务已取消' : '—'))}', style: const TextStyle(fontSize: 12.5)),
                                if (asStr(t.review['notes']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text('意见：${asStr(t.review['notes'])}', style: const TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))),
                                if (t.review['applied'] != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text('已应用项：${t.review['applied']}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted))),
                              ],
                            ),
                          ),
                        ],
                        if (t.status != 'cancelled' && t.status != 'accepted')
                          Padding(
                            padding: const EdgeInsets.only(top: 10),
                            child: Row(children: [
                              Expanded(child: OutlinedButton.icon(onPressed: perms.canWrite && _busy.isEmpty ? _uploadFile : null, icon: const Icon(Icons.attach_file_rounded, size: 17), label: const Text('上传附件'))),
                              const SizedBox(width: 8),
                              Expanded(child: OutlinedButton.icon(onPressed: _busy.isEmpty ? _import : null, icon: const Icon(Icons.file_download_done_rounded, size: 17), label: const Text('导入清单 JSON'))),
                            ]),
                          ),
                        if (t.files.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: cardDecoration(),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('附件（${t.files.length}）', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                const SizedBox(height: 4),
                                ...t.files.map((f) {
                                  final m = asMap(f);
                                  return ListTile(
                                    contentPadding: EdgeInsets.zero,
                                    dense: true,
                                    leading: const Icon(Icons.attach_file_rounded, size: 18, color: AppColors.accent),
                                    title: Text(asStr(m['name'] ?? m['filename'] ?? '附件'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5)),
                                    subtitle: Text(asStr(m['kind'], 'deliver'), style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                                  );
                                }),
                              ],
                            ),
                          ),
                        ],
                        if (asMapList(t.package['items']).isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.all(12),
                            decoration: cardDecoration(),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text('派单内容（${asMapList(t.package['items']).length} 项）', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800)),
                                const SizedBox(height: 4),
                                ...asMapList(t.package['items']).take(30).map((it) => Padding(
                                      padding: const EdgeInsets.only(top: 4),
                                      child: Text('· ${asStr(it['title'] ?? it['name'] ?? it['shot_id'] ?? '项')}', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                                    )),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
    );
  }
}
