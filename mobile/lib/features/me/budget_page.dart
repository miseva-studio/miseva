import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'p4_common.dart';

/// 预算与账本：总览 / 消费流水（本地分页）/ 预算上限设置 / 清空账本（仅机主 + 确认）。
class BudgetPage extends ConsumerStatefulWidget {
  const BudgetPage({super.key});

  @override
  ConsumerState<BudgetPage> createState() => _BudgetPageState();
}

class _BudgetPageState extends ConsumerState<BudgetPage> {
  Map<String, dynamic>? _summary;
  Map<String, dynamic>? _settings;
  List<Map<String, dynamic>> _ledger = [];
  bool _loading = true;
  bool _busy = false;
  String _err = '';
  int _page = 1;
  static const _pageSize = 30;
  final _limitCtrl = TextEditingController();
  bool _enabled = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _limitCtrl.dispose();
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
      final res = await Future.wait([api.budgetSummary(), api.budgetSettings(), api.p4BudgetLedger(limit: 300)]);
      if (!mounted) return;
      final s = asMap(res[1]);
      setState(() {
        _summary = asMap(res[0]);
        _settings = s;
        _ledger = asMapList(asMap(res[2])['items']);
        _enabled = asBool(s['enabled'] ?? s['on'], false);
        _limitCtrl.text = '${s['daily_limit'] ?? s['dailyLimit'] ?? s['limit'] ?? ''}';
        _loading = false;
        _page = 1;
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

  Future<void> _saveSettings() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可修改预算上限');
      return;
    }
    final lim = double.tryParse(_limitCtrl.text.trim());
    if (lim == null || lim < 0) {
      p4Toast(context, '请输入合法的预算额度');
      return;
    }
    setState(() => _busy = true);
    try {
      final cur = Map<String, dynamic>.from(_settings ?? const {});
      final body = <String, dynamic>{...cur, 'enabled': _enabled, 'daily_limit': lim};
      final r = await api.p4BudgetSaveSettings(body);
      if (mounted) setState(() => _settings = r);
      p4Toast(context, '预算设置已保存（云端 API 超额将被后端 402 拦截）');
    } catch (e) {
      p4Toast(context, '保存失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _clear() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可清空账本');
      return;
    }
    final ok = await p4Confirm(context, title: '清空账本', message: '仅清空费用记录，不会删除任何生成图片 / 视频 / 项目数据。确定清空？', confirmText: '清空账本', danger: true);
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await api.p4BudgetClear();
      p4Toast(context, '账本已清空');
      await _load();
    } catch (e) {
      p4Toast(context, '清空失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final sum = _summary ?? const <String, dynamic>{};
    final visible = _ledger.take(_page * _pageSize).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('预算与账本'), actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))]),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：修改上限 / 清空账本仅机主可操作')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else ...[
              P4SectionTitle('预算总览'),
              Row(children: [
                Expanded(child: _stat('今日已用', '¥${asDouble(sum['today_spent'] ?? sum['today'] ?? 0).toStringAsFixed(2)}', AppColors.accent)),
                const SizedBox(width: 8),
                Expanded(child: _stat('本月已用', '¥${asDouble(sum['month_spent'] ?? sum['month'] ?? 0).toStringAsFixed(2)}', AppColors.ok)),
                const SizedBox(width: 8),
                Expanded(child: _stat('总消耗', '¥${asDouble(sum['total_spent'] ?? sum['total'] ?? 0).toStringAsFixed(2)}', AppColors.warn)),
              ]),
              const SizedBox(height: 8),
              P4Card(title: '预算上限设置', children: [
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _enabled,
                  onChanged: (perms.isOwner && !_busy) ? (v) => setState(() => _enabled = v) : null,
                  title: const Text('启用预算拦截', style: TextStyle(fontSize: 13.5)),
                  subtitle: const Text('云端 API 超额将被后端 402 拦截', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
                ),
                TextField(
                  controller: _limitCtrl,
                  enabled: perms.isOwner && !_busy,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: p4InputDecoration('预算额度（元 / 日）', hint: '例如 50'),
                ),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton(
                    onPressed: perms.isOwner && !_busy ? _saveSettings : null,
                    child: Text(perms.isOwner ? '保存设置' : '仅机主可保存'),
                  ),
                ),
                const SizedBox(height: 6),
                P4JsonView(_settings ?? const {}, maxHeight: 130),
              ]),
              const SizedBox(height: 10),
              P4SectionTitle('消费流水（${_ledger.length}）', trailing: perms.isOwner
                  ? TextButton(onPressed: _busy ? null : _clear, style: TextButton.styleFrom(foregroundColor: AppColors.danger), child: const Text('清空账本'))
                  : null),
              if (_ledger.isEmpty)
                P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('暂无消费记录', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
              else ...[
                ...visible.map((it) {
                  final ts = asInt(it['ts'] ?? it['at'] ?? it['created_at']);
                  final cost = asDouble(it['cost'] ?? it['amount'] ?? it['fee'] ?? 0);
                  final title = asStr(it['model'], asStr(it['provider'], asStr(it['type'], 'API 调用')));
                  final note = asStr(it['note'], asStr(it['purpose'], asStr(it['project_name'], '')));
                  return Container(
                    margin: const EdgeInsets.only(bottom: 6),
                    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
                    decoration: cardDecoration(),
                    child: Row(children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                          const SizedBox(height: 2),
                          Text('${formatTs(ts)}${note.isNotEmpty ? ' · $note' : ''}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                        ]),
                      ),
                      Text('¥${cost.toStringAsFixed(4)}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.accent)),
                    ]),
                  );
                }),
                if (visible.length < _ledger.length)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: OutlinedButton(onPressed: () => setState(() => _page++), child: Text('加载更多（已显示 ${visible.length}/${_ledger.length}）')),
                  ),
              ],
            ],
          ],
        ),
      ),
    );
  }

  Widget _stat(String label, String value, Color color) => Container(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
        decoration: cardDecoration(),
        child: Column(children: [
          FittedBox(child: Text(value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: color))),
          const SizedBox(height: 2),
          Text(label, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        ]),
      );
}

