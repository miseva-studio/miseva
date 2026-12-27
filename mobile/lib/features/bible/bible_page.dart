import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';

class _FieldDef {
  final String key;
  final String label;
  final bool multiline;
  final bool isBool;
  const _FieldDef(this.key, this.label, {this.multiline = false, this.isBool = false});
}

const _kinds = <String, ({String label, List<_FieldDef> fields})>{
  'worldRules': (label: '世界规则', fields: [_FieldDef('text', '规则内容', multiline: true), _FieldDef('pinned', '置顶', isBool: true)]),
  'people': (
    label: '人物',
    fields: [
      _FieldDef('name', '姓名'),
      _FieldDef('role', '定位（主角/反派/配角）'),
      _FieldDef('aliases', '别名（逗号分隔）'),
      _FieldDef('identity', '身份'),
      _FieldDef('state', '当前状态'),
      _FieldDef('note', '备注', multiline: true),
    ]
  ),
  'locations': (label: '地点', fields: [_FieldDef('name', '名称'), _FieldDef('note', '描述', multiline: true)]),
  'props': (label: '道具', fields: [_FieldDef('name', '名称'), _FieldDef('note', '描述', multiline: true)]),
  'relations': (label: '人物关系', fields: [_FieldDef('a', '一方'), _FieldDef('b', '另一方'), _FieldDef('type', '关系类型'), _FieldDef('note', '备注', multiline: true)]),
  'threads': (label: '伏笔/线索', fields: [_FieldDef('title', '标题'), _FieldDef('state', '状态（open/closed）'), _FieldDef('episode', '出现集数（数字）'), _FieldDef('note', '备注', multiline: true)]),
  'knows': (label: '知情关系', fields: [_FieldDef('who', '人物'), _FieldDef('kind', '类型'), _FieldDef('topic', '知情内容'), _FieldDef('episode', '集数（数字）')]),
  'events': (label: '关键事件', fields: [_FieldDef('episode', '集数（数字）'), _FieldDef('text', '事件内容', multiline: true), _FieldDef('major', '关键事件', isBool: true)]),
};

class BiblePage extends ConsumerStatefulWidget {
  final String pid;
  const BiblePage({super.key, required this.pid});

  @override
  ConsumerState<BiblePage> createState() => _BiblePageState();
}

