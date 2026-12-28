import 'dart:async';
import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'p4_common.dart';

/// 智能调度中心：GPU 槽位 / 队列 / 暂停派发 / 调度规则 / 自动体检与修复 / 技能建议。
class DispatchPage extends ConsumerStatefulWidget {
  const DispatchPage({super.key});

  @override
  ConsumerState<DispatchPage> createState() => _DispatchPageState();
}

class _DispatchPageState extends ConsumerState<DispatchPage> {
  Map<String, dynamic>? _state;
  Map<String, dynamic>? _rulesResp;
  Map<String, dynamic>? _lastReport;
  Map<String, dynamic>? _suggest;
  String _err = '';
  bool _loading = true;
  String _busy = '';
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 5), (_) => _refreshState());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _refreshState() async {
    final api = ref.read(apiProvider);
    if (api == null || _busy.isNotEmpty) return;
    try {
      final s = await api.dispatchState();
      if (mounted) setState(() => _state = s);
    } catch (_) {}
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final res = await Future.wait([
        api.dispatchState(),
        api.p4DispatchRules(),
        api.p4DispatchAutocheckLast().catchError((_) => <String, dynamic>{}),
        api.p4DispatchSkillSuggestions().catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      setState(() {
        _state = asMap(res[0]);
        _rulesResp = asMap(res[1]);
        _lastReport = asMap(res[2]);
        _suggest = asMap(res[3]);
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _err = p4Err(e);
          _loading = false;
        });
      }
    }
  }

  Future<void> _togglePause(bool paused) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() => _busy = 'pause');
    try {
      final r = await api.pauseDispatch(paused: paused, note: paused ? '手机端暂停派发' : '');
      if (mounted) setState(() => _state = asMap(r));
      p4Toast(context, paused ? '已暂停任务派发，新任务只排队' : '已恢复任务派发');
    } catch (e) {
      p4Toast(context, '操作失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _cancelTask(Map<String, dynamic> t) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final tid = asStr(t['id']);
    final ok = await p4Confirm(context, title: '取消排队项', message: '取消「${asStr(t['name'], asStr(t['type']))}」？\n取消后该任务不再执行。', confirmText: '取消任务', danger: true);
    if (ok != true) return;
    setState(() => _busy = 'cancel');
    try {
      await api.p4CancelQueue(taskId: tid);
      p4Toast(context, '已提交取消');
      await _refreshState();
    } catch (e) {
      p4Toast(context, '取消失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _cancelAllPending() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final ok = await p4Confirm(context, title: '取消全部排队', message: '取消所有 pending 中的排队任务？', confirmText: '全部取消', danger: true);
    if (ok != true) return;
    setState(() => _busy = 'cancel');
    try {
      final r = await api.p4CancelQueue(pending: true);
      p4Toast(context, '已取消 ${asInt(r['cancelled'])} 个排队任务');
      await _refreshState();
    } catch (e) {
      p4Toast(context, '失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _editRules() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.canManageDispatchRules) {
      p4Toast(context, '当前角色（${perms.label}）无权修改调度规则');
      return;
    }
    final cur = asMap(_rulesResp?['rules']);
    final ctrl = TextEditingController(text: JsonEncoder.withIndent('  ').convert(cur));
    final jobsCtrl = TextEditingController(text: '${asInt(cur['max_gpu_jobs'], 1)}');
    String jsonErr = '';
    final saved = await showAppSheet<bool>(
      context,
      title: '调度规则（仅机主可编辑）',
      child: StatefulBuilder(builder: (ctx, setStateSheet) {
        return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(
            controller: jobsCtrl,
            keyboardType: TextInputType.number,
            decoration: p4InputDecoration('并发上限 max_gpu_jobs（1–4）'),
          ),
          const SizedBox(height: 10),
          const Text('规则 JSON（priority 优先级顺序 / autocheck 阈值等）', style: TextStyle(fontSize: 12, color: AppColors.muted)),
          const SizedBox(height: 6),
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 280),
            child: TextField(
              controller: ctrl,
              maxLines: null,
              minLines: 8,
              style: const TextStyle(fontSize: 12, fontFamily: 'monospace'),
              decoration: InputDecoration(border: const OutlineInputBorder(), isDense: true, errorText: jsonErr.isEmpty ? null : jsonErr),
            ),
          ),
          if (jsonErr.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(jsonErr, style: const TextStyle(color: AppColors.danger, fontSize: 12))),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: (_busy.isNotEmpty)
                ? null
                : () async {
                    dynamic parsed;
                    try {
                      parsed = jsonDecode(ctrl.text);
                      if (parsed is! Map) throw const FormatException('必须是 JSON 对象');
                      jsonErr = '';
                    } catch (e) {
                      setStateSheet(() => jsonErr = 'JSON 格式错误：$e');
                      return;
                    }
                    final jobs = int.tryParse(jobsCtrl.text.trim());
                    if (jobs == null || jobs < 1 || jobs > 4) {
                      setStateSheet(() => jsonErr = '并发上限需为 1–4 的整数');
                      return;
                    }
                    final body = <String, dynamic>{...Map<String, dynamic>.from(parsed), 'max_gpu_jobs': jobs};
                    Navigator.pop(ctx, false);
                    await _saveRules(body);
                  },
            child: const Text('保存规则'),
          ),
        ]);
      }),
    );
    if (saved == true && mounted) {}
  }

  Future<void> _saveRules(Map<String, dynamic> body) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() => _busy = 'rules');
    try {
      final r = await api.p4SaveDispatchRules(body);
      if (mounted) {
        setState(() => _rulesResp = {...?_rulesResp, 'rules': r['rules']});
      }
      p4Toast(context, '调度规则已保存');
      await _refreshState();
    } catch (e) {
      p4Toast(context, '保存失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _runAutocheck() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() => _busy = 'autocheck');
    try {
      final r = await api.p4DispatchAutocheck();
      if (mounted) setState(() => _lastReport = {...asMap(_lastReport), ...r});
      p4Toast(context, '自动体检完成');
      _refreshState();
    } catch (e) {
      p4Toast(context, '体检失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _fixRun() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可执行一键修复');
      return;
    }
    // 从最近报告里挑选项目
    final projects = asMapList(_lastReport?['projects']);
    if (projects.isEmpty) {
      p4Toast(context, '最近体检报告没有项目，请先运行自动体检');
      return;
    }
    final pid = await showAppSheet<String>(
      context,
      title: '选择要查看修复计划的项目',
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ...projects.map((p) => ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(asStr(p['name'], asStr(p['id'])), style: const TextStyle(fontSize: 14)),
              subtitle: Text('问题 ${asMapList(p['issues']).length} 项', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
              onTap: () => Navigator.pop(context, asStr(p['id'])),
            )),
      ]),
    );
    if (pid == null || pid.isEmpty) return;
    setState(() => _busy = 'plan');
    try {
      final plan = await api.p4DispatchFixPlan(pid);
      if (!mounted) return;
      final actions = asMapList(plan['actions']);
      final picked = <String>{};
      final ok = await showAppSheet<bool>(
        context,
        title: '修复计划（勾选确认后执行）',
        child: StatefulBuilder(builder: (ctx, setStateSheet) {
          return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (actions.isEmpty) const Text('没有可执行的修复项', style: TextStyle(color: AppColors.muted)),
            ...actions.map((a) {
              final id = asStr(a['id']);
              final needs = asStr(a['needs']);
              if (needs != 'none' && needs.isNotEmpty) {
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.info_outline_rounded, color: AppColors.muted, size: 20),
                  title: Text('${asStr(a['title'], id)}（${asInt(a['count'])} 项）', style: const TextStyle(fontSize: 13)),
                  subtitle: Text('需人工处理（$needs）', style: const TextStyle(fontSize: 11, color: AppColors.warn)),
                );
              }
              return CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                value: picked.contains(id),
                title: Text('${asStr(a['title'], id)}（${asInt(a['count'])} 项）', style: const TextStyle(fontSize: 13)),
                onChanged: (v) => setStateSheet(() => v == true ? picked.add(id) : picked.remove(id)),
              );
            }),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: picked.isEmpty ? null : () => Navigator.pop(ctx, true),
              child: Text('执行修复（${picked.length} 项）'),
            ),
          ]);
        }),
      );
      if (ok != true || picked.isEmpty) return;
      final ok2 = await p4Confirm(context, title: '确认执行修复', message: '将对所选 ${picked.length} 个项目修复项执行自动修复，可能修改分镜/内容数据。', confirmText: '确认执行');
      if (ok2 != true) return;
      setState(() => _busy = 'fix');
      final r = await api.p4DispatchFixRun(pid, picked.toList());
      p4Toast(context, '修复完成：${asMap(r['summary'])['done'] ?? asMap(r['result'])['done'] ?? '已执行'}');
    } catch (e) {
      p4Toast(context, '修复失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final st = _state ?? const <String, dynamic>{};
    final tasks = asMapList(st['tasks']);
    final paused = asBool(st['paused']);
    final comfy = asMap(st['comfy']);
    final counts = asMap(st['counts']);
    return Scaffold(
      appBar: AppBar(
        title: const Text('智能调度中心'),
        actions: [
          IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded), tooltip: '刷新'),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (paused) ...[
              P4Banner('派发已暂停，新任务只排队不执行', color: AppColors.warn, icon: Icons.pause_circle_outline_rounded),
              const SizedBox(height: 10),
            ],
            P4Card(title: '任务派发', children: [
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: paused,
                onChanged: (perms.canToggleDispatch && _busy.isEmpty) ? _togglePause : null,
                title: const Text('暂停任务派发', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: Text(
                  perms.canToggleDispatch ? (paused ? '已暂停：新任务只排队不执行' : '运行中：按并发上限与优先级派发') : '当前角色（${perms.label}）无权切换',
                  style: const TextStyle(fontSize: 11.5, color: AppColors.muted),
                ),
              ),
              if (asStr(st['pauseNote']).isNotEmpty) P4Kv('暂停备注', asStr(st['pauseNote'])),
              P4Kv('更新时间', formatTs(asInt(st['at']))),
            ]),
            const SizedBox(height: 10),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else ...[
              P4SectionTitle('GPU 槽位'),
              Row(children: [
                Expanded(child: _statCard('并发上限', '${asInt(st['maxGpuJobs'], 1)}', AppColors.accent)),
                const SizedBox(width: 8),
                Expanded(child: _statCard('执行中', '${asMapList(st['active']).length}', AppColors.ok)),
                const SizedBox(width: 8),
                Expanded(child: _statCard('排队中', '${asMapList(st['waiting']).length}', AppColors.warn)),
              ]),
              const SizedBox(height: 8),
              P4Card(title: 'ComfyUI 队列', children: [
                P4Kv('在线', asBool(comfy['online']) ? '在线' : '离线', color: asBool(comfy['online']) ? AppColors.ok : AppColors.danger),
                P4Kv('外部运行中', '${asInt(comfy['running'])}'),
                P4Kv('外部排队', '${asInt(comfy['pending'])}'),
              ]),
              P4SectionTitle('运行中队列（${tasks.where((t) => asStr(t['status']) == 'running').length}）'),
              if (tasks.where((t) => asStr(t['status']) == 'running').isEmpty)
                P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('暂无运行中的任务', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
              else
                ...tasks.where((t) => asStr(t['status']) == 'running').map((t) => _taskCard(t, running: true)),
              P4SectionTitle('排队队列（${tasks.where((t) => asStr(t['status']) == 'pending').length}）', trailing: perms.canCancelTasks && tasks.any((t) => asStr(t['status']) == 'pending')
                  ? TextButton(onPressed: _busy.isEmpty ? _cancelAllPending : null, child: const Text('取消全部'))
                  : null),
              if (tasks.where((t) => asStr(t['status']) == 'pending').isEmpty)
                P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('暂无排队任务', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
              else
                ...tasks.where((t) => asStr(t['status']) == 'pending').map((t) => _taskCard(t, running: false)),
              P4SectionTitle('计数'),
              P4Card(children: [
                Wrap(spacing: 8, runSpacing: 8, children: [
                  _chip('运行 ${asInt(counts['running'])}', AppColors.accent),
                  _chip('排队 ${asInt(counts['pending'])}', AppColors.warn),
                  _chip('完成 ${asInt(counts['done'])}', AppColors.ok),
                  _chip('失败 ${asInt(counts['failed'])}', AppColors.danger),
                  _chip('取消 ${asInt(counts['cancelled'])}', AppColors.muted),
                ]),
              ]),
              const SizedBox(height: 10),
              P4SectionTitle('调度规则', trailing: Text(perms.canManageDispatchRules ? '' : '仅机主可编辑 · ${perms.label}只读', style: const TextStyle(fontSize: 11, color: AppColors.muted))),
              P4Card(children: [
                P4Kv('并发上限', '${asMap(_rulesResp?['rules'])['max_gpu_jobs'] ?? '-'}'),
                P4Kv('优先级', asMapList(asMap(_rulesResp?['rules'])['priority']).map((e) => '$e').join(' > ')),
                const SizedBox(height: 8),
                P4JsonView(_rulesResp?['rules'] ?? {}, maxHeight: 180),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: perms.canManageDispatchRules && _busy.isEmpty ? _editRules : null,
                    icon: const Icon(Icons.edit_outlined, size: 18),
                    label: Text(perms.canManageDispatchRules ? '编辑规则' : '仅机主可编辑'),
                  ),
                ),
              ]),
              const SizedBox(height: 10),
              P4SectionTitle('自动体检与修复建议'),
              P4Card(children: [
                Row(children: [
                  Expanded(child: Text('最近体检：${_lastReport == null || _lastReport!.isEmpty ? '暂无' : formatTs(asInt(_lastReport?['at']))}', style: const TextStyle(fontSize: 12.5, color: AppColors.muted))),
                  FilledButton.icon(
                    onPressed: _busy.isEmpty ? _runAutocheck : null,
                    icon: _busy == 'autocheck' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.fact_check_outlined, size: 18),
                    label: const Text('运行自动体检'),
                  ),
                ]),
                const SizedBox(height: 8),
                if (asMapList(_lastReport?['projects']).isNotEmpty) ...[
                  const Text('体检报告', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  ...asMapList(_lastReport?['projects']).map((p) {
                    final issues = asMapList(p['issues']);
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text('${asStr(p['name'], asStr(p['id']))} · 问题 ${issues.length}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                          const SizedBox(height: 4),
                          if (issues.isEmpty)
                            const Text('未发现问题', style: TextStyle(fontSize: 12, color: AppColors.ok))
                          else
                            ...issues.take(8).map((it) => Padding(
                                  padding: const EdgeInsets.only(top: 3),
                                  child: Text('• [${asStr(it['severity'], 'info')}] ${asStr(it['message'], asStr(it['rule']))}', style: const TextStyle(fontSize: 12, color: AppColors.text, height: 1.45)),
                                )),
                        ]),
                      ),
                    );
                  }),
                  const SizedBox(height: 6),
                  Align(
                    alignment: Alignment.centerRight,
                    child: OutlinedButton.icon(
                      onPressed: perms.isOwner && _busy.isEmpty ? _fixRun : null,
                      icon: const Icon(Icons.build_outlined, size: 18),
                      label: Text(perms.isOwner ? '查看修复计划' : '仅机主可执行修复'),
                    ),
                  ),
                ],
              ]),
              const SizedBox(height: 10),
              P4SectionTitle('技能建议'),
              if (_suggest == null || asMapList(_suggest?['items']).isEmpty)
                P4Card(children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Text(asStr(_suggest?['note'], '还没有可用的技能建议'), style: const TextStyle(fontSize: 12.5, color: AppColors.muted)),
                  ),
                ])
              else
                ...asMapList(_suggest?['items']).map((it) {
                  final skills = asMapList(it['skills']);
                  final already = asMapList(it['already_on']);
                  return P4Card(title: '${asStr(it['project_name'], asStr(it['project_id']))}', children: [
                    if (skills.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 6), child: Text('该项目的相关技能均已开启', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                    ...skills.map((sk) => Padding(
                          padding: const EdgeInsets.symmetric(vertical: 5),
                          child: Row(children: [
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text('${asStr(sk['name'], asStr(sk['id']))}（命中 ${asInt(sk['count'])}）', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                                if (asStr(sk['summary']).isNotEmpty) Text(asStr(sk['summary']), style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4)),
                                Text('关联规则：${asMapList(sk['from_rules']).join('、')}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                              ]),
                            ),
                            IconButton(
                              tooltip: '复制建议',
                              icon: const Icon(Icons.copy_rounded, size: 18),
                              onPressed: () {
                                final txt = '建议开启技能：${asStr(sk['name'])}（${asStr(sk['id'])}）\n原因：命中规则 ${asMapList(sk['from_rules']).join('、')}';
                                Clipboard.setData(ClipboardData(text: txt));
                                p4Toast(context, '已复制建议内容');
                              },
                            ),
                          ]),
                        )),
                    if (already.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text('已开启：${already.map((e) => asStr(e['name'], asStr(e['id']))).join('、')}', style: const TextStyle(fontSize: 11.5, color: AppColors.ok)),
                      ),
                  ]);
                }),
            ],
          ],
        ),
      ),
    );
  }

  Widget _taskCard(Map<String, dynamic> t, {required bool running}) {
    final perms = ref.watch(permissionsProvider);
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(11),
      decoration: cardDecoration(),
      child: Row(children: [
        ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 92),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
            decoration: BoxDecoration(color: (running ? AppColors.accent : AppColors.warn).withValues(alpha: 0.16), borderRadius: BorderRadius.circular(6)),
            child: Text(asStr(t['type'], '任务'), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: running ? AppColors.accent : AppColors.warn, fontWeight: FontWeight.w700)),
          ),
        ),
        const SizedBox(width: 9),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(asStr(t['name'], asStr(t['id'])), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600), maxLines: 1, overflow: TextOverflow.ellipsis),
            const SizedBox(height: 2),
            Text('${asStr(t['status'])} · 进度 ${asInt(t['progress'])}% · ${formatTs(asInt(t['created_at']))}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
          ]),
        ),
        if (perms.canCancelTasks && _busy.isEmpty)
          TextButton(
            onPressed: () => _cancelTask(t),
            style: TextButton.styleFrom(foregroundColor: AppColors.danger),
            child: const Text('取消'),
          ),
      ]),
    );
  }

  Widget _statCard(String label, String value, Color color) => Container(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 8),
        decoration: cardDecoration(),
        child: Column(children: [
          Text(value, style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: color)),
          const SizedBox(height: 2),
          Text(label, style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
        ]),
      );

  Widget _chip(String text, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(999)),
        child: Text(text, style: TextStyle(fontSize: 12, color: color, fontWeight: FontWeight.w600)),
      );
}
