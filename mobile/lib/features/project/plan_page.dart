import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';

class _PlanField {
  final String key;
  final String label;
  final String hint;
  final bool multiline;
  const _PlanField(this.key, this.label, {this.hint = '', this.multiline = false});
}

const _planFields = <_PlanField>[
  _PlanField('workType', '作品类型', hint: '例如 domestic / 海外'),
  _PlanField('format', '画幅格式 / 生成方式', hint: '例如 ref2va / t2v'),
  _PlanField('videoModel', '视频模型', hint: '留空跟随默认'),
  _PlanField('promptModel', '提示词模型', hint: '留空跟随默认'),
  _PlanField('aesthetic', '美学风格', hint: '例如 free / 电影感'),
  _PlanField('action', '动作强度', hint: 'auto / R1 / R2 / R3'),
  _PlanField('seam', '衔接方式', hint: 'auto / cut / dissolve'),
  _PlanField('promptStyle', '提示词风格', hint: 'auto / 精简 / 详细'),
  _PlanField('language', '语言', hint: 'zh / en'),
  _PlanField('region', '地区', hint: '可选'),
  _PlanField('styleNote', '画风说明', multiline: true, hint: '整体画风、色调、质感说明'),
];
const _aspectOptions = ['16:9', '9:16', '1:1', '4:3', '3:4'];

class PlanPage extends ConsumerStatefulWidget {
  final String pid;
  const PlanPage({super.key, required this.pid});

  @override
  ConsumerState<PlanPage> createState() => _PlanPageState();
}

class _PlanPageState extends ConsumerState<PlanPage> {
  int _tab = 0;
  bool _loading = true;
  String _err = '';
  String _busy = '';
  Map<String, dynamic> _effective = {};
  List<ScriptItem> _scripts = [];
  String _aspect = '16:9';
  String _epAspect = '';
  String _epScript = '';
  Map<String, dynamic> _epOverride = {};
  final Map<String, TextEditingController> _ctrl = {};
  final Map<String, TextEditingController> _epCtrl = {};
  final Map<String, TextEditingController> _outlineCtrl = {
    'synopsis': TextEditingController(),
    'worldview': TextEditingController(),
    'characters': TextEditingController(),
    'outline': TextEditingController(),
    'notes': TextEditingController(),
  };
  List<Map<String, dynamic>> _versions = [];

  @override
  void initState() {
    super.initState();
    for (final f in _planFields) {
      _ctrl[f.key] = TextEditingController();
      _epCtrl[f.key] = TextEditingController();
    }
    _load();
  }

