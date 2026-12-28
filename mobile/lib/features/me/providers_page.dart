import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'p4_common.dart';

/// 构造服务商保存请求体（纯函数，便于单测防掩码覆盖）：
/// - 编辑已有服务商时传原 `id`；
/// - `api_key` 输入为空或仍是掩码（含 `***`）时**不提交该字段**（后端保留旧密钥）。
Map<String, dynamic> buildProviderPayload({
  String? id,
  required String name,
  required String kind,
  required String baseUrl,
  required String apiKeyInput,
  required List<String> models,
  bool enabled = true,
  String thinking = '',
}) {
  final key = apiKeyInput.trim();
  final out = <String, dynamic>{
    'name': name.trim(),
    'kind': kind,
    'base_url': baseUrl.trim(),
    'models': models,
    'enabled': enabled ? 1 : 0,
    'thinking': thinking,
  };
  if (id != null && id.isNotEmpty) out['id'] = id;
  if (key.isNotEmpty && !key.contains('***')) out['api_key'] = key;
  return out;
}

String _hostOf(String url) {
  final u = Uri.tryParse(url);
  return u == null ? url : (u.host.isEmpty ? url : u.host);
}

const _kinds = ['llm', 'image', 'video', 'audio', 'embedding'];

String _kindLabel(String k) {
  switch (k) {
    case 'llm':
      return '文本 / 对话';
    case 'image':
      return '图片';
    case 'video':
      return '视频';
    case 'audio':
      return '音频';
    default:
      return k;
  }
}

Future<String?> p4Pick(BuildContext context, String title, List<(String, String)> options) {
  return showAppSheet<String>(
    context,
    title: title,
    child: Column(mainAxisSize: MainAxisSize.min, children: [
      if (options.isEmpty) const Padding(padding: EdgeInsets.all(16), child: Text('暂无可选项', style: TextStyle(color: AppColors.muted))),
      ...options.map((o) => ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(o.$2.isEmpty ? o.$1 : o.$2, style: const TextStyle(fontSize: 13.5)),
            subtitle: o.$2.isEmpty ? null : Text(o.$1, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
            onTap: () => Navigator.pop(context, o.$1),
          )),
    ]),
  );
}

/// 服务商编辑表单（输入框初始为空 —— 绝不把列表返回的 sk-*** 掩码填进输入框提交）。
class ProviderForm extends StatefulWidget {
  final Map<String, dynamic>? existing;
  final bool canEdit;
  final Future<void> Function(Map<String, dynamic> payload, {required String apiKeyInput}) onSubmit;
  const ProviderForm({super.key, this.existing, this.canEdit = true, required this.onSubmit});

  @override
  State<ProviderForm> createState() => _ProviderFormState();
}

class _ProviderFormState extends State<ProviderForm> {
  final _name = TextEditingController();
  final _base = TextEditingController();
  final _apiKey = TextEditingController();
  final _modelInput = TextEditingController();
  late String _kind;
  bool _enabled = true;
  bool _obscure = true;
  bool _saving = false;
  List<String> _models = [];
  String? _testMsg;
  bool _testing = false;

  @override
  void initState() {
    super.initState();
    final e = widget.existing ?? const <String, dynamic>{};
    _name.text = asStr(e['name']);
    _base.text = asStr(e['base_url']);
    _kind = asStr(e['kind'], 'llm');
    _enabled = asInt(e['enabled'], 1) != 0;
    _models = asMapList(e['models']).map((m) => '$m').toList();
    if (_models.isEmpty && e['models'] is List) _models = (e['models'] as List).map((m) => '$m').toList();
    // 关键：输入框初始永远为空，不填掩码
    _apiKey.text = '';
  }

  @override
  void dispose() {
    _name.dispose();
    _base.dispose();
    _apiKey.dispose();
    _modelInput.dispose();
    super.dispose();
  }

  void _addModels() {
    final parts = _modelInput.text.split(RegExp(r'[,\n，]')).map((s) => s.trim()).where((s) => s.isNotEmpty);
    setState(() {
      for (final p in parts) {
        if (!_models.contains(p)) _models.add(p);
      }
      _modelInput.clear();
    });
  }