/// 联网搜索与网络设置：搜索接口设置 / 连通性测试 / 学术网络开关。
class WebSearchSettingsPage extends ConsumerStatefulWidget {
  const WebSearchSettingsPage({super.key});

  @override
  ConsumerState<WebSearchSettingsPage> createState() => _WebSearchSettingsPageState();
}

class _WebSearchSettingsPageState extends ConsumerState<WebSearchSettingsPage> {
  Map<String, dynamic>? _ws;
  Map<String, dynamic>? _ac;
  bool _loading = true;
  bool _busy = false;
  String _err = '';
  final _baseUrl = TextEditingController();
  final _apiKey = TextEditingController();
  final _jsonCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _baseUrl.dispose();
    _apiKey.dispose();
    _jsonCtrl.dispose();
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
      final res = await Future.wait([api.p4WebSearchSettings(), api.p4AcademicNetwork()]);
      if (!mounted) return;
      final ws = asMap(res[0]);
      setState(() {
        _ws = ws;
        _ac = asMap(res[1]);
        _baseUrl.text = asStr(ws['base_url'] ?? ws['baseUrl']);
        _apiKey.text = '';
        _jsonCtrl.text = JsonEncoder.withIndent('  ').convert(ws);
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

  Future<void> _save() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可修改联网搜索设置');
      return;
    }
    dynamic parsed;
    try {
      parsed = jsonDecode(_jsonCtrl.text);
      if (parsed is! Map) throw const FormatException('必须是 JSON 对象');
    } catch (e) {
      p4Toast(context, 'JSON 格式错误：$e');
      return;
    }
    final body = Map<String, dynamic>.from(parsed);
    if (_baseUrl.text.trim().isNotEmpty) body['base_url'] = _baseUrl.text.trim();
    if (_apiKey.text.trim().isNotEmpty && !_apiKey.text.contains('***')) body['api_key'] = _apiKey.text.trim();
    setState(() => _busy = true);
    try {
      final r = await api.p4WebSearchSettingsSave(body);
      if (mounted) {
        setState(() {
          _ws = r;
          _apiKey.text = '';
          _jsonCtrl.text = JsonEncoder.withIndent('  ').convert(r);
        });
      }
      p4Toast(context, '联网搜索设置已保存');
    } catch (e) {
      p4Toast(context, '保存失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _test() async {
    final api = ref.read(apiProvider);
    if (api == null || _busy) return;
    setState(() => _busy = true);
    try {
      final r = await api.p4WebSearchTest();
      p4Toast(context, '测试成功：返回 ${asInt(r['count'])} 条结果');
    } catch (e) {
      p4Toast(context, '测试失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleAcademic(bool on) async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可切换学术网络');
      return;
    }
    setState(() => _busy = true);
    try {
      await api.p4SetAcademicNetwork(on);
      final r = await api.p4AcademicNetwork();
      if (mounted) setState(() => _ac = r);
      p4Toast(context, on ? '学术网络加速已开启' : '学术网络加速已关闭');
    } catch (e) {
      p4Toast(context, '切换失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final acOn = asBool(_ac?['enabled'] ?? _ac?['active'], false);
    return Scaffold(
      appBar: AppBar(title: const Text('联网搜索与网络'), actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))]),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
        children: [
          if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：修改设置仅机主可操作')),
          if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
          if (_loading)
            const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
          else ...[
            P4SectionTitle('联网搜索设置'),
            P4Card(children: [
              P4Kv('当前 provider', asStr(_ws?['provider'], '-')),
              const SizedBox(height: 6),
              TextField(controller: _baseUrl, enabled: perms.isOwner && !_busy, decoration: p4InputDecoration('搜索接口地址（含 {query}）', hint: 'https://...search?q={query}')),
              const SizedBox(height: 8),
              TextField(controller: _apiKey, enabled: perms.isOwner && !_busy, obscureText: true, decoration: p4InputDecoration('API Key', hint: '留空则保持原密钥不变')),
              const SizedBox(height: 8),
              const Text('完整设置 JSON（可直接编辑，保存前校验合法性）', style: TextStyle(fontSize: 12, color: AppColors.muted)),
              const SizedBox(height: 4),
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 180),
                child: TextField(
                  controller: _jsonCtrl,
                  enabled: perms.isOwner && !_busy,
                  maxLines: null,
                  minLines: 6,
                  style: const TextStyle(fontSize: 11.5, fontFamily: 'monospace'),
                  decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
                ),
              ),
              const SizedBox(height: 8),
              Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                OutlinedButton.icon(
                  onPressed: !_busy ? _test : null,
                  icon: const Icon(Icons.wifi_tethering_rounded, size: 16),
                  label: const Text('连通性测试'),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: perms.isOwner && !_busy ? _save : null,
                  child: const Text('保存设置'),
                ),
              ]),
            ]),
            const SizedBox(height: 10),
            P4SectionTitle('学术网络加速'),
            P4Card(children: [
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: acOn,
                onChanged: (perms.isOwner && !_busy) ? _toggleAcademic : null,
                title: const Text('开启学术加速', style: TextStyle(fontSize: 13.5)),
                subtitle: Text('仅加速 GitHub / HuggingFace；国内源（pip / npm 镜像）请先关闭代理', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
              ),
              P4JsonView(_ac ?? const {}, maxHeight: 140),
            ]),
          ],
        ],
      ),
    );
  }
}