  @override
  void dispose() {
    for (final c in _ctrl.values) {
      c.dispose();
    }
    for (final c in _epCtrl.values) {
      c.dispose();
    }
    for (final c in _outlineCtrl.values) {
      c.dispose();
    }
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
      final res = await Future.wait<dynamic>([
        api.planGet(widget.pid),
        api.planEffective(widget.pid),
        api.scripts(widget.pid),
        api.outlineGet(widget.pid),
        api.planVersions(widget.pid),
      ]);
      if (!mounted) return;
      final raw = asMap(res[0]);
      final eff = asMap(res[1]);
      final scripts = (res[2] as List).cast<ScriptItem>();
      final outline = asMap(res[3]);
      final vers = asMap(res[4]);
      final effPlan = asMap(eff['plan']);
      setState(() {
        _effective = eff;
        _scripts = scripts;
        _versions = asMapList(vers['versions']);
        _aspect = asStr(effPlan['aspect'] ?? raw['aspect'], '16:9');
        for (final f in _planFields) {
          final v = effPlan[f.key] ?? raw[f.key];
          _ctrl[f.key]!.text = v == null ? '' : (v is List ? v.join(', ') : v.toString());
        }
        for (final e in _outlineCtrl.entries) {
          e.value.text = asStr(outline[e.key]);
        }
        if (scripts.isNotEmpty && _epScript.isEmpty) _epScript = scripts.first.id;
        _loading = false;
      });
      if (_epScript.isNotEmpty) _loadEpisodeOverride();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _loadEpisodeOverride() async {
    if (_epScript.isEmpty) return;
    try {
      final eff = await ref.read(apiProvider)!.planEffective(widget.pid, scriptId: _epScript);
      final ov = asMap(eff['epOverride']);
      if (!mounted) return;
      setState(() {
        _epOverride = ov;
        _epAspect = asStr(ov['aspect']);
        for (final f in _planFields) {
          final v = ov[f.key];
          _epCtrl[f.key]!.text = (v == null || (v is String && v.isEmpty)) ? '' : (v is List ? v.join(', ') : v.toString());
        }
      });
    } catch (_) {}
  }

  Map<String, dynamic> _collectPlan() {
    final out = <String, dynamic>{'aspect': _aspect};
    for (final f in _planFields) {
      final v = _ctrl[f.key]!.text.trim();
      out[f.key] = v;
    }
    return out;
  }

  Future<void> _savePlan() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'plan');
    try {
      await ref.read(apiProvider)!.planSave(widget.pid, {..._collectPlan(), '__scope': 'project', '__note': '移动端编辑'});
      _toast('创作方案已保存（如涉及画幅/模型/风格，受影响镜头会提示复核）');
      await _load();
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _saveEpisode() async {
    if (_busy.isNotEmpty || _epScript.isEmpty) return;
    setState(() => _busy = 'ep');
    try {
      final values = <String, dynamic>{if (_epAspect.isNotEmpty) 'aspect': _epAspect};
      for (final f in _planFields) {
        final v = _epCtrl[f.key]!.text.trim();
        if (v.isNotEmpty) values[f.key] = v;
      }
      await ref.read(apiProvider)!.planEpisodeSave(widget.pid, _epScript, values, note: '移动端本集覆盖');
      _toast('本集方案覆盖已保存');
      await _loadEpisodeOverride();
      await _load();
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _clearEpisode() async {
    if (_epScript.isEmpty || _busy.isNotEmpty) return;
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('清除本集覆盖'),
        content: const Text('清除后本集将重新跟随项目默认方案，确定？'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('清除')),
        ],
      ),
    );
    if (sure != true) return;
    try {
      await ref.read(apiProvider)!.planEpisodeClear(widget.pid, _epScript);
      _toast('已清除本集覆盖');
      await _loadEpisodeOverride();
    } catch (e) {
      _toast('清除失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _saveOutline() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'outline');
    try {
      final body = <String, dynamic>{};
      for (final e in _outlineCtrl.entries) {
        body[e.key] = e.value.text;
      }
      await ref.read(apiProvider)!.outlineSave(widget.pid, body);
      _toast('项目大纲已保存');
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _restore(Map<String, dynamic> v) async {
    final ver = v['version'];
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: Text('恢复方案版本 v$ver'),
        content: Text('恢复后当前方案会被该历史版本覆盖${asStr(v['note']).isNotEmpty ? '（${asStr(v['note'])}）' : ''}，确定恢复？'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('恢复')),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    try {
      await ref.read(apiProvider)!.planRestore(widget.pid, ver);
      _toast('已恢复到 v$ver');
      await _load();
    } catch (e) {
      _toast('恢复失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final effectivePlan = asMap(_effective['plan']);
    return Scaffold(
      appBar: AppBar(
        title: const Text('创作方案与大纲'),
        actions: [IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded))],
      ),
      bottomNavigationBar: _tab == 0
          ? BottomPrimaryBar(label: perms.canWrite ? '保存项目方案' : '只读角色（不可保存）', loading: _busy == 'plan', onPressed: !perms.canWrite || _loading ? null : _savePlan)
          : _tab == 1
              ? BottomPrimaryBar(label: perms.canWrite ? '保存本集覆盖' : '只读角色（不可保存）', loading: _busy == 'ep', onPressed: !perms.canWrite || _loading || _epScript.isEmpty ? null : _saveEpisode)
              : _tab == 2
                  ? BottomPrimaryBar(label: perms.canWrite ? '保存项目大纲' : '只读角色（不可保存）', loading: _busy == 'outline', onPressed: !perms.canWrite || _loading ? null : _saveOutline)
                  : null,
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 46, radius: 12), SizedBox(height: 10), SkeletonBox(height: 140, radius: 16), SizedBox(height: 10), SkeletonBox(height: 140, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 6, 14, 4),
                      child: SegmentedButton<int>(
                        segments: const [
                          ButtonSegment(value: 0, label: Text('方案', style: TextStyle(fontSize: 12.5))),
                          ButtonSegment(value: 1, label: Text('本集覆盖', style: TextStyle(fontSize: 12.5))),
                          ButtonSegment(value: 2, label: Text('大纲', style: TextStyle(fontSize: 12.5))),
                          ButtonSegment(value: 3, label: Text('历史', style: TextStyle(fontSize: 12.5))),
                        ],
                        selected: {_tab},
                        onSelectionChanged: (s) => setState(() => _tab = s.first),
                      ),
                    ),
                    Expanded(child: _tab == 0 ? _buildPlan(effectivePlan, perms.canWrite) : _tab == 1 ? _buildEpisode(perms.canWrite) : _tab == 2 ? _buildOutline(perms.canWrite) : _buildHistory()),
                  ],
                ),
    );
  }