  Future<void> _submit() async {
    if (!widget.canEdit || _saving) return;
    if (_name.text.trim().isEmpty || _base.text.trim().isEmpty) {
      p4Toast(context, '请填写名称和接口地址');
      return;
    }
    if (_modelInput.text.trim().isNotEmpty) _addModels();
    final payload = buildProviderPayload(
      id: asStr(widget.existing?['id']),
      name: _name.text,
      kind: _kind,
      baseUrl: _base.text,
      apiKeyInput: _apiKey.text,
      models: _models,
      enabled: _enabled,
      thinking: asStr(widget.existing?['thinking']),
    );
    setState(() => _saving = true);
    try {
      await widget.onSubmit(payload, apiKeyInput: _apiKey.text);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _test({required bool chat}) async {
    final api = ProviderScope.containerOf(context).read(apiProvider);
    final pid = asStr(widget.existing?['id']);
    if (api == null || pid.isEmpty) {
      p4Toast(context, '请先保存服务商，再测试连通性');
      return;
    }
    setState(() {
      _testing = true;
      _testMsg = null;
    });
    try {
      final r = chat ? await api.p4ChatTestProvider(pid) : await api.p4TestProvider(pid);
      final ok = asBool(r['ok']);
      final msg = ok
          ? '连通成功${r['latency_ms'] != null ? ' · ${asInt(r['latency_ms'])}ms' : ''}${asStr(r['detail']).isNotEmpty ? ' · ${asStr(r['detail'])}' : ''}${asStr(r['reply']).isNotEmpty ? ' · 回复：${asStr(r['reply'])}' : ''}'
          : '失败：${asStr(r['detail'], '未知错误')}';
      if (mounted) setState(() => _testMsg = msg);
    } catch (e) {
      if (mounted) setState(() => _testMsg = '失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  Future<void> _fetchModels() async {
    final api = ProviderScope.containerOf(context).read(apiProvider);
    final pid = asStr(widget.existing?['id']);
    if (api == null || pid.isEmpty) {
      p4Toast(context, '请先保存服务商，再从已保存的接口地址拉取模型');
      return;
    }
    setState(() {
      _testing = true;
      _testMsg = null;
    });
    try {
      final r = await api.p4FetchProviderModels(pid);
      if (asBool(r['ok'])) {
        final ids = asMapList(r['models']).map((m) => '$m').toList();
        if (mounted) {
          setState(() {
            for (final id in ids) {
              if (!_models.contains(id)) _models.add(id);
            }
            _testMsg = '已拉取 ${ids.length} 个模型，勾选后保存';
          });
        }
      } else {
        if (mounted) setState(() => _testMsg = '拉取失败：${asStr(r['detail'], '未知错误')}');
      }
    } catch (e) {
      if (mounted) setState(() => _testMsg = '拉取失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final can = widget.canEdit;
    final isEdit = asStr(widget.existing?['id']).isNotEmpty;
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (!can) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色只读：仅机主可编辑服务商与密钥')),
      TextField(controller: _name, enabled: can, decoration: p4InputDecoration('名称', hint: '如 DeepSeek / 硅基流动')),
      const SizedBox(height: 10),
      Text('类型', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
      const SizedBox(height: 4),
      Wrap(spacing: 6, runSpacing: 6, children: [
        for (final k in _kinds)
          ChoiceChip(
            label: Text(_kindLabel(k), style: const TextStyle(fontSize: 12)),
            selected: _kind == k,
            onSelected: can ? (_) => setState(() => _kind = k) : null,
          ),
      ]),
      const SizedBox(height: 10),
      TextField(controller: _base, enabled: can, keyboardType: TextInputType.url, decoration: p4InputDecoration('接口地址 base_url', hint: 'https://api.example.com/v1')),
      const SizedBox(height: 10),
      TextField(
        controller: _apiKey,
        enabled: can,
        obscureText: _obscure,
        decoration: p4InputDecoration(
          'API Key',
          hint: isEdit ? '留空则保持原密钥不变' : 'sk-...',
          suffix: IconButton(
            icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined, size: 18),
            onPressed: () => setState(() => _obscure = !_obscure),
          ),
        ),
      ),
      if (isEdit) Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Text('已保存密钥：${asStr(widget.existing?['api_key'], '（未设置）')}（脱敏显示，不会回填输入框）', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
      ),
      const SizedBox(height: 10),
      Text('模型列表（${_models.length}）', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
      const SizedBox(height: 4),
      Wrap(spacing: 6, runSpacing: 6, children: [
        ..._models.map((m) => InputChip(label: Text(m, style: const TextStyle(fontSize: 12)), onDeleted: can ? () => setState(() => _models.remove(m)) : null)),
      ]),
      const SizedBox(height: 6),
      Row(children: [
        Expanded(child: TextField(controller: _modelInput, enabled: can, decoration: p4InputDecoration('添加模型', hint: '可逗号分隔多个'))),
        IconButton(onPressed: can ? _addModels : null, icon: const Icon(Icons.add_circle_outline_rounded)),
      ]),
      const SizedBox(height: 4),
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        value: _enabled,
        onChanged: can ? (v) => setState(() => _enabled = v) : null,
        title: const Text('启用该服务商', style: TextStyle(fontSize: 13.5)),
      ),
      if (isEdit) Wrap(spacing: 8, runSpacing: 6, children: [
        OutlinedButton.icon(onPressed: can && !_testing ? _fetchModels : null, icon: const Icon(Icons.cloud_download_outlined, size: 16), label: const Text('拉取模型')),
        OutlinedButton.icon(onPressed: can && !_testing ? () => _test(chat: false) : null, icon: const Icon(Icons.wifi_tethering_rounded, size: 16), label: const Text('检测连通')),
        OutlinedButton.icon(onPressed: can && !_testing ? () => _test(chat: true) : null, icon: const Icon(Icons.chat_bubble_outline_rounded, size: 16), label: const Text('对话测试')),
      ]),
      if (_testing) const Padding(padding: EdgeInsets.only(top: 8), child: LinearProgressIndicator()),
      if (_testMsg != null) Padding(padding: const EdgeInsets.only(top: 8), child: P4Banner(_testMsg!, color: _testMsg!.startsWith('失败') ? AppColors.danger : AppColors.ok, icon: _testMsg!.startsWith('失败') ? Icons.error_outline_rounded : Icons.check_circle_outline_rounded)),
      const SizedBox(height: 12),
      FilledButton.icon(
        onPressed: can && !_saving ? _submit : null,
        icon: _saving ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.save_outlined, size: 18),
        label: Text(can ? (isEdit ? '保存修改' : '添加服务商') : '仅机主可保存'),
      ),
    ]);
  }
}

/// 模型服务商列表 + 测试 + 删除。
class ProvidersPage extends ConsumerStatefulWidget {
  const ProvidersPage({super.key});

  @override
  ConsumerState<ProvidersPage> createState() => _ProvidersPageState();
}

class _ProvidersPageState extends ConsumerState<ProvidersPage> {
  List<Map<String, dynamic>> _list = [];
  bool _loading = true;
  String _err = '';
  bool _busy = false;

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
      final l = await api.p4Providers();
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
    if (!perms.canManageProviders) {
      p4Toast(context, '当前角色（${perms.label}）无权修改服务商');
      return;
    }
    await showAppSheet<void>(
      context,
      title: existing == null ? '添加服务商' : '编辑服务商',
      child: ProviderForm(
        existing: existing,
        canEdit: perms.canManageProviders,
        onSubmit: (payload, {required String apiKeyInput}) async {
          final r = await api.p4SaveProvider(payload);
          if (mounted) Navigator.of(context).pop();
          p4Toast(context, '已保存${r['id'] != null ? '（${r['id']}）' : ''}');
          await _load();
        },
      ),
    );
  }

  Future<void> _delete(Map<String, dynamic> p) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final ok = await p4Confirm(
      context,
      title: '删除服务商',
      message: '删除「${asStr(p['name'])}」？\n若默认模型/AGENT 分配仍在引用它，请先到「默认接口设置」切换后再删除。',
      confirmText: '删除',
      danger: true,
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await api.p4DeleteProvider(asStr(p['id']));
      p4Toast(context, '已删除');
      await _load();
    } catch (e) {
      p4Toast(context, '删除失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _test(Map<String, dynamic> p) async {
    final api = ref.read(apiProvider);
    if (api == null || _busy) return;
    setState(() => _busy = true);
    try {
      final r = await api.p4TestProvider(asStr(p['id']));
      p4Toast(context, asBool(r['ok']) ? '连通成功（HTTP ${r['status'] ?? '-'}）' : '测试失败：${asStr(r['detail'], '未知错误')}');
      await _load();
    } catch (e) {
      p4Toast(context, '测试失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final grouped = <String, List<Map<String, dynamic>>>{};
    for (final p in _list) {
      grouped.putIfAbsent(asStr(p['kind'], 'llm'), () => []).add(p);
    }
    return Scaffold(
      appBar: AppBar(
        title: const Text('模型服务商'),
        actions: [
          IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded)),
          IconButton(onPressed: perms.canManageProviders ? () => _edit() : null, icon: const Icon(Icons.add_rounded), tooltip: '添加服务商'),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：服务商与密钥仅机主可编辑')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else if (_list.isEmpty)
              P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('还没有服务商，点右上角 + 添加', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
            else
              for (final k in grouped.keys) ...[
                P4SectionTitle('${_kindLabel(k)}（${grouped[k]!.length}）'),
                ...grouped[k]!.map((p) {
                  final enabled = asInt(p['enabled'], 1) != 0;
                  final okState = asStr(p['test_ok']);
                  final models = asMapList(p['models']);
                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(11),
                    decoration: cardDecoration(),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Container(width: 8, height: 8, decoration: BoxDecoration(color: enabled ? AppColors.ok : AppColors.muted, shape: BoxShape.circle)),
                        const SizedBox(width: 7),
                        Expanded(child: Text(asStr(p['name'], '未命名'), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700))),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                          decoration: BoxDecoration(color: AppColors.accent.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(6)),
                          child: Text(_kindLabel(asStr(p['kind'], 'llm')), style: const TextStyle(fontSize: 10.5, color: AppColors.accent)),
                        ),
                      ]),
                      const SizedBox(height: 4),
                      Text('${_hostOf(asStr(p['base_url']))} · 模型 ${models.length} 个 · 密钥 ${asStr(p['api_key'], '未设置')}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted), maxLines: 2, overflow: TextOverflow.ellipsis),
                      if (okState.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 3),
                          child: Text('最近测试：${okState == 'ok' ? '成功' : '失败'} · ${formatTs(asInt(p['test_at']))}', style: TextStyle(fontSize: 11, color: okState == 'ok' ? AppColors.ok : AppColors.danger)),
                        ),
                      const SizedBox(height: 6),
                      Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                        TextButton(onPressed: _busy ? null : () => _test(p), child: const Text('测试')),
                        if (perms.canManageProviders) ...[
                          TextButton(onPressed: _busy ? null : () => _edit(existing: p), child: const Text('编辑')),
                          TextButton(onPressed: _busy ? null : () => _delete(p), style: TextButton.styleFrom(foregroundColor: AppColors.danger), child: const Text('删除')),
                        ],
                      ]),
                    ]),
                  );
                }),
              ],
            const SizedBox(height: 10),
            P4Card(children: [
              P4Tile(icon: Icons.tune_rounded, title: '全局默认模型 / 接口分配', subtitle: '对话 / 图片 / 视频 / 嵌入 / 写作用途用哪个服务商与模型', onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const DefaultModelsPage()))),
              P4Tile(icon: Icons.checklist_rounded, title: '规则模型与提示词预览', subtitle: '查看各规则使用的模型档案与将注入的规则文本', onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const RulesPreviewPage()))),
            ]),
          ],
        ),
      ),
    );
  }
}

