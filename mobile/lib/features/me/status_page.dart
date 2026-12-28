import 'dart:async';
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
import 'p4_common.dart';

/// 运行状态（所有角色可看；只在本页打开/下拉刷新时请求，不做高频全局轮询）+ ComfyUI 环境维护（仅机主）。
class StatusPage extends ConsumerStatefulWidget {
  const StatusPage({super.key});

  @override
  ConsumerState<StatusPage> createState() => _StatusPageState();
}

class _StatusPageState extends ConsumerState<StatusPage> {
  Map<String, dynamic>? _sys;
  Map<String, dynamic>? _localAi;
  Map<String, dynamic>? _comfyLive;
  Map<String, dynamic>? _core;
  Map<String, dynamic>? _services;
  Map<String, dynamic>? _comfyVersions;
  Map<String, dynamic>? _comfyOfficial;
  bool _loading = true;
  bool _showAdvanced = false;
  String _err = '';
  String _busy = '';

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
      final res = await Future.wait([
        api.p4SystemStatus(),
        api.p4LocalAiStatus().catchError((_) => <String, dynamic>{}),
        api.p4ComfyLive().catchError((_) => <String, dynamic>{}),
        api.p4CoreStatus().catchError((_) => <String, dynamic>{}),
        api.p4Services().catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;
      setState(() {
        _sys = asMap(res[0]);
        _localAi = asMap(res[1]);
        _comfyLive = asMap(res[2]);
        _core = asMap(res[3]);
        _services = asMap(res[4]);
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

  Future<void> _unloadLocal() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final ok = await p4Confirm(
      context,
      title: '释放本地模型显存',
      message: '释放后下次对话需重新加载模型，需等待数十秒。确定释放？',
      confirmText: '确认释放',
      danger: true,
    );
    if (ok != true) return;
    setState(() => _busy = 'unload');
    try {
      await api.p4LocalAiUnload();
      p4Toast(context, '已释放本地模型显存');
      await _load();
    } catch (e) {
      p4Toast(context, '释放失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _exportServices() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() => _busy = 'export');
    try {
      final r = await api.p4ServicesExportBytes();
      final bytes = r['bytes'] is List<int> ? Uint8List.fromList(r['bytes'] as List<int>) : Uint8List(0);
      final dir = await getTemporaryDirectory();
      final f = File('${dir.path}/miseva-services-${DateTime.now().millisecondsSinceEpoch}.json');
      await f.writeAsBytes(bytes);
      await SharePlus.instance.share(ShareParams(files: [XFile(f.path)], text: '觅映服务注册表（密钥已脱敏）'));
    } catch (e) {
      p4Toast(context, '导出失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _loadComfyEnv() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() => _busy = 'comfyver');
    try {
      final res = await Future.wait([
        api.p4ComfyVersions(),
        api.p4ComfyOfficial().catchError((_) => <String, dynamic>{}),
      ]);
      if (mounted) {
        setState(() {
          _comfyVersions = asMap(res[0]);
          _comfyOfficial = asMap(res[1]);
        });
      }
    } catch (e) {
      p4Toast(context, '读取 ComfyUI 版本失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _switchComfy(String ver) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可切换 ComfyUI 版本');
      return;
    }
    String extra = '';
    try {
      final live = await api.p4ComfyLive();
      final busy = asInt(live['running'], asInt(live['queue_running'], 0)) > 0 || asInt(live['pending'], 0) > 0;
      if (busy) extra = '\n\n⚠️ 当前有正在生成的任务，切换将中断任务！';
    } catch (_) {}
    final ok = await p4Confirm(
      context,
      title: '切换 ComfyUI 版本',
      message: '切换到 v$ver？将重启 ComfyUI 服务并重新加载模型。$extra',
      confirmText: '确认切换',
      danger: true,
    );
    if (ok != true) return;
    setState(() => _busy = 'switch');
    try {
      final r = await api.p4ComfySwitch(ver);
      p4Toast(context, '已开始切换到 v$ver，请稍候');
      if (asBool(r['restarting'], true)) {
        await p4WaitForHealth(ref, context, title: '正在重启 ComfyUI 并等待服务恢复…');
      }
      await _loadComfyEnv();
      await _load();
    } catch (e) {
      p4Toast(context, '切换失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _installComfy() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可安装 ComfyUI 环境');
      return;
    }
    final official = asMapList(_comfyOfficial?['versions'] ?? _comfyOfficial?['items']);
    final suggestions = official.map((e) => asStr(e['version'], asStr(e['tag']))).where((e) => e.isNotEmpty).toList();
    final ver = await p4PromptText(
      context,
      title: '安装 ComfyUI 版本',
      hint: suggestions.isEmpty ? '例如 0.50.0' : '例如 ${suggestions.take(3).join(' / ')}',
      confirmText: '开始安装',
    );
    final v = (ver ?? '').trim().replaceFirst(RegExp(r'^v'), '');
    if (v.isEmpty) return;
    if (!RegExp(r'^\d+\.\d+\.\d+$').hasMatch(v)) {
      p4Toast(context, '版本号格式应为 X.Y.Z，如 0.50.0');
      return;
    }
    final ok = await p4Confirm(
      context,
      title: '确认安装 ComfyUI v$v',
      message: '将从官方 GitHub 下载并安装 v$v 到镜像内（耗时较长，期间请勿关闭页面）。',
      confirmText: '确认安装',
    );
    if (ok != true) return;
    setState(() => _busy = 'install');
    try {
      final r = await api.p4ComfyInstall(v);
      if (asBool(r['installed'])) {
        p4Toast(context, '该版本已安装');
        await _loadComfyEnv();
        return;
      }
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '正在安装 ComfyUI v$v',
        child: _ComfyInstallLog(api: api),
      );
      await _loadComfyEnv();
    } catch (e) {
      p4Toast(context, '安装失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final sys = _sys ?? const <String, dynamic>{};
    final gpu = asMap(sys['gpu']);
    final mem = asMap(sys['mem']);
    final disk = asMap(sys['disk']);
    final comfy = asMap(sys['comfy']);
    final cpu = asMap(sys['cpu']);
    final tasks = asMap(sys['tasks']);
    return Scaffold(
      appBar: AppBar(
        title: const Text('运行状态'),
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
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else ...[
              P4SectionTitle('本机硬件'),
              P4Card(children: [
                P4Kv('GPU', asBool(sys['no_gpu']) ? '无卡模式（未挂载 GPU）' : asStr(gpu['name'], '-'), color: asBool(sys['no_gpu']) ? AppColors.warn : null),
                P4Kv('显存', '${asInt(gpu['mem_used_mb'] ?? gpu['used_mb'])} MB / ${asInt(gpu['mem_total_mb'] ?? gpu['total_mb'])} MB'),
                P4Kv('CPU', '${asDouble(cpu['percent']).toStringAsFixed(1)}% · ${asInt(cpu['cores'])} 核'),
                P4Kv('内存', '${asDouble(mem['percent']).toStringAsFixed(1)}%'),
                P4Kv('磁盘', '可用 ${formatBytes(asDouble(disk['free_gb']) * 1024 * 1024 * 1024)} / 共 ${formatBytes(asDouble(disk['total_gb']) * 1024 * 1024 * 1024)}'),
              ]),
              const SizedBox(height: 8),
              P4SectionTitle('ComfyUI 与任务'),
              P4Card(children: [
                P4Kv('ComfyUI', asBool(comfy['online']) ? '在线' : '离线', color: asBool(comfy['online']) ? AppColors.ok : AppColors.danger),
                P4Kv('版本', asStr(comfy['version'], '-')),
                P4Kv('任务', '运行 ${asInt(tasks['running'])} · 排队 ${asInt(tasks['pending'])} · 完成 ${asInt(tasks['done'])} · 失败 ${asInt(tasks['failed'])}'),
                P4Kv('镜像版本', asStr(sys['version'], '-')),
                P4Kv('学术加速', asBool(sys['academic']) ? '已开启' : '未开启', color: asBool(sys['academic']) ? AppColors.ok : AppColors.muted),
              ]),
              const SizedBox(height: 8),
              P4SectionTitle('本地模型'),
              P4Card(children: [
                P4JsonView(_localAi ?? const {}, maxHeight: 150),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: OutlinedButton.icon(
                    onPressed: perms.canCancelTasks && _busy.isEmpty ? _unloadLocal : null,
                    icon: const Icon(Icons.memory_rounded, size: 18),
                    label: const Text('释放本地模型显存'),
                  ),
                ),
              ]),
              const SizedBox(height: 8),
              P4SectionTitle('核心内核 / ComfyUI 实时信息', trailing: TextButton(onPressed: () => setState(() => _showAdvanced = !_showAdvanced), child: Text(_showAdvanced ? '收起' : '展开'))),
              if (_showAdvanced) ...[
                P4Card(title: 'Core 状态', children: [P4JsonView(_core ?? const {}, maxHeight: 180)]),
                const SizedBox(height: 8),
                P4Card(title: 'ComfyUI Live', children: [P4JsonView(_comfyLive ?? const {}, maxHeight: 180)]),
              ],
              const SizedBox(height: 8),
              P4SectionTitle('服务目录', trailing: TextButton(onPressed: _busy == 'export' ? null : _exportServices, child: const Text('导出 JSON'))),
              P4Card(children: [P4JsonView(_services ?? const {}, maxHeight: 200)]),
              const SizedBox(height: 12),
              P4SectionTitle('ComfyUI 环境维护（仅机主）'),
              P4Card(children: [
                if (!perms.isOwner) P4Banner('当前角色（${perms.label}）只读，切换版本 / 安装环境需机主'),
                const SizedBox(height: 6),
                Row(children: [
                  Expanded(child: Text('当前版本：${asStr(comfy['version'], '-')}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
                  OutlinedButton(onPressed: _busy == 'comfyver' ? null : _loadComfyEnv, child: Text(_comfyVersions == null ? '读取版本列表' : '刷新')),
                ]),
                if (_comfyVersions != null) ...[
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (final v in asMapList(_comfyVersions?['versions']).map((e) => '$e'))
                      ActionChip(
                        label: Text('v$v${v == asStr(_comfyVersions?['current']) ? ' · 当前' : ''}', style: const TextStyle(fontSize: 12)),
                        onPressed: (perms.isOwner && _busy.isEmpty && v != asStr(_comfyVersions?['current'])) ? () => _switchComfy(v) : null,
                      ),
                  ]),
                ],
                const SizedBox(height: 8),
                if (asMapList(_comfyOfficial).isNotEmpty || asMap(_comfyOfficial).isNotEmpty)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Text(
                      '官方版本：${(asMapList(_comfyOfficial?['versions'] ?? _comfyOfficial?['items']).map((e) => asStr(e['version'], asStr(e['tag']))).where((e) => e.isNotEmpty).take(6)).join('、')}',
                      style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.5),
                    ),
                  ),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: perms.isOwner && _busy.isEmpty ? _installComfy : null,
                    icon: _busy == 'install' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.download_rounded, size: 18),
                    label: Text(perms.isOwner ? '安装 / 切换版本' : '仅机主可安装'),
                  ),
                ),
              ]),
            ],
          ],
        ),
      ),
    );
  }
}

