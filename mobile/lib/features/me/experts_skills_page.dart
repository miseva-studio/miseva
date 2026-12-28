import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import '../../core/network/api_client.dart';
import '../../core/network/file_download.dart' show safeFileName;
import 'p4_common.dart';

/// 专家列表：新建 / 编辑 / 删除 / 导入内置种子 / 导出专家包。
class ExpertsPage extends ConsumerStatefulWidget {
  const ExpertsPage({super.key});

  @override
  ConsumerState<ExpertsPage> createState() => _ExpertsPageState();
}

class _ExpertsPageState extends ConsumerState<ExpertsPage> {
  List<Map<String, dynamic>> _list = [];
  bool _loading = true;
  bool _busy = false;
  String _err = '';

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
      final l = await api.experts();
      if (mounted) {
        setState(() {
          _list = l;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _err = p4Err(e);
          _loading = false;
        });
      }
    }
  }

  Future<void> _edit({Map<String, dynamic>? existing}) async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可新建 / 编辑专家');
      return;
    }
    final nameCtrl = TextEditingController(text: asStr(existing?['name']));
    final descrCtrl = TextEditingController(text: asStr(existing?['descr']));
    String policy = asStr(existing?['copy_policy'], 'copy');
    bool allowDownload = asInt(existing?['allow_download'], 1) != 0;
    await showAppSheet<void>(
      context,
      title: existing == null ? '新建专家' : '编辑专家',
      child: StatefulBuilder(builder: (ctx, setSheet) {
        return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(controller: nameCtrl, decoration: p4InputDecoration('专家名称')),
          const SizedBox(height: 8),
          TextField(controller: descrCtrl, maxLines: 4, decoration: p4InputDecoration('描述')),
          const SizedBox(height: 8),
          Wrap(spacing: 6, children: [
            for (final p in [('copy', '可复制'), ('readonly', '只读'), ('forbid', '禁止复制')])
              ChoiceChip(label: Text(p.$2, style: const TextStyle(fontSize: 12)), selected: policy == p.$1, onSelected: (_) => setSheet(() => policy = p.$1)),
          ]),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: allowDownload,
            onChanged: (v) => setSheet(() => allowDownload = v),
            title: const Text('允许导出下载', style: TextStyle(fontSize: 13.5)),
          ),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: _busy
                ? null
                : () async {
                    if (nameCtrl.text.trim().isEmpty) {
                      p4Toast(ctx, '请填写专家名称');
                      return;
                    }
                    setState(() => _busy = true);
                    try {
                      final body = {'name': nameCtrl.text.trim(), 'descr': descrCtrl.text.trim(), 'copy_policy': policy, 'allow_download': allowDownload ? 1 : 0};
                      if (existing == null) {
                        await api.p4CreateExpert(body);
                      } else {
                        await api.p4PatchExpert(asStr(existing['id']), body);
                      }
                      if (mounted && Navigator.of(ctx).canPop()) Navigator.of(ctx).pop();
                      p4Toast(context, '已保存');
                      await _load();
                    } catch (e) {
                      p4Toast(ctx, '保存失败：${p4Err(e)}');
                    } finally {
                      if (mounted) setState(() => _busy = false);
                    }
                  },
            child: Text(existing == null ? '创建' : '保存'),
          ),
        ]);
      }),
    );
  }

  Future<void> _delete(Map<String, dynamic> e) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final ok = await p4Confirm(context, title: '删除专家', message: '删除「${asStr(e['name'])}」及其下所有技能？此操作不可撤销。', confirmText: '删除', danger: true);
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await api.p4DeleteExpert(asStr(e['id']));
      p4Toast(context, '已删除');
      await _load();
    } catch (err) {
      p4Toast(context, '删除失败：${p4Err(err)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _seed() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final ok = await p4Confirm(context, title: '导入内置专家种子', message: '将从官方仓库拉取内置专家 / 技能种子并合并导入（已存在的同 slug 会更新）。', confirmText: '确认导入');
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      final r = await api.p4SeedExperts();
      p4Toast(context, '导入完成：专家 +${asInt(r['experts_added'])}，技能 +${asInt(r['skills_added'])} / 更新 ${asInt(r['skills_updated'])}');
      await _load();
    } catch (e) {
      p4Toast(context, '导入失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _export(Map<String, dynamic> e) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final r = await api.p4ExportExpert(asStr(e['id']));
      final dir = await getTemporaryDirectory();
      final f = File('${dir.path}/expert-${safeName(asStr(e['name']))}.json');
      await f.writeAsString(JsonEncoder.withIndent('  ').convert(r));
      if (!mounted) return;
      await SharePlus.instance.share(ShareParams(files: [XFile(f.path)], text: '觅映专家包：${asStr(e['name'])}'));
    } catch (err) {
      p4Toast(context, '导出失败：${p4Err(err)}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.read(permissionsProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('专家与技能'),
        actions: [
          IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(onPressed: perms.isOwner && !_busy ? _seed : null, icon: const Icon(Icons.download_for_offline_outlined), tooltip: '导入内置种子（仅机主）'),
          IconButton(onPressed: perms.isOwner ? () => _edit() : null, icon: const Icon(Icons.add_rounded), tooltip: '新建专家（仅机主）'),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：专家与技能的编辑 / 导入仅机主可操作')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else if (_list.isEmpty)
              P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('还没有专家，可点右上角导入内置种子或新建', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
            else
              ..._list.map((e) {
                final id = asStr(e['id']);
                final count = asInt(e['skills']);
                return Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(11),
                  decoration: cardDecoration(),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Expanded(child: Text(asStr(e['name'], '未命名专家'), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700))),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                        decoration: BoxDecoration(color: AppColors.accent.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(6)),
                        child: Text('$count 个技能', style: const TextStyle(fontSize: 10.5, color: AppColors.accent)),
                      ),
                    ]),
                    if (asStr(e['descr']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Text(asStr(e['descr']), style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.45), maxLines: 3, overflow: TextOverflow.ellipsis)),
                    const SizedBox(height: 6),
                    Wrap(
                      alignment: WrapAlignment.end,
                      spacing: 4,
                      runSpacing: 4,
                      children: [
                        TextButton(
                          onPressed: () async {
                            await Navigator.of(context).push(MaterialPageRoute(builder: (_) => ExpertSkillsPage(eid: id, name: asStr(e['name']))));
                            _load();
                          },
                          child: const Text('管理技能'),
                        ),
                        TextButton(onPressed: () => _export(e), child: const Text('导出')),
                        if (perms.isOwner) ...[
                          TextButton(onPressed: _busy ? null : () => _edit(existing: e), child: const Text('编辑')),
                          TextButton(onPressed: _busy ? null : () => _delete(e), style: TextButton.styleFrom(foregroundColor: AppColors.danger), child: const Text('删除')),
                        ],
                      ],
                    ),
                  ]),
                );
              }),
          ],
        ),
      ),
    );
  }
}

