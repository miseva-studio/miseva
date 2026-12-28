import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'p4_common.dart';

/// 镜像版本更新 / 回滚 / 系统重启（owner + 确认头 + 重启等待轮询）。
class UpdatePage extends ConsumerStatefulWidget {
  const UpdatePage({super.key});

  @override
  ConsumerState<UpdatePage> createState() => _UpdatePageState();
}

class _UpdatePageState extends ConsumerState<UpdatePage> {
  Map<String, dynamic>? _check;
  List<Map<String, dynamic>> _backups = [];
  bool _checking = false;
  bool _busy = false;
  bool _loadedBackups = false;
  String _err = '';

  @override
  void initState() {
    super.initState();
    _loadBackups();
  }

  Future<void> _loadBackups() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final r = await api.p4UpdateBackups();
      if (mounted) {
        setState(() {
          _backups = asMapList(r['items']);
          _loadedBackups = true;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _loadedBackups = true);
    }
  }

  /// 检查更新：网络探测可能 4–20 秒，独立异步执行，不阻塞页面其它卡片。
  Future<void> _checkUpdate() async {
    final api = ref.read(apiProvider);
    if (api == null || _checking) return;
    setState(() {
      _checking = true;
      _err = '';
    });
    try {
      final r = await api.p4UpdateCheck(force: true);
      if (mounted) setState(() => _check = r);
    } catch (e) {
      if (mounted) setState(() => _err = p4Err(e));
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  Future<void> _applyUpdate() async {
    final api = ref.read(apiProvider);
    if (api == null || _busy) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可执行更新');
      return;
    }
    final c = _check ?? const <String, dynamic>{};
    final latest = asStr(c['latest']);
    final ok = await p4Confirm(
      context,
      title: '立即更新到 $latest',
      message: '更新会自动备份当前程序并在校验升级包后安装、重启服务，期间短暂断连属正常现象。',
      confirmText: '确认更新',
      danger: true,
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      final r = await api.p4UpdateApply(manifest: asStr(c['manifest']));
      if (asBool(r['changed'], true)) {
        if (!mounted) return;
        final healthy = await p4WaitForHealth(ref, context, title: '正在更新并重启…');
        if (healthy) p4Toast(context, '更新完成');
      } else {
        p4Toast(context, '已是最新版本 ${asStr(r['version'], latest)}');
      }
    } catch (e) {
      p4Toast(context, '更新失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _rollback(Map<String, dynamic> b) async {
    final api = ref.read(apiProvider);
    if (api == null || _busy) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可回滚');
      return;
    }
    final id = asStr(b['id'], asStr(b['name']));
    if (id.isEmpty) return;
    final ok = await p4Confirm(
      context,
      title: '回滚到该版本快照',
      message: '将把程序文件回滚到「${asStr(b['version'], id)}」（${formatTs(asInt(b['created_at']))}）并重启服务；数据库与素材不受影响。',
      confirmText: '确认回滚',
      danger: true,
      requireText: '回滚',
      hint: '请输入「回滚」以确认',
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await api.p4UpdateRollback(id);
      if (!mounted) return;
      final healthy = await p4WaitForHealth(ref, context, title: '正在回滚并重启…');
      if (healthy) p4Toast(context, '回滚完成');
      await _loadBackups();
    } catch (e) {
      p4Toast(context, '回滚失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _restart() async {
    final api = ref.read(apiProvider);
    if (api == null || _busy) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可重启服务');
      return;
    }
    final ok = await p4Confirm(
      context,
      title: '系统重启（高危）',
      message: '将重启 aistudio 与 comfyui 服务；正在执行的生成任务会被中断。重启期间短暂断连属正常现象。',
      confirmText: '确认重启',
      danger: true,
      requireText: '重启',
      hint: '请输入「重启」以确认',
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await api.p4SystemRestart();
      if (!mounted) return;
      final healthy = await p4WaitForHealth(ref, context, title: '正在重启并等待服务恢复…');
      if (healthy) p4Toast(context, '服务已恢复');
    } catch (e) {
      p4Toast(context, '重启失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final c = _check ?? const <String, dynamic>{};
    return Scaffold(
      appBar: AppBar(
        title: const Text('版本更新与回滚'),
        actions: [IconButton(onPressed: _busy ? null : _loadBackups, icon: const Icon(Icons.refresh_rounded))],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
        children: [
          if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：更新 / 回滚 / 重启仅机主可执行')),
          if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _checkUpdate),
          P4SectionTitle('镜像版本'),
          P4Card(children: [
            Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('检查更新', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  Text('检查可能需要 4–20 秒（网络探测更新源）', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                ]),
              ),
              FilledButton.icon(
                onPressed: _checking ? null : _checkUpdate,
                icon: _checking ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.system_update_alt_rounded, size: 18),
                label: Text(_checking ? '检查中…' : '检查更新'),
              ),
            ]),
            const Divider(height: 18),
            P4Kv('当前版本', asStr(c['current'], '-')),
            if (_check != null) ...[
              P4Kv('最新版本', asStr(c['latest'], '-')),
              P4Kv('有可用更新', asBool(c['has_update']) ? '有' : '无', color: asBool(c['has_update']) ? AppColors.warn : AppColors.ok),
              if (asStr(c['notes']).isNotEmpty) ...[
                const SizedBox(height: 4),
                const Text('更新日志', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: AppColors.muted)),
                const SizedBox(height: 4),
                SelectableText(asStr(c['notes']), style: const TextStyle(fontSize: 12.5, height: 1.55, color: AppColors.text)),
              ],
              if (asBool(c['has_update']))
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: FilledButton.icon(
                    onPressed: perms.isOwner && !_busy ? _applyUpdate : null,
                    icon: const Icon(Icons.download_rounded, size: 18),
                    label: Text(perms.isOwner ? '立即更新' : '仅机主可更新'),
                  ),
                ),
            ],
          ]),
          const SizedBox(height: 10),
          P4SectionTitle('升级前快照（可回滚）'),
          if (!_loadedBackups)
            const Padding(padding: EdgeInsets.symmetric(vertical: 16), child: Center(child: CircularProgressIndicator(strokeWidth: 2)))
          else if (_backups.isEmpty)
            P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('暂无升级前快照（每次更新/升级前会自动生成）', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
          else
            ..._backups.map((b) => Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(11),
                  decoration: cardDecoration(),
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('版本 ${asStr(b['version'], asStr(b['id']))}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 2),
                        Text('${formatTs(asInt(b['created_at']))} · ${asStr(b['note'], asStr(b['name']))}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                      ]),
                    ),
                    OutlinedButton(
                      onPressed: perms.isOwner && !_busy ? () => _rollback(b) : null,
                      style: OutlinedButton.styleFrom(foregroundColor: AppColors.warn),
                      child: const Text('回滚'),
                    ),
                  ]),
                )),
          const SizedBox(height: 10),
          P4SectionTitle('系统重启'),
          P4Card(children: [
            const Text('重启 aistudio 与 comfyui 服务（需输入「重启」确认 + 确认请求头）。重启期间短暂断连属正常现象，APP 会自动轮询 /api/health 最长 180 秒。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
            const SizedBox(height: 10),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
              onPressed: perms.isOwner && !_busy ? _restart : null,
              icon: _busy ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.restart_alt_rounded, size: 18),
              label: Text(perms.isOwner ? '系统重启' : '仅机主可重启'),
            ),
          ]),
        ],
      ),
    );
  }
}
