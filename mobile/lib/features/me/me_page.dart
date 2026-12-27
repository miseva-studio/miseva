import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/permissions/permissions.dart';

class MePage extends ConsumerStatefulWidget {
  const MePage({super.key});

  @override
  ConsumerState<MePage> createState() => _MePageState();
}

class _MePageState extends ConsumerState<MePage> {
  List<AppSession> _sessions = [];
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _loadSessions();
  }

  Future<void> _loadSessions() async {
    final list = await ref.read(sessionStoreProvider).loadSessions();
    if (mounted) setState(() => _sessions = list);
  }

  void _toast(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _openBudget() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final res = await Future.wait([api.budgetSummary(), api.budgetSettings()]);
      if (!mounted) return;
      final sum = asMap(res[0]);
      final set = asMap(res[1]);
      await showAppSheet<void>(
        context,
        title: '预算与费用',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(children: [
              Expanded(child: _kv('今日已用', '¥${asDouble(sum['today_spent'] ?? sum['today'] ?? 0).toStringAsFixed(2)}')),
              Expanded(child: _kv('本月已用', '¥${asDouble(sum['month_spent'] ?? sum['month'] ?? 0).toStringAsFixed(2)}')),
              Expanded(child: _kv('日上限', '¥${asDouble(set['daily_limit'] ?? set['dailyLimit'] ?? 0).toStringAsFixed(2)}')),
            ]),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: cardDecoration(),
              child: Text(const JsonEncoder.withIndent('  ').convert({'summary': sum, 'settings': set}), style: const TextStyle(fontSize: 10.5, height: 1.45, fontFamily: 'monospace')),
            ),
            const SizedBox(height: 10),
            const Text('云端 API 超预算时后端会返回 402，APP 会弹出「预算已达上限」。调整上限 / 清空台账需在桌面端「设置 → 预算与费用」操作。', style: TextStyle(fontSize: 12, color: AppColors.muted, height: 1.5)),
          ],
        ),
      );
    } catch (e) {
      _toast('读取预算失败：${e is ApiException ? e.message : e}');
    }
  }

  Widget _kv(String k, String v) => Column(children: [Text(v, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: AppColors.accent)), const SizedBox(height: 2), Text(k, style: const TextStyle(fontSize: 11, color: AppColors.muted))]);

  Future<void> _openDevices() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final list = await api.devices();
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '已连接设备（${list.where((d) => d.revokedAt == 0).length} 台在用）',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (list.isEmpty) const Text('暂无设备记录', style: TextStyle(color: AppColors.muted)),
            ...list.map((d) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(d.platform == 'ios' ? Icons.phone_iphone_rounded : (d.platform == 'web' ? Icons.desktop_windows_rounded : Icons.phone_android_rounded), color: d.revokedAt != 0 ? AppColors.muted : AppColors.accent),
                  title: Text('${d.name.isEmpty ? '未命名设备' : d.name}${d.isCurrent ? '（当前）' : ''}', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: d.revokedAt != 0 ? AppColors.muted : AppColors.text)),
                  subtitle: Text('${d.role} · ${d.platform}${d.revokedAt != 0 ? ' · 已解绑' : ''}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                  trailing: d.revokedAt != 0 || d.isCurrent
                      ? null
                      : TextButton(
                          onPressed: () async {
                            final ok = await showDialog<bool>(
                              context: context,
                              builder: (ctx) => AlertDialog(
                                backgroundColor: AppColors.card,
                                title: const Text('解除绑定'),
                                content: Text('解绑「${d.name}」？该设备会立即退出登录，需要重新扫码。'),
                                actions: [
                                  TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
                                  FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('解绑')),
                                ],
                              ),
                            );
                            if (ok != true) return;
                            try {
                              await api.revokeDevice(d.id);
                              _toast('已解绑');
                              if (mounted) Navigator.of(context).pop();
                            } catch (e) {
                              _toast('解绑失败：${e is ApiException ? e.message : e}');
                            }
                          },
                          child: const Text('解绑', style: TextStyle(color: AppColors.danger)),
                        ),
                )),
          ],
        ),
      );
    } catch (e) {
      _toast('读取设备失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _switchInstance() async {
    await _loadSessions();
    if (!mounted) return;
    final cur = ref.read(appControllerProvider).session;
    final target = await showAppSheet<AppSession>(
      context,
      title: '切换实例',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ..._sessions.map((s) => ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Icon(Icons.dns_rounded, color: s.origin == cur?.origin ? AppColors.ok : AppColors.accent),
                title: Text(s.instanceName, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                subtitle: Text('${s.origin}\n${s.deviceName} · ${s.role}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                trailing: s.origin == cur?.origin ? const Text('当前', style: TextStyle(fontSize: 11.5, color: AppColors.ok)) : null,
                onTap: s.origin == cur?.origin ? null : () => Navigator.of(context).pop(s),
              )),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () {
              Navigator.of(context).pop();
              _logout();
            },
            icon: const Icon(Icons.qr_code_scanner_rounded, size: 18),
            label: const Text('配对新的实例 / 手机'),
          ),
        ],
      ),
    );
    if (target == null || !mounted) return;
    setState(() => _busy = 'switch');
    try {
      final api = ApiClient(origin: target.origin, token: target.token);
      final me = await api.authMe();
      final s2 = target.copyWith(role: asStr(me['role'], target.role), deviceName: asStr(me['name'], target.deviceName), instanceName: asStr(me['instance_name'], target.instanceName));
      await ref.read(appControllerProvider.notifier).activate(s2);
      _toast('已切换到 ${s2.instanceName}');
    } catch (e) {
      _toast('切换失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _logout() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('退出登录'),
        content: const Text('退出当前设备？会吊销本设备令牌并清除本地 Token，下次需重新扫码。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('退出')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = 'logout');
    await ref.read(appControllerProvider.notifier).logout();
    if (mounted) setState(() => _busy = '');
  }

  @override
  Widget build(BuildContext context) {
    final app = ref.watch(appControllerProvider);
    final perms = ref.watch(permissionsProvider);
    final mode = ref.watch(themeModeProvider);
    final s = app.session;
    if (s == null) return const SizedBox.shrink();
    return Scaffold(
      appBar: AppBar(title: const Text('我的')),
      body: RefreshIndicator(
        onRefresh: _loadSessions,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 36),
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: cardDecoration(radius: AppColors.radiusLarge),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    Container(
                      width: 46,
                      height: 46,
                      decoration: BoxDecoration(gradient: AppColors.brandGradient, borderRadius: BorderRadius.circular(14)),
                      alignment: Alignment.center,
                      child: const Text('M', style: TextStyle(fontSize: 25, fontWeight: FontWeight.w900, color: Colors.white)),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(s.instanceName, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                          const SizedBox(height: 2),
                          Text(s.origin, style: const TextStyle(fontSize: 11.5, color: AppColors.muted), maxLines: 1, overflow: TextOverflow.ellipsis),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                      decoration: BoxDecoration(color: (s.role == Permissions.owner ? AppColors.ok : AppColors.accent).withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)),
                      child: Text(perms.label, style: TextStyle(fontSize: 12, color: s.role == Permissions.owner ? AppColors.ok : AppColors.accent, fontWeight: FontWeight.w700)),
                    ),
                  ]),
                  const SizedBox(height: 10),
                  Row(children: [
                    Text('设备：${s.deviceName.isEmpty ? '我的手机' : s.deviceName} · ${s.platform == 'ios' ? 'iOS' : 'Android'}', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                    const Spacer(),
                    if (_busy == 'switch') const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                  ]),
                ],
              ),
            ),
            const SizedBox(height: 14),
            _sectionTitle('工作台'),
            _card([
              _tile(icon: Icons.notifications_active_outlined, title: '任务中心', subtitle: '生成任务进度 · 停止任务 · 清理记录', onTap: () => context.push('/tasks')),
              _tile(icon: Icons.fact_check_outlined, title: '审片队列', subtitle: '待审镜头逐条过片', onTap: () => context.push('/tasks?tab=review')),
              _tile(icon: Icons.account_balance_wallet_outlined, title: '预算与费用', subtitle: '查看今日 / 本月已用与预算上限', onTap: _openBudget),
            ]),
            const SizedBox(height: 14),
            _sectionTitle('实例与设备'),
            _card([
              _tile(
                icon: Icons.devices_rounded,
                title: '已连接设备',
                subtitle: perms.canManageDevices ? '查看设备列表 / 解除绑定（机主）' : '仅机主可管理设备（当前角色：${perms.label}）',
                enabled: perms.canManageDevices,
                onTap: perms.canManageDevices ? _openDevices : null,
              ),
              _tile(icon: Icons.swap_horiz_rounded, title: '切换实例', subtitle: '已保存 ${_sessions.length} 个实例', onTap: _switchInstance),
              _tile(icon: Icons.palette_outlined, title: '外观', subtitle: mode == ThemeMode.dark ? '深色（品牌默认）' : '浅色', trailing: Switch(value: mode == ThemeMode.dark, onChanged: (_) => ref.read(themeModeProvider.notifier).toggle()), onTap: () => ref.read(themeModeProvider.notifier).toggle()),
            ]),
            const SizedBox(height: 14),
            _sectionTitle('运维与设置（仅机主）'),
            _card([
              _tile(icon: Icons.key_rounded, title: '模型服务商与接口设置', subtitle: perms.canManageProviders ? '请在桌面端「设置 → 模型服务商」管理密钥' : '当前角色（${perms.label}）无权修改，入口已禁用', enabled: perms.canManageProviders, onTap: perms.canManageProviders ? () => _toast('服务商与密钥为敏感配置，请在桌面端「设置 → 模型服务商与密钥」修改') : null),
              _tile(icon: Icons.restart_alt_rounded, title: '系统重启 / 高危运维', subtitle: perms.canRestart ? '重启、恢复备份等高危操作需二次确认，请在桌面端执行' : '当前角色（${perms.label}）无权执行，入口已禁用', enabled: perms.canRestart, onTap: perms.canRestart ? () => _toast('高危操作请在桌面端二次确认后执行') : null),
            ]),
            const SizedBox(height: 16),
            SizedBox(
              height: AppColors.buttonHeight,
              child: OutlinedButton.icon(
                onPressed: _busy.isEmpty ? _logout : null,
                style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger, side: BorderSide(color: AppColors.danger.withValues(alpha: 0.5)), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppColors.radiusButton))),
                icon: const Icon(Icons.logout_rounded),
                label: const Text('退出登录'),
              ),
            ),
            const SizedBox(height: 16),
            const Center(child: Text('觅映 Miseva · 原生移动端 P1', style: TextStyle(fontSize: 11, color: AppColors.muted))),
          ],
        ),
      ),
    );
  }

  Widget _sectionTitle(String t) => Padding(padding: const EdgeInsets.fromLTRB(4, 4, 4, 6), child: Text(t, style: const TextStyle(fontSize: 12.5, color: AppColors.muted, fontWeight: FontWeight.w700)));

  Widget _card(List<Widget> children) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: cardDecoration(),
        child: Column(children: children),
      );

  Widget _tile({required IconData icon, required String title, String subtitle = '', bool enabled = true, VoidCallback? onTap, Widget? trailing}) {
    final color = enabled ? AppColors.accent : AppColors.muted.withValues(alpha: 0.6);
    return InkWell(
      onTap: enabled ? (onTap ?? () {}) : onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(10)),
              child: Icon(icon, color: color, size: 19),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: enabled ? AppColors.text : AppColors.muted)),
                  if (subtitle.isNotEmpty) Text(subtitle, style: const TextStyle(fontSize: 11, color: AppColors.muted, height: 1.4)),
                ],
              ),
            ),
            trailing ?? (enabled ? const Icon(Icons.chevron_right_rounded, color: AppColors.muted) : const Icon(Icons.lock_outline_rounded, color: AppColors.muted, size: 16)),
          ],
        ),
      ),
    );
  }
}
