import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'p4_common.dart';

/// 写作规则 write-skills：列表 / 生效预览 / 试算 / 启停覆盖 / 编辑 / 导入 / 导出 / 删除。
class WriteSkillsPage extends ConsumerStatefulWidget {
  const WriteSkillsPage({super.key});

  @override
  ConsumerState<WriteSkillsPage> createState() => _WriteSkillsPageState();
}

class _WriteSkillsPageState extends ConsumerState<WriteSkillsPage> {
  Map<String, dynamic>? _catalog;
  Map<String, dynamic>? _effective;
  Map<String, dynamic>? _preview;
  bool _loading = true;
  bool _busy = false;
  String _err = '';
  String _search = '';
  String _previewText = '';
  String _previewTask = 'prompt';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final res = await Future.wait([api.p4WriteSkills(), api.p4WriteSkillsEffective()]);
      if (!mounted) return;
      setState(() {
        _catalog = asMap(res[0]);
        _effective = asMap(res[1]);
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

  String _modeOf(String id) {
    final modes = asMap(_effective?['modes']);
    return asStr(modes[id], 'inherit');
  }

  Future<void> _setMode(String id, String mode) async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可修改写作规则开关');
      return;
    }
    setState(() => _busy = true);
    try {
      await api.p4WriteSkillsOverride({'project_id': '', 'scope': 'project', 'modes': {id: mode}});
      final eff = await api.p4WriteSkillsEffective();
      if (mounted) setState(() => _effective = eff);
    } catch (e) {
      p4Toast(context, '保存失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _previewRun() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() => _busy = true);
    try {
      final r = await api.p4WriteSkillsPreview({'text': _previewText, 'task': _previewTask});
      if (mounted) setState(() => _preview = r);
    } catch (e) {
      p4Toast(context, '试算失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _edit(Map<String, dynamic> sk) async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可编辑写作规则');
      return;
    }
    final isBuiltin = asStr(sk['id']).startsWith('builtin:');
    final nameCtrl = TextEditingController(text: asStr(sk['name']));
    final sumCtrl = TextEditingController(text: asStr(sk['summary']));
    final bodyCtrl = TextEditingController(text: asStr(sk['body']));
    String kind = asStr(sk['kind'], 'auto');
    String mode = asStr(sk['mode'], 'auto');
    final kinds = asMapList(_catalog?['kinds']).map((e) => '${e['key']}').toList();
    if (kinds.isNotEmpty && !kinds.contains(kind)) kind = kinds.first;
    await showAppSheet<void>(
      context,
      title: isBuiltin ? '内置写作规则（只读；可另建用户规则）' : '编辑写作规则',
      child: StatefulBuilder(builder: (ctx, setSheet) {
        final can = !isBuiltin;
        return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (isBuiltin) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('内置规则不可改写，可在下方通过开关调整启用模式，或新建用户规则。', color: AppColors.accent, icon: Icons.info_outline_rounded)),
          TextField(controller: nameCtrl, enabled: can, decoration: p4InputDecoration('名称')),
          const SizedBox(height: 8),
          TextField(controller: sumCtrl, enabled: can, decoration: p4InputDecoration('摘要')),
          const SizedBox(height: 8),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final k in kinds)
              ChoiceChip(label: Text('${asMapList(_catalog?['kinds']).firstWhere((e) => '${e['key']}' == k, orElse: () => {'label': k})['label']}', style: const TextStyle(fontSize: 12)), selected: kind == k, onSelected: can ? (_) => setSheet(() => kind = k) : null),
          ]),
          const SizedBox(height: 8),
          Wrap(spacing: 6, children: [
            for (final m in [('on', '始终开启'), ('auto', '按需自动'), ('off', '关闭')])
              ChoiceChip(label: Text(m.$2, style: const TextStyle(fontSize: 12)), selected: mode == m.$1, onSelected: can ? (_) => setSheet(() => mode = m.$1) : null),
          ]),
          const SizedBox(height: 8),
          TextField(
            controller: bodyCtrl,
            enabled: can,
            maxLines: null,
            minLines: 8,
            style: const TextStyle(fontSize: 12.5, height: 1.5),
            decoration: p4InputDecoration('规则正文（Markdown，最多 4000 字）'),
          ),
          const SizedBox(height: 10),
          FilledButton(
            onPressed: can && !_busy
                ? () async {
                    if (nameCtrl.text.trim().isEmpty || bodyCtrl.text.trim().isEmpty) {
                      p4Toast(ctx, '请填写名称和正文');
                      return;
                    }
                    setState(() => _busy = true);
                    try {
                      final payload = <String, dynamic>{
                        'name': nameCtrl.text.trim(),
                        'summary': sumCtrl.text.trim(),
                        'body': bodyCtrl.text.trim(),
                        'kind': kind,
                        'mode': mode,
                      };
                      if (!isBuiltin) payload['id'] = asStr(sk['id']);
                      await api.p4WriteSkillSave(payload);
                      if (mounted && Navigator.of(ctx).canPop()) Navigator.of(ctx).pop();
                      p4Toast(context, '已保存');
                      await _load();
                    } catch (e) {
                      p4Toast(ctx, '保存失败：${p4Err(e)}');
                    } finally {
                      if (mounted) setState(() => _busy = false);
                    }
                  }
                : null,
            child: Text(can ? '保存' : '内置规则不可改写'),
          ),
          if (can) ...[
            const SizedBox(height: 6),
            OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger),
              onPressed: _busy
                  ? null
                  : () async {
                      final ok = await p4Confirm(ctx, title: '删除写作规则', message: '删除「${asStr(sk['name'])}」？', confirmText: '删除', danger: true);
                      if (ok != true) return;
                      try {
                        await api.p4WriteSkillDelete(asStr(sk['id']));
                        if (mounted && Navigator.of(ctx).canPop()) Navigator.of(ctx).pop();
                        p4Toast(context, '已删除');
                        await _load();
                      } catch (e) {
                        p4Toast(ctx, '删除失败：${p4Err(e)}');
                      }
                    },
              child: const Text('删除此规则'),
            ),
          ],
        ]);
      }),
    );
  }

  Future<void> _import() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可导入写作规则');
      return;
    }
    final md = await p4PromptText(context, title: '导入 SKILL.md', hint: '粘贴含 front matter 的 SKILL.md 内容', maxLines: 14, confirmText: '导入');
    if (md == null || md.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      final r = await api.p4WriteSkillImport(md);
      p4Toast(context, '已导入：${asMap(r['skill'])['name'] ?? ''}');
      await _load();
    } catch (e) {
      p4Toast(context, '导入失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _export(Map<String, dynamic> sk) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final r = await api.p4WriteSkillExport(asStr(sk['id']));
      final md = asStr(r['markdown']);
      await showAppSheet<void>(
        context,
        title: '导出 ${asStr(sk['name'])}',
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Container(
            constraints: const BoxConstraints(maxHeight: 260),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
            child: SingleChildScrollView(child: SelectableText(md, style: const TextStyle(fontSize: 11.5, height: 1.5, fontFamily: 'monospace'))),
          ),
          const SizedBox(height: 10),
          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
            OutlinedButton.icon(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: md));
                p4Toast(context, '已复制 Markdown');
              },
              icon: const Icon(Icons.copy_rounded, size: 16),
              label: const Text('复制'),
            ),
            const SizedBox(width: 8),
            FilledButton.icon(
              onPressed: () => SharePlus.instance.share(ShareParams(text: md, title: asStr(sk['name']))),
              icon: const Icon(Icons.share_rounded, size: 16),
              label: const Text('分享'),
            ),
          ]),
        ]),
      );
    } catch (e) {
      p4Toast(context, '导出失败：${p4Err(e)}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final skills = asMapList(_catalog?['skills']);
    final kw = _search.trim().toLowerCase();
    final visible = kw.isEmpty ? skills : skills.where((s) => (asStr(s['name']) + asStr(s['summary']) + asStr(s['id'])).toLowerCase().contains(kw)).toList();
    final kindLabel = {for (final k in asMapList(_catalog?['kinds'])) '${k['key']}': asStr(k['label'], '${k['key']}')};
    final grouped = <String, List<Map<String, dynamic>>>{};
    for (final s in visible) {
      grouped.putIfAbsent(asStr(s['kind'], 'auto'), () => []).add(s);
    }
    return Scaffold(
      appBar: AppBar(
        title: const Text('写作规则'),
        actions: [
          IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(onPressed: perms.isOwner ? _import : null, icon: const Icon(Icons.file_upload_outlined), tooltip: '导入 SKILL.md（仅机主）'),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：启停 / 编辑 / 导入仅机主可操作')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else ...[
              P4SectionTitle('生效试算与预览'),
              P4Card(children: [
                TextField(
                  onChanged: (v) => _previewText = v,
                  decoration: p4InputDecoration('输入一段文本', hint: '看会命中哪些写作规则'),
                  maxLines: 2,
                ),
                const SizedBox(height: 6),
                Wrap(spacing: 6, children: [
                  for (final t in ['prompt', 'storyboard', 'script', 'author'])
                    ChoiceChip(label: Text(t, style: const TextStyle(fontSize: 12)), selected: _previewTask == t, onSelected: (_) => setState(() => _previewTask = t)),
                ]),
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _previewRun,
                    icon: const Icon(Icons.play_arrow_rounded, size: 18),
                    label: const Text('试算预览'),
                  ),
                ),
                if (_preview != null) ...[
                  const SizedBox(height: 8),
                  P4Kv('命中规则', asMapList(_preview?['active']).map((e) => asStr(e['name'], asStr(e['id']))).join('、')),
                  const SizedBox(height: 4),
                  P4JsonView(_preview ?? const {}, maxHeight: 180),
                ],
              ]),
              const SizedBox(height: 8),
              TextField(onChanged: (v) => setState(() => _search = v), decoration: p4InputDecoration('搜索写作规则', hint: '名称 / 摘要 / id')),
              const SizedBox(height: 8),
              for (final k in grouped.keys) ...[
                P4SectionTitle('${kindLabel[k] ?? k}（${grouped[k]!.length}）'),
                ...grouped[k]!.map((s) {
                  final id = asStr(s['id']);
                  final builtin = id.startsWith('builtin:');
                  final effMode = _modeOf(id);
                  final modeSelected = effMode == 'inherit' ? asStr(s['mode'], 'auto') : effMode;
                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(11),
                    decoration: cardDecoration(),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(child: Text(asStr(s['name'], id), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700))),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(color: (builtin ? AppColors.muted : AppColors.accent).withValues(alpha: 0.16), borderRadius: BorderRadius.circular(6)),
                          child: Text(builtin ? '内置' : '用户', style: TextStyle(fontSize: 10.5, color: builtin ? AppColors.muted : AppColors.accent)),
                        ),
                      ]),
                      if (asStr(s['summary']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Text(asStr(s['summary']), style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4))),
                      const SizedBox(height: 6),
                      Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                        for (final m in [('on', '开启'), ('auto', '自动'), ('off', '关闭')])
                          ChoiceChip(
                            label: Text(m.$2, style: const TextStyle(fontSize: 11.5)),
                            selected: modeSelected == m.$1,
                            onSelected: (perms.isOwner && !_busy) ? (_) => _setMode(id, m.$1) : null,
                            visualDensity: VisualDensity.compact,
                          ),
                        if (effMode != 'inherit') Text('已覆盖默认', style: const TextStyle(fontSize: 10.5, color: AppColors.warn)),
                      ]),
                      const SizedBox(height: 6),
                      Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                        TextButton(onPressed: () => _export(s), child: const Text('导出')),
                        TextButton(onPressed: perms.isOwner ? () => _edit(s) : null, child: Text(perms.isOwner ? (builtin ? '查看' : '编辑') : '只读')),
                      ]),
                    ]),
                  );
                }),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