String safeName(String s) {
  final t = s.replaceAll(RegExp(r'[^A-Za-z0-9_\-\u4e00-\u9fff]'), '_');
  return t.isEmpty ? 'expert' : t;
}

/// 某个专家下的技能列表：新建 / 导入 / 编辑（Markdown + AI 润色确认采用）/ 下载 zip / 删除。
class ExpertSkillsPage extends ConsumerStatefulWidget {
  final String eid;
  final String name;
  const ExpertSkillsPage({super.key, required this.eid, required this.name});

  @override
  ConsumerState<ExpertSkillsPage> createState() => _ExpertSkillsPageState();
}

class _ExpertSkillsPageState extends ConsumerState<ExpertSkillsPage> {
  List<Map<String, dynamic>> _list = [];
  bool _loading = true;
  bool _busy = false;
  String _err = '';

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
      final l = await api.expertSkills(widget.eid);
      if (mounted) {
        setState(() {
          _list = l;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _err = p4Err(e);
          _loading = false;
        });
      }
    }
  }

  Future<void> _importJson() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可导入技能');
      return;
    }
    final txt = await p4PromptText(context, title: '导入技能 JSON', hint: '粘贴技能对象或数组 JSON', maxLines: 12, confirmText: '导入');
    if (txt == null) return;
    try {
      final parsed = jsonDecode(txt);
      final ok = await p4Confirm(context, title: '确认导入技能', message: '将把该技能导入到专家「${widget.name}」？', confirmText: '确认导入');
      if (ok != true) return;
      setState(() => _busy = true);
      final r = await api.p4ImportExpertSkill(widget.eid, parsed);
      p4Toast(context, '导入完成${r['added'] != null ? ' +${r['added']}' : ''}');
      await _load();
    } catch (e) {
      p4Toast(context, '导入失败：${e is FormatException ? 'JSON 格式错误' : p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _newSkill() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可新建技能');
      return;
    }
    final slugCtrl = TextEditingController();
    final nameCtrl = TextEditingController();
    final descrCtrl = TextEditingController();
    final mdCtrl = TextEditingController();
    await showAppSheet<void>(
      context,
      title: '新建技能',
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        TextField(controller: slugCtrl, decoration: p4InputDecoration('技能标识 slug', hint: '英文短名，如 storyboard-check')),
        const SizedBox(height: 8),
        TextField(controller: nameCtrl, decoration: p4InputDecoration('中文展示名')),
        const SizedBox(height: 8),
        TextField(controller: descrCtrl, decoration: p4InputDecoration('描述（触发时机 / 解决什么问题）'), maxLines: 2),
        const SizedBox(height: 8),
        TextField(controller: mdCtrl, decoration: p4InputDecoration('SKILL.md 正文'), maxLines: null, minLines: 6, style: const TextStyle(fontSize: 12, fontFamily: 'monospace')),
        const SizedBox(height: 10),
        FilledButton(
          onPressed: _busy
              ? null
              : () async {
                  if (slugCtrl.text.trim().isEmpty) {
                    p4Toast(context, '请填写 slug');
                    return;
                  }
                  setState(() => _busy = true);
                  try {
                    await api.p4CreateExpertSkill(widget.eid, {
                      'slug': slugCtrl.text.trim(),
                      'name_cn': nameCtrl.text.trim(),
                      'descr': descrCtrl.text.trim(),
                      'skill_md': mdCtrl.text,
                    });
                    if (mounted) Navigator.of(context).pop();
                    p4Toast(context, '已创建技能');
                    await _load();
                  } catch (e) {
                    p4Toast(context, '创建失败：${p4Err(e)}');
                  } finally {
                    if (mounted) setState(() => _busy = false);
                  }
                },
          child: const Text('创建'),
        ),
      ]),
    );
  }

  Future<void> _openSkill(Map<String, dynamic> s) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final detail = await api.p4SkillGet(asStr(s['id']));
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: asStr(s['name_cn'], asStr(s['slug'], '技能')),
        child: _SkillEditor(api: api, skill: detail, onChanged: _load),
      );
    } catch (e) {
      p4Toast(context, '读取技能失败：${p4Err(e)}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.read(permissionsProvider);
    return Scaffold(
      appBar: AppBar(
        title: Text('${widget.name} · 技能'),
        actions: [
          IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(onPressed: perms.isOwner && !_busy ? _importJson : null, icon: const Icon(Icons.file_upload_outlined), tooltip: '导入技能 JSON'),
          IconButton(onPressed: perms.isOwner ? _newSkill : null, icon: const Icon(Icons.add_rounded), tooltip: '新建技能'),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：技能的编辑 / 删除 / 润色仅机主可操作')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else if (_list.isEmpty)
              P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('该专家下还没有技能', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
            else
              ..._list.map((s) => Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(11),
                    decoration: cardDecoration(),
                    child: InkWell(
                      onTap: () => _openSkill(s),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text('${asStr(s['emoji'])} ${asStr(s['name_cn'], asStr(s['slug']))}'.trim(), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 2),
                            Text('${asStr(s['slug'])} · ${asStr(s['source'])}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                            if (asStr(s['descr']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Text(asStr(s['descr']), style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4), maxLines: 2, overflow: TextOverflow.ellipsis)),
                          ]),
                        ),
                        const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                      ]),
                    ),
                  )),
          ],
        ),
      ),
    );
  }
}

