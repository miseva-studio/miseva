import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'p4_common.dart';
import 'providers_page.dart' show p4Pick;

const _recipeKinds = [
  ('camera', '运镜'),
  ('acting', '表演'),
  ('relation', '关系'),
  ('lighting', '光线'),
  ('composition', '构图'),
];

/// 方案配方库：目录 / 启停 / 路由试算 / 兼容矩阵 / 高级管理（仅机主）。
class RecipesPage extends ConsumerStatefulWidget {
  const RecipesPage({super.key});

  @override
  ConsumerState<RecipesPage> createState() => _RecipesPageState();
}

class _RecipesPageState extends ConsumerState<RecipesPage> {
  Map<String, dynamic>? _manage;
  Map<String, dynamic>? _compat;
  String _kind = 'camera';
  bool _loading = true;
  bool _busy = false;
  String _err = '';
  final _routeCtrl = TextEditingController();
  Map<String, dynamic>? _routeRes;
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _routeCtrl.dispose();
    super.dispose();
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
        api.p4RecipesManage(),
        api.p4RecipeCompat().catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      setState(() {
        _manage = asMap(res[0]);
        _compat = asMap(res[1]);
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

  Future<void> _toggle(String kind, Map<String, dynamic> row, bool on) async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可启停配方');
      return;
    }
    setState(() => _busy = true);
    try {
      await api.p4RecipeToggle(kind, row['id'], on);
      if (mounted) setState(() => row['disabled'] = !on);
    } catch (e) {
      p4Toast(context, '切换失败：${p4Err(e)}');
      await _load();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _runRoute() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final text = _routeCtrl.text.trim();
    if (text.isEmpty) {
      p4Toast(context, '请输入一段需求说明');
      return;
    }
    setState(() => _busy = true);
    try {
      final r = await api.p4RecipeRoute({'text': text});
      if (mounted) setState(() => _routeRes = r);
    } catch (e) {
      p4Toast(context, '试算失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _advanced() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '高级配方管理仅机主可用');
      return;
    }
    await showAppSheet<void>(
      context,
      title: '配方高级管理（仅机主）',
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        P4Banner('保存前会校验 JSON 合法性；导入/删除/恢复默认均有二次确认。', color: AppColors.accent, icon: Icons.shield_outlined),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => _editRaw(),
          icon: const Icon(Icons.code_rounded, size: 18),
          label: const Text('查看 / 编辑某条配方原始 JSON'),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => _importJson(),
          icon: const Icon(Icons.file_upload_outlined, size: 18),
          label: const Text('导入配方 JSON'),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => _exportRecipes(),
          icon: const Icon(Icons.file_download_outlined, size: 18),
          label: const Text('导出全部自建 / 覆盖配方'),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => _restoreDefault(),
          icon: const Icon(Icons.restore_rounded, size: 18),
          label: const Text('恢复默认（清除覆盖）'),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => _editCompat(),
          icon: const Icon(Icons.rule_rounded, size: 18),
          label: const Text('编辑画风兼容跳过矩阵'),
        ),
      ]),
    );
  }

  Future<(String, String)?> _pickRecipe() async {
    final byKind = asMap(_manage?['byKind']);
    final options = <(String, String)>[];
    for (final k in _recipeKinds) {
      for (final r in asMapList(byKind[k.$1])) {
        options.add(('${k.$1}:${asStr(r['id'])}', '${k.$2} · ${asStr(r['name'], asStr(r['id']))}'));
      }
    }
    final picked = await p4Pick(context, '选择配方', options);
    if (picked == null) return null;
    final i = picked.indexOf(':');
    if (i <= 0) return null;
    return (picked.substring(0, i), picked.substring(i + 1));
  }

  Future<void> _editRaw([(String, String)? sel]) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final target = sel ?? await _pickRecipe();
    if (target == null) return;
    if (!mounted) return;
    try {
      final r = await api.p4RecipeRaw(target.$1, target.$2);
      final raw = r['recipe'] ?? const {};
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '编辑配方 ${target.$1}:${target.$2}',
        child: _RecipeRawEditor(api: api, kind: target.$1, id: target.$2, raw: raw, onSaved: _load),
      );
    } catch (e) {
      p4Toast(context, '读取配方失败：${p4Err(e)}');
    }
  }

  Future<void> _importJson() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final txt = await p4PromptText(context, title: '导入配方 JSON（粘贴内容）', hint: '{"items":[...]} 或 [...]', maxLines: 12, confirmText: '导入');
    if (txt == null) return;
    try {
      final parsed = jsonDecode(txt);
      final ok = await p4Confirm(context, title: '确认导入', message: '将导入配方 JSON（同名冲突策略：rename 重命名保留原配方）。', confirmText: '确认导入');
      if (ok != true) return;
      final r = await api.p4RecipeImport(parsed);
      p4Toast(context, '导入完成：${r['added'] ?? r['imported'] ?? '已提交'}');
      await _load();
    } catch (e) {
      p4Toast(context, '导入失败：${e is FormatException ? 'JSON 格式错误：$e' : p4Err(e)}');
    }
  }

  Future<void> _exportRecipes() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final r = await api.p4RecipeExport(_kind);
      await SharePlus.instance.share(ShareParams(text: JsonEncoder.withIndent('  ').convert(r), title: '觅映配方导出（$_kind）'));
    } catch (e) {
      p4Toast(context, '导出失败：${p4Err(e)}');
    }
  }

  Future<void> _restoreDefault() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final byKind = asMap(_manage?['byKind']);
    final options = <(String, String)>[];
    for (final k in _recipeKinds) {
      for (final r in asMapList(byKind[k.$1])) {
        if (asBool(r['overridden']) || asBool(r['disabled'])) {
          options.add(('${k.$1}:${asStr(r['id'])}', '${k.$2} · ${asStr(r['name'], asStr(r['id']))}'));
        }
      }
    }
    final picked = await p4Pick(context, '选择要恢复默认的配方', options);
    if (picked == null) return;
    final i = picked.indexOf(':');
    if (i <= 0) return;
    final ok = await p4Confirm(context, title: '恢复默认', message: '将清除该配方的自定义覆盖并恢复内置默认？', confirmText: '恢复默认', danger: true);
    if (ok != true) return;
    try {
      await api.p4RecipeRestore(picked.substring(0, i), picked.substring(i + 1));
      p4Toast(context, '已恢复默认');
      await _load();
    } catch (e) {
      p4Toast(context, '恢复失败：${p4Err(e)}');
    }
  }

  Future<void> _editCompat() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final cur = _compat?['rules'];
    final txt = await p4PromptText(context, title: '兼容矩阵 rules JSON', initial: JsonEncoder.withIndent('  ').convert(cur ?? const []), maxLines: 16, confirmText: '校验并保存');
    if (txt == null) return;
    try {
      final parsed = jsonDecode(txt);
      if (parsed is! List) throw const FormatException('rules 必须是数组');
      final ok = await p4Confirm(context, title: '保存兼容矩阵', message: '保存后将影响带画风标签时跳过的配方规则。', confirmText: '保存');
      if (ok != true) return;
      final r = await api.p4RecipeCompatSave({'rules': parsed});
      if (mounted) setState(() => _compat = r);
      p4Toast(context, '已保存兼容矩阵');
    } catch (e) {
      p4Toast(context, '保存失败：${e is FormatException ? 'JSON 格式错误：$e' : p4Err(e)}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final byKind = asMap(_manage?['byKind']);
    final rows = asMapList(byKind[_kind]);
    final kw = _search.trim().toLowerCase();
    final visible = kw.isEmpty ? rows : rows.where((r) => (asStr(r['name']) + asStr(r['zh']) + asStr(r['id'])).toLowerCase().contains(kw)).toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('方案配方库'),
        actions: [
          IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(onPressed: perms.isOwner ? _advanced : null, icon: const Icon(Icons.settings_suggest_outlined), tooltip: '高级管理（仅机主）'),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：启停与高级管理仅机主可操作')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else ...[
              P4SectionTitle('路由试算'),
              P4Card(children: [
                TextField(controller: _routeCtrl, decoration: p4InputDecoration('输入需求说明', hint: '如：雨夜街头痛哭，特写，冷色调'), maxLines: 2),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _runRoute,
                    icon: _busy ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.route_rounded, size: 18),
                    label: const Text('试算匹配配方'),
                  ),
                ),
                if (_routeRes != null) ...[
                  const SizedBox(height: 8),
                  P4Kv('routing', asStr(_routeRes?['routing'], 'auto')),
                  P4Kv('dims', JsonEncoder().convert(asMap(_routeRes?['dims']))),
                  P4Kv('picked', asMapList(_routeRes?['picked']).map((e) => asStr(e['name'], asStr(e['id'], '$e'))).join('、')),
                  P4Kv('skipped', asMapList(_routeRes?['skipped']).map((e) => asStr(e['name'], asStr(e['id'], '$e'))).join('、')),
                  const SizedBox(height: 6),
                  if (asStr(_routeRes?['tail']).isNotEmpty)
                    Container(
                      constraints: const BoxConstraints(maxHeight: 160),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
                      child: SingleChildScrollView(child: SelectableText(asStr(_routeRes?['tail']), style: const TextStyle(fontSize: 11.5, height: 1.5))),
                    ),
                ],
              ]),
              const SizedBox(height: 10),
              P4SectionTitle('配方列表'),
              Wrap(spacing: 6, runSpacing: 6, children: [
                for (final k in _recipeKinds)
                  ChoiceChip(
                    label: Text('${k.$2}（${asMapList(byKind[k.$1]).length}）', style: const TextStyle(fontSize: 12)),
                    selected: _kind == k.$1,
                    onSelected: (_) => setState(() => _kind = k.$1),
                  ),
              ]),
              const SizedBox(height: 8),
              TextField(
                onChanged: (v) => setState(() => _search = v),
                decoration: p4InputDecoration('搜索配方', hint: '名称 / id / 中文'),
              ),
              const SizedBox(height: 8),
              if (visible.isEmpty)
                P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('该分类下没有匹配的配方', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
              else
                ...visible.map((r) {
                  final enabled = !asBool(r['disabled']);
                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.fromLTRB(11, 8, 6, 8),
                    decoration: cardDecoration(),
                    child: Row(children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(asStr(r['name'], asStr(r['id'])), style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: enabled ? AppColors.text : AppColors.muted)),
                          const SizedBox(height: 2),
                          Text('${asStr(r['id'])} · ${asBool(r['builtin']) ? (asBool(r['overridden']) ? '内置（已覆盖）' : '内置') : asStr(r['source'], '自建')}${enabled ? '' : ' · 已停用'}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                          if (asStr(r['zh']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 2), child: Text(asStr(r['zh']), style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4), maxLines: 2, overflow: TextOverflow.ellipsis)),
                        ]),
                      ),
                      Switch(
                        value: enabled,
                        onChanged: (perms.isOwner && !_busy) ? (v) => _toggle(_kind, r, v) : null,
                      ),
                    ]),
                  );
                }),
              const SizedBox(height: 10),
              P4SectionTitle('画风兼容矩阵'),
              P4Card(children: [
                P4Kv('tags', '${asMapList(_compat?['tags']).length} 个画风标签'),
                P4Kv('rules', '${asMapList(_compat?['rules']).length} 条跳过规则'),
                const SizedBox(height: 6),
                P4JsonView(_compat ?? const {}, maxHeight: 180),
              ]),
            ],
          ],
        ),
      ),
    );
  }
}