class _ComfyInstallLog extends StatefulWidget {
  final dynamic api;
  const _ComfyInstallLog({required this.api});

  @override
  State<_ComfyInstallLog> createState() => _ComfyInstallLogState();
}

class _ComfyInstallLogState extends State<_ComfyInstallLog> {
  Map<String, dynamic>? _st;
  Timer? _timer;
  String _log = '';

  @override
  void initState() {
    super.initState();
    _poll();
    _timer = Timer.periodic(const Duration(milliseconds: 1500), (_) => _poll());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _poll() async {
    try {
      final r = asMap(await widget.api.p4ComfyInstallStatus());
      if (!mounted) return;
      final state = asStr(r['state'], 'idle');
      final line = '[${DateTime.now().toIso8601String().substring(11, 19)}] $state ${asStr(r['step'])} ${asStr(r['message'])} ${asStr(r['error'])} (${asInt(r['pct'])}%)';
      setState(() {
        _st = r;
        _log = (_log.isEmpty ? '' : '$_log\n') + line;
        if (_log.length > 8000) _log = _log.substring(_log.length - 8000);
      });
      if (state == 'done' || state == 'failed' || state == 'idle') {
        _timer?.cancel();
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final state = asStr(_st?['state'], 'running');
    final pct = asInt(_st?['pct']);
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(child: Text('状态：$state', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
        Text('$pct%', style: const TextStyle(fontSize: 13, color: AppColors.accent, fontWeight: FontWeight.w700)),
      ]),
      const SizedBox(height: 6),
      LinearProgressIndicator(value: pct > 0 ? pct / 100 : null),
      const SizedBox(height: 10),
      Container(
        height: 200,
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: const Color(0xFF070B12), borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
        child: SingleChildScrollView(
          child: SelectableText(_log.isEmpty ? '等待日志…' : _log, style: const TextStyle(fontSize: 10.5, height: 1.45, fontFamily: 'monospace', color: Color(0xFF9FE8C4))),
        ),
      ),
      if (state == 'failed' && asStr(_st?['error']).isNotEmpty)
        Padding(padding: const EdgeInsets.only(top: 8), child: P4Banner(asStr(_st?['error']), color: AppColors.danger)),
      const SizedBox(height: 10),
      FilledButton(onPressed: () => Navigator.of(context).pop(), child: Text(state == 'running' ? '后台继续安装' : '关闭')),
    ]);
  }
}