/// 技能详情编辑器：原生 Markdown 代码编辑 + AI 润色（预览确认采用，不静默覆盖）+ 下载 zip + 删除。
class _SkillEditor extends StatefulWidget {
  final ApiClient api;
  final Map<String, dynamic> skill;
  final Future<void> Function() onChanged;
  const _SkillEditor({required this.api, required this.skill, required this.onChanged});

  @override
  State<_SkillEditor> createState() => _SkillEditorState();
}

class _SkillEditorState extends State<_SkillEditor> {
  late final TextEditingController _md;
  late final TextEditingController _descr;
  late final TextEditingController _nameCn;
  bool _saving = false;
  bool _polishing = false;
  String _msg = '';
  String? _polished;

  @override
  void initState() {
    super.initState();
    _md = TextEditingController(text: asStr(widget.skill['skill_md_effective'], asStr(widget.skill['skill_md'])));
    _descr = TextEditingController(text: asStr(widget.skill['descr']));
    _nameCn = TextEditingController(text: asStr(widget.skill['name_cn']));
  }

  @override
  void dispose() {
    _md.dispose();
    _descr.dispose();
    _nameCn.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final perms = ProviderScope.containerOf(context).read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可编辑技能');
      return;
    }
    setState(() {
      _saving = true;
      _msg = '';
    });
    try {
      await widget.api.p4SkillPatch(asStr(widget.skill['id']), {
        'skill_md': _md.text,
        'descr': _descr.text.trim(),
        'name_cn': _nameCn.text.trim(),
      });
      setState(() => _msg = '已保存');
      await widget.onChanged();
    } catch (e) {
      setState(() => _msg = '保存失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _polish() async {
    final perms = ProviderScope.containerOf(context).read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可 AI 润色');
      return;
    }
    setState(() {
      _polishing = true;
      _msg = '';
      _polished = null;
    });
    try {
      final r = await widget.api.skillsPolish(_descr.text, name: _nameCn.text, kind: 'skill_desc');
      if (mounted) setState(() => _polished = asStr(r['text']));
    } catch (e) {
      if (mounted) setState(() => _msg = '润色失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _polishing = false);
    }
  }

  Future<void> _download() async {
    setState(() => _saving = true);
    try {
      final r = await widget.api.p4SkillDownload(asStr(widget.skill['id']));
      final bytes = r['bytes'] is List<int> ? Uint8List.fromList(r['bytes'] as List<int>) : Uint8List(0);
      final dir = await getTemporaryDirectory();
      final f = File('${dir.path}/${safeFileName(asStr(widget.skill['slug'], 'skill'))}.zip');
      await f.writeAsBytes(bytes);
      if (!mounted) return;
      await SharePlus.instance.share(ShareParams(files: [XFile(f.path)], text: asStr(widget.skill['slug'], 'skill')));
    } catch (e) {
      p4Toast(context, '下载失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _delete() async {
    final perms = ProviderScope.containerOf(context).read(permissionsProvider);
    if (!perms.isOwner) return;
    final ok = await p4Confirm(context, title: '删除技能', message: '删除技能「${asStr(widget.skill['slug'])}」？此操作不可撤销。', confirmText: '删除', danger: true);
    if (ok != true) return;
    setState(() => _saving = true);
    try {
      await widget.api.p4SkillDelete(asStr(widget.skill['id']));
      if (mounted) Navigator.of(context).pop();
      await widget.onChanged();
    } catch (e) {
      if (mounted) setState(() => _msg = '删除失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ProviderScope.containerOf(context).read(permissionsProvider);
    final can = perms.isOwner;
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (!can) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色只读：仅机主可编辑技能')),
      TextField(controller: _nameCn, enabled: can, decoration: p4InputDecoration('中文展示名')),
      const SizedBox(height: 8),
      TextField(controller: _descr, enabled: can, maxLines: 2, decoration: p4InputDecoration('描述')),
      const SizedBox(height: 6),
      Row(children: [
        OutlinedButton.icon(
          onPressed: can && !_polishing ? _polish : null,
          icon: _polishing ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_fix_high_rounded, size: 16),
          label: const Text('AI 润色描述'),
        ),
      ]),
      if (_polished != null)
        Container(
          margin: const EdgeInsets.only(top: 8),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.accent.withValues(alpha: 0.4))),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('AI 润色结果（确认后才会写入，不自动覆盖）', style: const TextStyle(fontSize: 11.5, color: AppColors.accent)),
            const SizedBox(height: 4),
            SelectableText(_polished!, style: const TextStyle(fontSize: 12.5, height: 1.5)),
            const SizedBox(height: 6),
            Row(mainAxisAlignment: MainAxisAlignment.end, children: [
              TextButton(onPressed: () => setState(() => _polished = null), child: const Text('放弃')),
              FilledButton(
                onPressed: () {
                  _descr.text = _polished!;
                  setState(() => _polished = null);
                  p4Toast(context, '已采用到描述输入框，记得点保存');
                },
                child: const Text('采用'),
              ),
            ]),
          ]),
        ),
      const SizedBox(height: 10),
      Text('SKILL.md（原生 Markdown 代码编辑）', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
      const SizedBox(height: 4),
      ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 260),
        child: TextField(
          controller: _md,
          enabled: can,
          maxLines: null,
          minLines: 10,
          style: const TextStyle(fontSize: 11.5, height: 1.5, fontFamily: 'monospace'),
          decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
        ),
      ),
      if (_msg.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_msg, style: TextStyle(fontSize: 12.5, color: _msg.startsWith('已') ? AppColors.ok : AppColors.danger))),
      const SizedBox(height: 10),
      Wrap(spacing: 8, runSpacing: 6, alignment: WrapAlignment.end, children: [
        OutlinedButton.icon(onPressed: _saving ? null : _download, icon: const Icon(Icons.download_rounded, size: 16), label: const Text('下载 zip')),
        if (can)
          OutlinedButton(
            style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger),
            onPressed: _saving ? null : _delete,
            child: const Text('删除'),
          ),
        FilledButton(
          onPressed: can && !_saving ? _save : null,
          child: Text(_saving ? '处理中…' : '保存'),
        ),
      ]),
    ]);
  }
}