class _BiblePageState extends ConsumerState<BiblePage> {
  Map<String, dynamic> _bible = {};
  Map<String, dynamic> _stats = {};
  List<Map<String, dynamic>> _episodes = [];
  Map<String, dynamic> _extractInfo = {};
  String _tab = 'people';
  bool _loading = true;
  String _err = '';
  String _busy = '';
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

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final r = await api.bibleGet(widget.pid);
      Map<String, dynamic>? info;
      try {
        info = await api.bibleExtractInfo(widget.pid);
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _bible = _normalizeBible(asMap(r['bible']));
        _stats = asMap(r['stats']);
        _episodes = asMapList(r['episodes']);
        _extractInfo = info ?? {};
        _loading = false;
      });
      if (asBool(_extractInfo['running'])) _startPoll(immediate: true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Map<String, dynamic> _normalizeBible(Map<String, dynamic> raw) {
    final m = Map<String, dynamic>.from(raw);
    for (final k in _kinds.keys) {
      final v = m[k];
      if (v is List) {
        m[k] = v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      } else {
        m[k] = <Map<String, dynamic>>[];
      }
    }
    return m;
  }

  List<Map<String, dynamic>> _items(String kind) {
    final v = _bible[kind];
    if (v is List) return v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    return [];
  }

  Future<void> _save() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'save');
    try {
      final r = await ref.read(apiProvider)!.bibleSave(widget.pid, {..._bible, '_note': '移动端编辑'});
      if (!mounted) return;
      setState(() {
        _bible = _normalizeBible(asMap(r['bible'] ?? _bible));
        _stats = asMap(r['stats']);
      });
      _toast(r['impact'] != null ? '已保存（检测到设定变更影响，建议到影响分析查看）' : '已保存故事档案');
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _editItem(String kind, int? index) async {
    if (!ref.read(permissionsProvider).canWrite) {
      _toast('当前角色只读');
      return;
    }
    final def = _kinds[kind]!;
    final existing = index != null ? _items(kind)[index] : <String, dynamic>{};
    final ctrls = <String, TextEditingController>{};
    final bools = <String, bool>{};
    for (final f in def.fields) {
      if (f.isBool) {
        bools[f.key] = asBool(existing[f.key]);
      } else {
        var init = existing[f.key];
        if (init is List) init = init.join(', ');
        ctrls[f.key] = TextEditingController(text: init?.toString() ?? '');
      }
    }
    final ok = await showAppSheet<bool>(
      context,
      title: (index == null ? '新增' : '编辑') + def.label,
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ...def.fields.map((f) {
              if (f.isBool) {
                return SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(f.label, style: const TextStyle(fontSize: 13)),
                  value: bools[f.key] ?? false,
                  onChanged: (v) => setS(() => bools[f.key] = v),
                );
              }
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: TextField(
                  controller: ctrls[f.key],
                  minLines: f.multiline ? 2 : 1,
                  maxLines: f.multiline ? 5 : 1,
                  decoration: InputDecoration(labelText: f.label, isDense: true),
                ),
              );
            }),
            const SizedBox(height: 8),
            FilledButton(
              onPressed: () {
                final out = <String, dynamic>{};
                for (final f in def.fields) {
                  if (f.isBool) {
                    out[f.key] = bools[f.key] ?? false;
                  } else {
                    final t = ctrls[f.key]!.text.trim();
                    if (f.key == 'aliases') {
                      out[f.key] = t.isEmpty ? <String>[] : t.split(RegExp(r'[,，]')).map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
                    } else if (f.key == 'episode') {
                      if (t.isNotEmpty) out[f.key] = int.tryParse(t) ?? 0;
                    } else if (t.isNotEmpty) {
                      out[f.key] = t;
                    }
                  }
                }
                Navigator.of(ctx).pop(true);
                _applyEdit(kind, index, out);
              },
              child: const Text('确定'),
            ),
          ],
        );
      }),
    );
    for (final c in ctrls.values) {
      c.dispose();
    }
    if (ok != true && mounted) setState(() {});
  }

  void _applyEdit(String kind, int? index, Map<String, dynamic> out) {
    final list = _items(kind);
    if (index == null) {
      list.add(out);
    } else {
      list[index] = out;
    }
    setState(() {
      _bible[kind] = list;
    });
  }

  Future<void> _deleteItem(String kind, int index) async {
    if (!ref.read(permissionsProvider).canWrite) {
      _toast('当前角色只读');
      return;
    }
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('删除条目'),
        content: Text('删除「${_kinds[kind]!.label}」中的这一条？保存后生效。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    final list = _items(kind)..removeAt(index);
    setState(() => _bible[kind] = list);
  }

  Future<void> _scan() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'scan');
    try {
      final r = await ref.read(apiProvider)!.bibleScan(widget.pid);
      if (!mounted) return;
      setState(() {
        _bible = _normalizeBible(asMap(r['bible'] ?? _bible));
        _stats = asMap(r['stats'] ?? _stats);
      });
      final added = asMap(r['added']);
      _toast('快速扫描完成：${added.entries.map((e) => '${_kinds[e.key]?.label ?? e.key} +${e.value}').join('，')}');
    } catch (e) {
      _toast('扫描失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _check() async {
    if (_busy.isNotEmpty) return;
    setState(() => _busy = 'check');
    try {
      final r = await ref.read(apiProvider)!.bibleCheck(widget.pid);
      final issues = asMapList(r['issues']);
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '一致性检查（${issues.length} 条）',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (issues.isEmpty) const Text('未发现明显一致性问题', style: TextStyle(color: AppColors.muted)),
            ...issues.map((it) {
              final lv = asStr(it['level'], 'info');
              final color = lv == 'error' ? AppColors.danger : (lv == 'warn' ? AppColors.warn : AppColors.accent);
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Icon(lv == 'error' ? Icons.error_outline_rounded : Icons.info_outline_rounded, size: 16, color: color),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(asStr(it['message']), style: const TextStyle(fontSize: 12.5, height: 1.45)),
                      if (asStr(it['hint']).isNotEmpty) Text('建议：${asStr(it['hint'])}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4)),
                    ]),
                  ),
                ]),
              );
            }),
            if (issues.isNotEmpty) ...[
              const SizedBox(height: 6),
              OutlinedButton.icon(
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: issues.map((it) => '· ${asStr(it['message'])}（${asStr(it['hint'])}）').join('\n')));
                  _toast('修改建议已复制');
                },
                icon: const Icon(Icons.copy_rounded, size: 17),
                label: const Text('复制修改建议'),
              ),
            ],
          ],
        ),
      );
    } catch (e) {
      _toast('检查失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _openExtract() async {
    if (_busy.isNotEmpty) return;
    if (_episodes.isEmpty) {
      _toast('项目还没有剧本，无法抽取');
      return;
    }
    final selected = <String>{};
    String mode = 'incremental';
    final ok = await showAppSheet<bool>(
      context,
      title: 'AI 从剧本提取故事档案',
      child: StatefulBuilder(builder: (ctx, setS) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('抽取范围（不选=全部集）', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 6),
            ..._episodes.map((e) {
              final id = asStr(e['id']);
              return CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                value: selected.contains(id),
                title: Text('第 ${asInt(e['n'])} 集 · ${asStr(e['title'])}（${asInt(e['chars'])} 字）', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                onChanged: (v) => setS(() => v == true ? selected.add(id) : selected.remove(id)),
              );
            }),
            const SizedBox(height: 6),
            const Text('抽取模式', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 6),
            Wrap(spacing: 8, children: [
              ChoiceChip(label: const Text('增量（只抽有变更的集）'), selected: mode == 'incremental', onSelected: (_) => setS(() => mode = 'incremental')),
              ChoiceChip(label: const Text('全量重抽'), selected: mode == 'full', onSelected: (_) => setS(() => mode = 'full')),
            ]),
            const SizedBox(height: 12),
            FilledButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text('开始抽取')),
          ],
        );
      }),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = 'extract');
    try {
      final r = await ref.read(apiProvider)!.bibleExtract(widget.pid, mode: mode, scriptIds: selected.toList());
      if (!mounted) return;
      if (asBool(r['noop'])) {
        _toast(asStr(r['message'], '全部集已抽取且未变更'));
      } else {
        _toast('已开始 AI 抽取（共 ${asInt(r['total'])} 集）');
        _startPoll(immediate: true);
      }
    } catch (e) {
      _toast('启动失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  void _startPoll({bool immediate = false}) {
    _poll?.cancel();
    Future<void> tick() async {
      final api = ref.read(apiProvider);
      if (api == null) return;
      try {
        final info = await api.bibleExtractInfo(widget.pid);
        if (!mounted) return;
        setState(() => _extractInfo = info);
        if (!asBool(info['running'])) {
          _poll?.cancel();
          _poll = null;
          _load();
        }
      } catch (_) {}
    }

    if (immediate) tick();
    _poll = Timer.periodic(const Duration(seconds: 2), (_) => tick());
  }

  Future<void> _stopExtract() async {
    try {
      await ref.read(apiProvider)!.bibleExtractStop(widget.pid);
      _poll?.cancel();
      _poll = null;
      setState(() => _extractInfo = {..._extractInfo, 'running': false});
      _toast('已请求停止提取');
    } catch (e) {
      _toast('停止失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _openHistory() async {
    try {
      final r = await ref.read(apiProvider)!.bibleHistory(widget.pid);
      final items = asMapList(r['items']);
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '档案变更历史（当前 rev ${asInt(r['current_rev'])}）',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (items.isEmpty) const Text('暂无历史版本（首次保存后自动建立基线）', style: TextStyle(color: AppColors.muted)),
            ...items.reversed.take(20).map((h) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  leading: const Icon(Icons.history_rounded, color: AppColors.accent, size: 18),
                  title: Text('rev ${asInt(h['rev'])} · ${asStr(h['by'], 'edit')} ${asStr(h['note'])}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                  subtitle: Text('${asInt(h['at']) > 0 ? DateTime.fromMillisecondsSinceEpoch(asInt(h['at']) < 100000000000 ? asInt(h['at']) * 1000 : asInt(h['at'])).toString().substring(0, 16) : ''}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                  trailing: TextButton(onPressed: () => _showDiff('${asInt(h['rev'])}'), child: const Text('对比当前')),
                )),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () => _showDiff(''),
              icon: const Icon(Icons.compare_arrows_rounded, size: 17),
              label: const Text('最近版本 vs 当前'),
            ),
          ],
        ),
      );
    } catch (e) {
      _toast('读取历史失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _showDiff(String fromRev) async {
    try {
      final r = await ref.read(apiProvider)!.bibleDiff(widget.pid, from: fromRev);
      if (!mounted) return;
      final blocks = asMapList(r['blocks'] ?? r['changes']);
      await showAppSheet<void>(
        context,
        title: '档案差异对比',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (asBool(r['same'])) const Text('两版本一致，无差异', style: TextStyle(color: AppColors.muted)),
            if (blocks.isEmpty && !asBool(r['same']))
              Container(padding: const EdgeInsets.all(10), decoration: cardDecoration(), child: Text(r.toString(), style: const TextStyle(fontSize: 11.5, height: 1.5))),
            ...blocks.take(120).map((b) {
              final op = asStr(b['op'] ?? b['type'] ?? '');
              final add = op.contains('add') || op.contains('新增');
              final del = op.contains('del') || op.contains('删');
              final txt = asStr(b['text'] ?? b['line'] ?? b['value'] ?? b['message'] ?? b.toString());
              return Container(
                margin: const EdgeInsets.only(bottom: 3),
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                decoration: BoxDecoration(color: add ? AppColors.ok.withValues(alpha: 0.14) : (del ? AppColors.danger.withValues(alpha: 0.14) : AppColors.cardAlt), borderRadius: BorderRadius.circular(6)),
                child: Text('${add ? '+' : del ? '-' : '·'} $txt', style: const TextStyle(fontSize: 12, height: 1.45)),
              );
            }),
          ],
        ),
      );
    } catch (e) {
      _toast('对比失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _openImpact() async {
    try {
      var r = await ref.read(apiProvider)!.bibleImpact(widget.pid);
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '设定变更影响分析',
        child: StatefulBuilder(builder: (ctx, setS) {
          final impact = r['impact'];
          final imp = impact == null ? <String, dynamic>{} : asMap(impact);
          final changes = asMapList(r['changes'] ?? imp['changes']);
          final shots = asMapList(imp['shots'] ?? imp['affected'] ?? imp['items']);
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (imp.isEmpty && changes.isEmpty) const Text('当前没有待处理的影响（档案与上一版一致）', style: TextStyle(color: AppColors.muted)),
              if (asStr(imp['summary']).isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(asStr(imp['summary']), style: const TextStyle(fontSize: 12.5, height: 1.5))),
              if (changes.isNotEmpty) ...[
                const Text('变更条目', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                ...changes.take(30).map((c) => Padding(
                      padding: const EdgeInsets.only(bottom: 3),
                      child: Text('· ${asStr(c['label'] ?? c['kind'] ?? '')} ${asStr(c['name'] ?? c['text'] ?? c.toString())}', style: const TextStyle(fontSize: 12, height: 1.4)),
                    )),
              ],
              if (shots.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text('受影响镜头（${shots.length}）', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                ...shots.take(30).map((s) => Padding(
                      padding: const EdgeInsets.only(bottom: 3),
                      child: Text('· 第${asInt(s['idx']) + 1} 段 ${asStr(s['title'] ?? s['name'] ?? '')}', style: const TextStyle(fontSize: 12, height: 1.4)),
                    )),
              ],
              if (imp.isNotEmpty && shots.isEmpty && changes.isEmpty)
                Container(padding: const EdgeInsets.all(10), decoration: cardDecoration(), child: Text(imp.toString(), style: const TextStyle(fontSize: 11.5, height: 1.5))),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () async {
                      try {
                        final rr = await ref.read(apiProvider)!.bibleImpactRecompute(widget.pid);
                        if (ctx.mounted) setS(() => r = rr);
                        _toast('已重新计算影响');
                      } catch (e) {
                        _toast(e is ApiException ? e.message : '重算失败');
                      }
                    },
                    child: const Text('重新计算'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: imp.isEmpty ? null : () async {
                      final sure = await _confirm('忽略影响', '忽略本次设定变更影响？之后不再提示这些受影响项。');
                      if (sure != true) return;
                      try {
                        await ref.read(apiProvider)!.bibleImpactDismiss(widget.pid);
                        if (ctx.mounted) Navigator.of(ctx).pop();
                        _toast('已忽略影响');
                      } catch (e) {
                        _toast(e is ApiException ? e.message : '操作失败');
                      }
                    },
                    child: const Text('忽略'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: FilledButton(
                    onPressed: imp.isEmpty ? null : () async {
                      final sure = await _confirm('应用影响', '应用影响：把受影响镜头标记为待复核（提示词/成片需重新核对）？');
                      if (sure != true) return;
                      try {
                        await ref.read(apiProvider)!.bibleImpactApply(widget.pid);
                        if (ctx.mounted) Navigator.of(ctx).pop();
                        _toast('已应用影响，相关镜头已标记待复核');
                      } catch (e) {
                        _toast(e is ApiException ? e.message : '操作失败');
                      }
                    },
                    child: const Text('应用影响'),
                  ),
                ),
              ]),
            ],
          );
        }),
      );
    } catch (e) {
      _toast('读取影响失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<bool?> _confirm(String title, String msg) {
    return showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: Text(title),
        content: Text(msg),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('确定')),
        ],
      ),
    );
  }

  Future<void> _openHandoff() async {
    try {
      var r = await ref.read(apiProvider)!.bibleHandoffGet(widget.pid);
      if (!mounted) return;
      var handoff = r['handoff'] == null ? <String, dynamic>{} : asMap(r['handoff']);
      final ctrl = TextEditingController(text: asStr(handoff['text']));
      await showAppSheet<void>(
        context,
        title: '交接单 Handoff',
        child: StatefulBuilder(builder: (ctx, setS) {
          final text = asStr(handoff['text']);
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (text.isNotEmpty) ...[
                Container(padding: const EdgeInsets.all(10), decoration: cardDecoration(), child: SelectableText(text, style: const TextStyle(fontSize: 12.5, height: 1.55))),
                const SizedBox(height: 8),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  OutlinedButton.icon(
                    onPressed: () async {
                      await Clipboard.setData(ClipboardData(text: text));
                      _toast('交接单已复制');
                    },
                    icon: const Icon(Icons.copy_rounded, size: 17),
                    label: const Text('复制全文'),
                  ),
                  OutlinedButton.icon(
                    onPressed: () => SharePlus.instance.share(ShareParams(text: text, title: '觅映交接单')),
                    icon: const Icon(Icons.ios_share_rounded, size: 17),
                    label: const Text('系统分享'),
                  ),
                ]),
              ] else
                const Text('还没有交接单：点下方「生成交接单」由 AI 整理当前项目交接说明。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
              const SizedBox(height: 10),
              TextField(controller: ctrl, minLines: 3, maxLines: 8, decoration: const InputDecoration(labelText: '交接单正文（可手动修改后保存）', isDense: true)),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      try {
                        final rr = await ref.read(apiProvider)!.bibleHandoffMake(widget.pid);
                        if (!ctx.mounted) return;
                        handoff = rr['handoff'] == null ? handoff : asMap(rr['handoff']);
                        ctrl.text = asStr(handoff['text']);
                        setS(() {});
                        _toast('交接单已生成');
                      } catch (e) {
                        _toast(e is ApiException ? e.message : '生成失败');
                      }
                    },
                    icon: const Icon(Icons.auto_awesome_rounded, size: 17),
                    label: const Text('生成交接单'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () async {
                      try {
                        final rr = await ref.read(apiProvider)!.bibleHandoffSave(widget.pid, {'text': ctrl.text});
                        if (!ctx.mounted) return;
                        handoff = rr['handoff'] == null ? handoff : asMap(rr['handoff']);
                        setS(() {});
                        _toast('交接单已保存');
                      } catch (e) {
                        _toast(e is ApiException ? e.message : '保存失败');
                      }
                    },
                    icon: const Icon(Icons.save_rounded, size: 17),
                    label: const Text('保存修改'),
                  ),
                ),
              ]),
            ],
          );
        }),
      );
      ctrl.dispose();
    } catch (e) {
      _toast('读取交接单失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final running = asBool(_extractInfo['running']);
    final task = asMap(_extractInfo['task']);
    final progress = asInt(task['progress']);
    final tabs = <({String key, String label})>[
      (key: 'worldRules', label: '世界观'),
      (key: 'people', label: '人物'),
      (key: 'locations', label: '场景'),
      (key: 'props', label: '道具'),
      (key: 'more', label: '伏笔 / 事件'),
    ];
    final isMore = _tab == 'more';
    final kindsToShow = isMore ? ['relations', 'threads', 'knows', 'events'] : [_tab];
    return Scaffold(
      appBar: AppBar(
        title: const Text('故事档案 Bible'),
        actions: [
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(tooltip: '更多操作', onPressed: _loading ? null : () => _moreMenu(perms.canWrite), icon: const Icon(Icons.more_horiz_rounded)),
        ],
      ),
      bottomNavigationBar: BottomPrimaryBar(
        label: perms.canWrite ? '保存故事档案' : '只读角色（不可保存）',
        loading: _busy == 'save',
        onPressed: !perms.canWrite || _loading ? null : _save,
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 46, radius: 12), SizedBox(height: 10), SkeletonBox(height: 120, radius: 16), SizedBox(height: 10), SkeletonBox(height: 120, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : Column(
                  children: [
                    if (running)
                      Container(
                        margin: const EdgeInsets.fromLTRB(14, 8, 14, 0),
                        padding: const EdgeInsets.all(10),
                        decoration: cardDecoration(borderColor: AppColors.accent.withValues(alpha: 0.4)),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(children: [
                              const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                              const SizedBox(width: 8),
                              Expanded(child: Text('AI 正在提取故事档案… ${progress > 0 ? '$progress%' : ''}（已缓存 ${asInt(_extractInfo['cached'])} 集 / 待处理 ${asInt(_extractInfo['changed'])} 集）', style: const TextStyle(fontSize: 12.5))),
                              TextButton(onPressed: _stopExtract, child: const Text('停止提取', style: TextStyle(color: AppColors.danger))),
                            ]),
                            const SizedBox(height: 6),
                            ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: progress <= 0 ? null : (progress / 100).clamp(0.0, 1.0), minHeight: 5, backgroundColor: AppColors.cardAlt)),
                          ],
                        ),
                      ),
                    SizedBox(
                      height: 46,
                      child: ListView(
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                        children: [
                          for (final t in tabs)
                            Padding(
                              padding: const EdgeInsets.only(right: 7),
                              child: ChoiceChip(
                                label: Text('${t.label}${isMore || t.key != 'more' ? '' : ''}', style: const TextStyle(fontSize: 12)),
                                selected: _tab == t.key,
                                onSelected: (_) => setState(() => _tab = t.key),
                                visualDensity: VisualDensity.compact,
                              ),
                            ),
                        ],
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 0, 14, 4),
                      child: Row(children: [
                        for (final k in kindsToShow)
                          Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                              decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(6)),
                              child: Text('${_kinds[k]!.label} ${_items(k).length}', style: const TextStyle(fontSize: 10.5, color: AppColors.accent)),
                            ),
                          ),
                        const Spacer(),
                        if (perms.canWrite)
                          TextButton.icon(
                            onPressed: () => _editItem(kindsToShow.first, null),
                            icon: const Icon(Icons.add_rounded, size: 17),
                            label: Text('新增${_kinds[kindsToShow.first]!.label}', style: const TextStyle(fontSize: 12.5)),
                          ),
                      ]),
                    ),
                    Expanded(
                      child: RefreshIndicator(
                        onRefresh: _load,
                        child: ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(14, 4, 14, 30),
                          children: [
                            for (final k in kindsToShow) ...[
                              if (isMore) Padding(padding: const EdgeInsets.only(top: 6, bottom: 4), child: Text(_kinds[k]!.label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800))),
                              if (_items(k).isEmpty && !isMore)
                                Container(
                                  padding: const EdgeInsets.all(16),
                                  decoration: cardDecoration(),
                                  child: Text('还没有${_kinds[k]!.label}。点右上「新增」手动添加，或用上方「快速扫描 / AI 提取」。', style: const TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
                                ),
                              ...List.generate(_items(k).length, (i) {
                                final it = _items(k)[i];
                                final title = asStr(it['name'] ?? it['title'] ?? it['text'] ?? it['who'] ?? '条目 ${i + 1}');
                                final sub = _kinds[k]!.fields.where((f) => f.key != 'name' && f.key != 'title' && f.key != 'text' && !f.isBool).map((f) {
                                  final v = it[f.key];
                                  if (v == null || (v is String && v.isEmpty) || (v is List && v.isEmpty)) return '';
                                  return '${f.label}：${v is List ? v.join('、') : v}';
                                }).where((s) => s.isNotEmpty).join(' · ');
                                return Padding(
                                  padding: const EdgeInsets.only(bottom: 8),
                                  child: Material(
                                    color: Colors.transparent,
                                    child: InkWell(
                                      borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                                      onTap: () => _editItem(k, i),
                                      onLongPress: () => _deleteItem(k, i),
                                      child: Container(
                                        padding: const EdgeInsets.all(12),
                                        decoration: cardDecoration(),
                                        child: Row(children: [
                                          Expanded(
                                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                              Text(title.isEmpty ? '（未命名）' : title, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                                              if (sub.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Text(sub, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.45))),
                                            ]),
                                          ),
                                          if (perms.canWrite) IconButton(visualDensity: VisualDensity.compact, onPressed: () => _editItem(k, i), icon: const Icon(Icons.edit_outlined, size: 18, color: AppColors.muted)),
                                        ]),
                                      ),
                                    ),
                                  ),
                                );
                              }),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
    );
  }

  Future<void> _moreMenu(bool canWrite) async {
    final act = await showAppSheet<String>(
      context,
      title: 'Bible 工具',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (canWrite) ListTile(leading: const Icon(Icons.auto_fix_high_rounded, color: AppColors.accent), title: const Text('快速扫描（规则，不调用 AI）'), onTap: () => Navigator.pop(context, 'scan')),
          if (canWrite) ListTile(leading: const Icon(Icons.psychology_rounded, color: AppColors.accent), title: const Text('AI 从剧本提取（可选集 / 模式）'), onTap: () => Navigator.pop(context, 'extract')),
          ListTile(leading: const Icon(Icons.fact_check_outlined, color: AppColors.accent), title: const Text('一致性检查'), onTap: () => Navigator.pop(context, 'check')),
          ListTile(leading: const Icon(Icons.history_rounded, color: AppColors.accent), title: const Text('变更历史 / 差异对比'), onTap: () => Navigator.pop(context, 'history')),
          ListTile(leading: const Icon(Icons.track_changes_rounded, color: AppColors.accent), title: const Text('设定变更影响分析'), onTap: () => Navigator.pop(context, 'impact')),
          ListTile(leading: const Icon(Icons.swap_horiz_rounded, color: AppColors.accent), title: const Text('交接单 Handoff'), onTap: () => Navigator.pop(context, 'handoff')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    switch (act) {
      case 'scan':
        await _scan();
        break;
      case 'extract':
        await _openExtract();
        break;
      case 'check':
        await _check();
        break;
      case 'history':
        await _openHistory();
        break;
      case 'impact':
        await _openImpact();
        break;
      case 'handoff':
        await _openHandoff();
        break;
    }
  }
}