/// 全局默认模型分配：只修改目标分类键并 POST /api/settings/{key}（绝不构造空对象覆盖整份设置）。
class DefaultModelsPage extends ConsumerStatefulWidget {
  const DefaultModelsPage({super.key});

  @override
  ConsumerState<DefaultModelsPage> createState() => _DefaultModelsPageState();
}

class _DefaultModelsPageState extends ConsumerState<DefaultModelsPage> {
  Map<String, dynamic>? _settings;
  List<Map<String, dynamic>> _providers = [];
  bool _loading = true;
  bool _saving = false;
  String _err = '';

  static const _keys = [
    ('active_llm', '对话 / 写作默认模型'),
    ('active_image', '图片默认模型'),
    ('active_video', '视频默认模型'),
    ('active_asr', '语音转写'),
    ('backup_llm', '备用对话接口'),
  ];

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
      final settings = await api.p4Settings();
      final provs = await api.p4Providers();
      if (!mounted) return;
      setState(() {
        _settings = settings;
        _providers = provs;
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

  Future<void> _pickFor(String key, {String? kind}) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final candidates = _providers.where((p) => kind == null || asStr(p['kind'], 'llm') == kind).toList();
    final pid = await p4Pick(
      context,
      '选择服务商',
      [('', '（清空）'), ...candidates.map((p) => (asStr(p['id']), '${asStr(p['name'])} · ${_kindLabel(asStr(p['kind'], 'llm'))}'))],
    );
    if (pid == null) return;
    if (pid.isEmpty) {
      await _save(key, {'provider_id': '', 'model': ''});
      return;
    }
    final p = candidates.firstWhere((e) => asStr(e['id']) == pid, orElse: () => const {});
    final models = asMapList(p['models']).map((m) => '$m').toList();
    final model = await p4Pick(context, '选择模型', models.map((m) => (m, m)).toList());
    if (model == null) return;
    await _save(key, {'provider_id': pid, 'model': model});
  }

  Future<void> _save(String key, Map<String, dynamic> patch) async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可修改默认模型设置');
      return;
    }
    setState(() => _saving = true);
    try {
      final r = await api.p4SaveSetting(key, patch);
      if (mounted) setState(() => _settings = {...?_settings, key: r});
      p4Toast(context, '已保存 $key');
    } catch (e) {
      p4Toast(context, '保存失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _quickLocal({required bool image}) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final target = _providers.where((p) {
      if (asStr(p['kind'], 'llm') != (image ? 'image' : 'llm')) return false;
      final ms = asMapList(p['models']).map((m) => '$m').toList();
      if (image) return ms.any((m) => m.toLowerCase().contains('qwen'));
      return ms.any((m) => m.contains('qwen4-local')) || ms.any((m) => m.startsWith('qwen'));
    }).toList();
    if (target.isEmpty) {
      p4Toast(context, '没有找到本机已注册的${image ? '生图' : '写作 / 视觉'}模型');
      return;
    }
    final p = target.first;
    final ms = asMapList(p['models']).map((m) => '$m').toList();
    final m = image ? (ms.firstWhere((x) => x.toLowerCase().contains('qwen'), orElse: () => ms.first)) : (ms.firstWhere((x) => x.contains('qwen4-local'), orElse: () => ms.first));
    await _save(image ? 'active_image' : 'active_llm', {'provider_id': asStr(p['id']), 'model': m});
  }

  Future<void> _editPurposes() async {
    final s = _settings ?? const <String, dynamic>{};
    final cur = s['purposes'] ?? const {};
    final txt = await p4PromptText(context, title: '编辑 purposes JSON', initial: JsonEncoder.withIndent('  ').convert(cur), maxLines: 16, confirmText: '校验并保存');
    if (txt == null) return;
    try {
      final parsed = jsonDecode(txt);
      if (parsed is! Map) throw const FormatException('必须是 JSON 对象');
      await _save('purposes', Map<String, dynamic>.from(parsed));
    } catch (e) {
      p4Toast(context, 'JSON 格式错误：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final s = _settings ?? const <String, dynamic>{};
    return Scaffold(
      appBar: AppBar(title: const Text('默认模型设置'), actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))]),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
        children: [
          if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：修改默认模型仅机主可操作')),
          if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
          if (_loading)
            const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
          else ...[
            P4SectionTitle('一键快捷设置'),
            P4Card(children: [
              Row(children: [
                Expanded(child: OutlinedButton(onPressed: perms.isOwner && !_saving ? () => _quickLocal(image: false) : null, child: const Text('本机写作模型'))),
                const SizedBox(width: 8),
                Expanded(child: OutlinedButton(onPressed: perms.isOwner && !_saving ? () => _quickLocal(image: true) : null, child: const Text('本机生图模型'))),
              ]),
            ]),
            P4SectionTitle('默认接口分配'),
            P4Card(children: [
              for (final it in _keys)
                Builder(builder: (ctx) {
                  final v = asMap(s[it.$1]);
                  final pid = asStr(v['provider_id']);
                  final provider = _providers.where((p) => asStr(p['id']) == pid).toList();
                  final pname = provider.isEmpty ? (pid.isEmpty ? '未设置' : pid) : asStr(provider.first['name']);
                  return InkWell(
                    onTap: perms.isOwner && !_saving ? () => _pickFor(it.$1, kind: it.$1 == 'active_image' ? null : (it.$1 == 'active_video' ? 'video' : null)) : null,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Row(children: [
                        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(it.$2, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                          const SizedBox(height: 2),
                          Text('${it.$1} · $pname / ${asStr(v['model'], '未选模型')}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                        ])),
                        Icon(perms.isOwner ? Icons.chevron_right_rounded : Icons.lock_outline_rounded, size: 18, color: AppColors.muted),
                      ]),
                    ),
                  );
                }),
            ]),
            const SizedBox(height: 10),
            P4SectionTitle('用途分配 purposes（高级 JSON）'),
            P4Card(children: [
              P4JsonView(s['purposes'] ?? const {}, maxHeight: 180),
              const SizedBox(height: 8),
              Align(
                alignment: Alignment.centerRight,
                child: OutlinedButton(
                  onPressed: perms.isOwner && !_saving ? _editPurposes : null,
                  child: const Text('编辑 JSON'),
                ),
              ),
            ]),
            const SizedBox(height: 8),
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 4),
              child: Text('保存采用 POST /api/settings/{key} 子键合并，不会覆盖其它分类设置。视频时长口径仍遵循 5～15S 要求。', style: TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.5)),
            ),
          ],
        ],
      ),
    );
  }
}