  Widget _buildPlan(Map<String, dynamic> eff, bool canWrite) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 8, 14, 30),
      children: [
        Container(
          padding: const EdgeInsets.all(12),
          decoration: cardDecoration(),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('当前生效方案（只读摘要）', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800)),
            const SizedBox(height: 6),
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final e in eff.entries.where((e) => e.value != null && '${e.value}'.trim().isNotEmpty && e.value is! Map).take(14))
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(6)),
                  child: Text('${e.key}: ${e.value}', style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
                ),
            ]),
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: Text('视频成片时长口径：5～15 秒（生成时与所选工作流区间取交集）；方案时长字段为项目级默认参考，不会绕过 5–15s 限制。', style: TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.45)),
            ),
          ]),
        ),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: cardDecoration(),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('画幅比例', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
              const SizedBox(height: 6),
              Wrap(spacing: 8, children: [for (final a in _aspectOptions) ChoiceChip(label: Text(a), selected: _aspect == a, onSelected: canWrite ? (_) => setState(() => _aspect = a) : null)]),
              const SizedBox(height: 10),
              for (final f in _planFields)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: TextField(
                    controller: _ctrl[f.key],
                    enabled: canWrite,
                    minLines: f.multiline ? 3 : 1,
                    maxLines: f.multiline ? 7 : 1,
                    decoration: InputDecoration(labelText: f.label, hintText: f.hint, isDense: true),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildEpisode(bool canWrite) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 8, 14, 30),
      children: [
        if (_scripts.isEmpty)
          const EmptyState(icon: Icons.description_outlined, title: '项目还没有剧本', desc: '先在项目工作台「剧本大纲」创建剧本，才能设置本集覆盖。')
        else ...[
          SizedBox(
            height: 42,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: _scripts.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, i) {
                final s = _scripts[i];
                final on = _epScript == s.id;
                return ChoiceChip(
                  label: Text('第 ${i + 1} 集 · ${s.title}', overflow: TextOverflow.ellipsis),
                  selected: on,
                  onSelected: (_) {
                    setState(() => _epScript = s.id);
                    _loadEpisodeOverride();
                  },
                  selectedColor: AppColors.primary.withValues(alpha: 0.35),
                );
              },
            ),
          ),
          const SizedBox(height: 8),
          Row(children: [
            Expanded(child: Text(_epOverride.isEmpty ? '本集当前跟随项目默认方案' : '本集已有独立覆盖', style: const TextStyle(fontSize: 12.5, color: AppColors.muted))),
            if (_epOverride.isNotEmpty && canWrite) TextButton(onPressed: _clearEpisode, child: const Text('清除本集覆盖', style: TextStyle(color: AppColors.danger))),
          ]),
          const SizedBox(height: 6),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('本集画幅覆盖（不选=跟随项目）', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                Wrap(spacing: 8, children: [
                  ChoiceChip(label: const Text('跟随项目'), selected: _epAspect.isEmpty, onSelected: canWrite ? (_) => setState(() => _epAspect = '') : null),
                  for (final a in _aspectOptions) ChoiceChip(label: Text(a), selected: _epAspect == a, onSelected: canWrite ? (_) => setState(() => _epAspect = a) : null),
                ]),
                const SizedBox(height: 10),
                for (final f in _planFields)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: TextField(
                      controller: _epCtrl[f.key],
                      enabled: canWrite,
                      minLines: f.multiline ? 2 : 1,
                      maxLines: f.multiline ? 5 : 1,
                      decoration: InputDecoration(labelText: '${f.label}（留空=跟随项目默认）', hintText: f.hint, isDense: true),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildOutline(bool canWrite) {
    const labels = {
      'synopsis': ('故事梗概 synopsis', '整部作品的故事梗概'),
      'worldview': ('世界观 worldview', '时代背景、世界规则'),
      'characters': ('人物简介 characters', '主要人物与关系'),
      'outline': ('分集大纲 outline', '逐集剧情大纲'),
      'notes': ('备注 notes', '其他创作备注'),
    };
    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 8, 14, 30),
      children: [
        for (final e in _outlineCtrl.entries)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: TextField(
              controller: e.value,
              enabled: canWrite,
              minLines: 3,
              maxLines: 10,
              decoration: InputDecoration(labelText: labels[e.key]!.$1, hintText: labels[e.key]!.$2, alignLabelWithHint: true),
            ),
          ),
      ],
    );
  }

  Widget _buildHistory() {
    return RefreshIndicator(
      onRefresh: _load,
      child: _versions.isEmpty
          ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [
              SizedBox(height: 90),
              EmptyState(icon: Icons.history_rounded, title: '暂无方案历史版本', desc: '保存方案后会自动生成历史版本，可在这里恢复。'),
            ])
          : ListView.separated(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 30),
              itemCount: _versions.length,
              separatorBuilder: (_, __) => const SizedBox(height: 8),
              itemBuilder: (context, i) {
                final v = _versions[i];
                final changed = (v['changed'] is List ? (v['changed'] as List).join('、') : '');
                return Container(
                  padding: const EdgeInsets.all(12),
                  decoration: cardDecoration(),
                  child: Row(children: [
                    Container(
                      width: 40,
                      height: 40,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(11)),
                      child: Text('v${v['version']}', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: AppColors.accent)),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(asStr(v['note'], '方案保存'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                        const SizedBox(height: 2),
                        Text('${asInt(v['at']) > 0 ? DateTime.fromMillisecondsSinceEpoch(asInt(v['at']) < 100000000000 ? asInt(v['at']) * 1000 : asInt(v['at'])).toString().substring(0, 16) : ''}${changed.isNotEmpty ? ' · 变更：$changed' : ''}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                      ]),
                    ),
                    TextButton(onPressed: () => _restore(v), child: const Text('恢复')),
                  ]),
                );
              },
            ),
    );
  }
}