/// 原始配方 JSON 编辑器：先 jsonDecode 校验合法才允许保存。
class _RecipeRawEditor extends StatefulWidget {
  final dynamic api;
  final String kind;
  final String id;
  final dynamic raw;
  final Future<void> Function() onSaved;
  const _RecipeRawEditor({required this.api, required this.kind, required this.id, required this.raw, required this.onSaved});

  @override
  State<_RecipeRawEditor> createState() => _RecipeRawEditorState();
}

class _RecipeRawEditorState extends State<_RecipeRawEditor> {
  late final TextEditingController _ctrl;
  String _err = '';
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: JsonEncoder.withIndent('  ').convert(widget.raw));
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _format() {
    try {
      final p = jsonDecode(_ctrl.text);
      _ctrl.text = JsonEncoder.withIndent('  ').convert(p);
      setState(() => _err = '');
    } catch (e) {
      setState(() => _err = 'JSON 格式错误：$e');
    }
  }

  Future<void> _save() async {
    dynamic parsed;
    try {
      parsed = jsonDecode(_ctrl.text);
      if (parsed is! Map) throw const FormatException('配方必须是 JSON 对象');
    } catch (e) {
      setState(() => _err = 'JSON 格式错误：$e');
      return;
    }
    setState(() {
      _err = '';
      _saving = true;
    });
    try {
      await widget.api.p4RecipeSave(widget.kind, Map<String, dynamic>.from(parsed));
      if (mounted) Navigator.of(context).pop();
      await widget.onSaved();
    } catch (e) {
      if (mounted) setState(() => _err = '保存失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    final ok = await p4Confirm(context, title: '删除配方', message: '删除自建配方 ${widget.kind}:${widget.id}？此操作不可撤销。', confirmText: '删除', danger: true);
    if (ok != true) return;
    setState(() => _saving = true);
    try {
      await widget.api.p4RecipeDelete(widget.kind, widget.id);
      if (mounted) Navigator.of(context).pop();
      await widget.onSaved();
    } catch (e) {
      if (mounted) setState(() => _err = '删除失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 300),
        child: TextField(
          controller: _ctrl,
          enabled: !_saving,
          maxLines: null,
          minLines: 10,
          style: const TextStyle(fontSize: 11.5, fontFamily: 'monospace'),
          decoration: InputDecoration(border: const OutlineInputBorder(), isDense: true, errorText: _err.isEmpty ? null : _err),
        ),
      ),
      const SizedBox(height: 8),
      Wrap(spacing: 8, runSpacing: 6, alignment: WrapAlignment.end, children: [
        OutlinedButton(onPressed: _saving ? null : _format, child: const Text('格式化')),
        OutlinedButton(
          onPressed: _saving ? null : _delete,
          style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger),
          child: const Text('删除'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: Text(_saving ? '保存中…' : '保存'),
        ),
      ]),
    ]);
  }
}