/// 规则模型与规则预览（只读）。
class RulesPreviewPage extends ConsumerStatefulWidget {
  const RulesPreviewPage({super.key});

  @override
  ConsumerState<RulesPreviewPage> createState() => _RulesPreviewPageState();
}

class _RulesPreviewPageState extends ConsumerState<RulesPreviewPage> {
  Map<String, dynamic>? _models;
  Map<String, dynamic>? _preview;
  String _task = 'prompt';
  bool _loading = true;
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
      final r = await api.p4RulesModels();
      if (mounted) {
        setState(() {
          _models = r;
          _loading = false;
        });
      }
      await _runPreview();
    } catch (e) {
      if (mounted) {
        setState(() {
          _err = p4Err(e);
          _loading = false;
        });
      }
    }
  }

  Future<void> _runPreview() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final r = await api.p4RulesPreview(task: _task);
      if (mounted) setState(() => _preview = r);
    } catch (e) {
      p4Toast(context, '预览失败：${p4Err(e)}');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('规则模型与预览'), actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))]),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
        children: [
          if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
          if (_loading)
            const Padding(padding: EdgeInsets.symmetric(vertical: 24), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
          else ...[
            P4SectionTitle('规则使用的模型档案'),
            P4Card(children: [P4JsonView(_models ?? const {}, maxHeight: 240)]),
            const SizedBox(height: 10),
            P4SectionTitle('规则提示词预览'),
            P4Card(children: [
              Wrap(spacing: 6, children: [
                for (final t in ['prompt', 'script', 'storyboard', 'image', 'video'])
                  ChoiceChip(
                    label: Text(t, style: const TextStyle(fontSize: 12)),
                    selected: _task == t,
                    onSelected: (_) {
                      setState(() => _task = t);
                      _runPreview();
                    },
                  ),
              ]),
              const SizedBox(height: 8),
              if (_preview == null)
                const Padding(padding: EdgeInsets.all(12), child: Text('加载预览…', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))
              else ...[
                P4Kv('active_presets', asMapList(_preview?['active_presets']).map((e) => asStr(e['name'], asStr(e['id']))).join('、')),
                const SizedBox(height: 6),
                Container(
                  constraints: const BoxConstraints(maxHeight: 300),
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
                  child: SingleChildScrollView(child: SelectableText(asStr(_preview?['text'], '（空）'), style: const TextStyle(fontSize: 12, height: 1.55))),
                ),
              ],
            ]),
          ],
        ],
      ),
    );
  }
}
