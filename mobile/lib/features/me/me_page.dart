import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/permissions/permissions.dart';
import 'about_page.dart';
import 'backup_page.dart';
import 'budget_page.dart';
import 'dispatch_page.dart';
import 'experts_skills_page.dart';
import 'p4_common.dart';
import 'providers_page.dart';
import 'recipes_page.dart';
import 'space_page.dart';
import 'status_page.dart';
import 'update_page.dart';
import 'write_skills_page.dart';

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

  Future<void> _push(Widget page) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
  }

  // ---------------- 连接与设备 ----------------
  Future<void> _openDevices() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final list = await api.devices();
      if (!mounted) return;
      var devices = list;
      await showAppSheet<void>(
        context,
        title: '已连接设备（${list.where((d) => d.revokedAt == 0).length} 台在用）',
        child: StatefulBuilder(builder: (sheetCtx, setSheet) {
          Future<void> reload() async {
            try {
              final l = await api.devices();
              if (mounted) setSheet(() => devices = l);
            } catch (_) {}
          }

          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (devices.isEmpty) const Text('暂无设备记录', style: TextStyle(color: AppColors.muted)),
              ...devices.map((d) => ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      d.platform == 'ios' ? Icons.phone_iphone_rounded : (d.platform == 'web' ? Icons.desktop_windows_rounded : Icons.phone_android_rounded),
                      color: d.revokedAt != 0 ? AppColors.muted : AppColors.accent,
                    ),
                    title: Text('${d.name.isEmpty ? '未命名设备' : d.name}${d.isCurrent ? '（当前）' : ''}', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: d.revokedAt != 0 ? AppColors.muted : AppColors.text)),
                    subtitle: Text('${d.role} · ${d.platform}${d.revokedAt != 0 ? ' · 已解绑' : ''}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                    trailing: d.revokedAt != 0
                        ? null
                        : Row(mainAxisSize: MainAxisSize.min, children: [
                            IconButton(
                              tooltip: '修改备注 / 角色',
                              icon: const Icon(Icons.edit_outlined, size: 18),
                              onPressed: () async {
                                final nameCtrl = TextEditingController(text: d.name);
                                String role = d.role;
                                final saved = await showAppSheet<bool>(
                                  context,
                                  title: '编辑设备',
                                  child: StatefulBuilder(builder: (ctx, setModal) {
                                    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                                      TextField(controller: nameCtrl, decoration: p4InputDecoration('设备备注')),
                                      const SizedBox(height: 8),
                                      Wrap(spacing: 6, children: [
                                        for (final r in [('owner', '机主'), ('operator', '操作员'), ('viewer', '查看者')])
                                          ChoiceChip(
                                            label: Text(r.$2, style: const TextStyle(fontSize: 12)),
                                            selected: role == r.$1,
                                            onSelected: (d.isCurrent ? null : (_) => setModal(() => role = r.$1)),
                                          ),
                                      ]),
                                      if (d.isCurrent) const Padding(padding: EdgeInsets.only(top: 6), child: Text('当前设备不能修改自己的角色', style: TextStyle(fontSize: 11.5, color: AppColors.muted))),
                                      const SizedBox(height: 10),
                                      FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('保存')),
                                    ]);
                                  }),
                                );
                                if (saved != true) return;
                                try {
                                  await api.patchDevice(d.id, name: nameCtrl.text.trim(), role: d.isCurrent ? null : role);
                                  _toast('已保存设备信息');
                                  await reload();
                                } catch (e) {
                                  _toast('保存失败：${e is ApiException ? e.message : e}');
                                }
                              },
                            ),
                            if (d.revokedAt == 0)
                              TextButton(
                                style: TextButton.styleFrom(foregroundColor: AppColors.danger),
                                onPressed: () async {
                                  final ok = await p4Confirm(context, title: '解除绑定', message: '解绑「${d.name}」？该设备会立即退出登录，需要重新扫码。', confirmText: '解绑', danger: true);
                                  if (ok != true) return;
                                  try {
                                    await api.revokeDevice(d.id);
                                    _toast('已解绑');
                                    await reload();
                                  } catch (e) {
                                    _toast('解绑失败：${e is ApiException ? e.message : e}');
                                  }
                                },
                                child: const Text('解绑'),
                              ),
                          ]),
                  )),
              const SizedBox(height: 6),
              const Text('提示：仅机主可管理全部设备；后端会保护最后一个机主，不能把自己或最后一个机主随意降级 / 解绑。', style: TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.5)),
            ],
          );
        }),
      );
    } catch (e) {
      _toast('读取设备失败：${e is ApiException ? e.message : e}');
    }
  }

  /// 本机设置：修改本设备备注 / 断开本机连接。
  Future<void> _localSettings() async {
    final api = ref.read(apiProvider);
    final s = ref.read(appControllerProvider).session;
    if (api == null || s == null) return;
    await showAppSheet<void>(
      context,
      title: '本机设置',
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        P4Kv('实例', s.instanceName),
        P4Kv('设备备注', s.deviceName.isEmpty ? '我的手机' : s.deviceName),
        P4Kv('角色', s.role),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () async {
            final name = await p4PromptText(context, title: '修改本设备备注', initial: s.deviceName, hint: '如：导演的手机');
            if (name == null) return;
            try {
              final me = await api.authMe();
              final did = asStr(me['device_id']);
              await api.patchDevice(did, name: name.trim());
              final s2 = s.copyWith(deviceName: name.trim());
              await ref.read(appControllerProvider.notifier).activate(s2);
              _toast('已更新本设备备注');
            } catch (e) {
              _toast('修改失败：${e is ApiException ? e.message : e}');
            }
          },
          icon: const Icon(Icons.edit_outlined, size: 18),
          label: const Text('修改本设备备注'),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger),
          onPressed: () async {
            final ok = await p4Confirm(context, title: '断开本机连接', message: '将吊销本机令牌并清除本地登录状态，下次需重新扫码配对。', confirmText: '断开连接', danger: true);
            if (ok != true) return;
            Navigator.of(context).pop();
            await _logout();
          },
          icon: const Icon(Icons.link_off_rounded, size: 18),
          label: const Text('断开本机连接'),
        ),
      ]),
    );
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
    final ownerOnly = perms.isOwner ? '' : '仅机主可操作';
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
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(s.instanceName, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                        const SizedBox(height: 2),
                        Text(s.origin, style: const TextStyle(fontSize: 11.5, color: AppColors.muted), maxLines: 1, overflow: TextOverflow.ellipsis),
                      ]),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                      decoration: BoxDecoration(color: (s.role == Permissions.owner ? AppColors.ok : AppColors.accent).withValues(alpha: 0.16), borderRadius: BorderRadius.circular(999)),
                      child: Text(perms.label, style: TextStyle(fontSize: 12, color: s.role == Permissions.owner ? AppColors.ok : AppColors.accent, fontWeight: FontWeight.w700)),
                    ),
                  ]),
                  const SizedBox(height: 10),
                  Row(children: [
                    Expanded(child: Text('设备：${s.deviceName.isEmpty ? '我的手机' : s.deviceName} · ${s.platform == 'ios' ? 'iOS' : 'Android'}', style: const TextStyle(fontSize: 12, color: AppColors.muted))),
                    if (_busy == 'switch') const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                  ]),
                ],
              ),
            ),
            _sectionTitle('连接与设备'),
            _card([
              _tile(icon: Icons.settings_remote_rounded, title: '本机设置', subtitle: '修改本设备备注 · 断开本机连接', onTap: _localSettings),
              _tile(
                icon: Icons.devices_rounded,
                title: '已连接设备',
                subtitle: perms.canManageDevices ? '查看设备 / 修改备注与角色 / 解除绑定' : '仅机主可管理设备（当前：${perms.label}）',
                enabled: perms.canManageDevices,
                onTap: perms.canManageDevices ? _openDevices : null,
              ),
              _tile(icon: Icons.swap_horiz_rounded, title: '切换实例', subtitle: '已保存 ${_sessions.length} 个实例', onTap: _switchInstance),
            ]),
            _sectionTitle('任务与调度'),
            _card([
              _tile(icon: Icons.notifications_active_outlined, title: '任务中心', subtitle: '生成任务进度 · 停止任务 · 清理记录', onTap: () => context.push('/tasks')),
              _tile(icon: Icons.fact_check_outlined, title: '审片队列', subtitle: '待审镜头逐条过片', onTap: () => context.push('/tasks?tab=review')),
              _tile(icon: Icons.tune_rounded, title: '智能调度中心', subtitle: 'GPU 槽位 · 队列 · 暂停派发 · 规则 · 体检修复', onTap: () => _push(const DispatchPage())),
            ]),
            _sectionTitle('模型与创作配置'),
            _card([
              _tile(icon: Icons.key_rounded, title: '服务商与接口', subtitle: perms.canManageProviders ? '添加 / 编辑 / 测试 / 拉取模型（密钥脱敏不回填）' : '仅机主可编辑 · ${perms.label}只读', onTap: () => _push(const ProvidersPage())),
              _tile(icon: Icons.graphic_eq_rounded, title: '方案配方库', subtitle: '运镜 / 表演 / 关系 / 光线 / 构图 · 启停 · 路由试算', onTap: () => _push(const RecipesPage())),
              _tile(icon: Icons.rule_rounded, title: '写作规则', subtitle: 'write-skills 列表 · 生效模式 · 试算 · 导入导出', onTap: () => _push(const WriteSkillsPage())),
              _tile(icon: Icons.psychology_alt_outlined, title: '专家与技能', subtitle: '专家包 · 技能 Markdown · AI 润色确认采用', onTap: () => _push(const ExpertsPage())),
              _tile(icon: Icons.account_balance_wallet_outlined, title: '预算与账本', subtitle: '总览 · 流水 · 上限设置 · 清空账本（仅机主）', onTap: () => _push(const BudgetPage())),
              _tile(icon: Icons.travel_explore_rounded, title: '联网搜索与网络', subtitle: '搜索接口设置 · 连通性测试 · 学术加速', onTap: () => _push(const WebSearchSettingsPage())),
            ]),
            _sectionTitle('实例与运维'),
            _card([
              _tile(icon: Icons.monitor_heart_outlined, title: '运行状态', subtitle: 'GPU / 内存 / ComfyUI / 本地模型 / 服务目录', onTap: () => _push(const StatusPage())),
              _tile(icon: Icons.storage_rounded, title: '存储空间', subtitle: '磁盘用量 · 目录占用 · 安全清理（引用保护）', onTap: () => _push(const SpacePage())),
              _tile(icon: Icons.backup_outlined, title: '备份与恢复', subtitle: perms.canBackup ? '策略 · 立即备份 · 下载到手机 · 恢复' : '仅机主可备份 / 下载 / 恢复', enabled: perms.canBackup, onTap: perms.canBackup ? () => _push(const BackupPage()) : null),
              _tile(icon: Icons.system_update_alt_rounded, title: '版本更新与回滚', subtitle: perms.canRestart ? '检查更新 · 立即更新 · 回滚 · 系统重启' : '仅机主可更新 / 回滚 / 重启', enabled: perms.canRestart, onTap: perms.canRestart ? () => _push(const UpdatePage()) : null),
            ]),
            _sectionTitle('关于与应用'),
            _card([
              _tile(icon: Icons.info_outline_rounded, title: '关于与应用', subtitle: 'APP 在线更新 · 更新源 · 外观 · 权限信息', onTap: () => _push(const AboutPage())),
              _tile(
                icon: Icons.palette_outlined,
                title: '外观',
                subtitle: mode == ThemeMode.dark ? '深色（品牌默认）' : '浅色',
                trailing: Switch(value: mode == ThemeMode.dark, onChanged: (_) => ref.read(themeModeProvider.notifier).toggle()),
                onTap: () => ref.read(themeModeProvider.notifier).toggle(),
              ),
            ]),
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(top: 8), child: P4Banner('当前角色（${perms.label}）为只读：$ownerOnly的设置与运维入口已禁用', color: AppColors.accent, icon: Icons.lock_outline_rounded)),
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
            const Center(child: Text('觅映 Miseva · 原生移动端 P4', style: TextStyle(fontSize: 11, color: AppColors.muted))),
          ],
        ),
      ),
    );
  }

  Widget _sectionTitle(String t) => P4SectionTitle(t);

  Widget _card(List<Widget> children) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: cardDecoration(),
        child: Column(children: children),
      );

  Widget _tile({required IconData icon, required String title, String subtitle = '', bool enabled = true, VoidCallback? onTap, Widget? trailing}) {
    final color = enabled ? AppColors.accent : AppColors.muted.withValues(alpha: 0.6);
    return InkWell(
      onTap: enabled ? (onTap ?? () {}) : onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: AppColors.minTap),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 9),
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
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: enabled ? AppColors.text : AppColors.muted)),
                  if (subtitle.isNotEmpty) Text(subtitle, style: const TextStyle(fontSize: 11, color: AppColors.muted, height: 1.4)),
                ]),
              ),
              trailing ?? (enabled ? const Icon(Icons.chevron_right_rounded, color: AppColors.muted) : const Icon(Icons.lock_outline_rounded, color: AppColors.muted, size: 16)),
            ],
          ),
        ),
      ),
    );
  }
}
