import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../core/app_version.dart' as ver;
import '../core/models/models.dart';
import '../core/network/p4_api.dart';
import '../features/me/about_page.dart' as about;
import '../features/shared/reconnect_sheet.dart';
import '../features/me/app_update_service.dart';
import 'app_state.dart';
import 'theme.dart';

/// 底部 5 Tab 壳：每个 Tab 有独立导航栈（StatefulShellRoute.indexedStack 保留滚动位置与筛选状态）
/// + 最低兼容版本顶部常驻提示（非阻断可关闭）+ 冷启动 3 秒后静默检查一次 APP 更新（一天内最多自动弹一次）。
class AppShell extends ConsumerStatefulWidget {
  final StatefulNavigationShell navigationShell;
  const AppShell({super.key, required this.navigationShell});

  static const _items = [
    (icon: Icons.home_rounded, label: '首页'),
    (icon: Icons.video_library_rounded, label: '项目'),
    (icon: Icons.chat_bubble_rounded, label: '助手'),
    (icon: Icons.auto_awesome_rounded, label: '创作'),
    (icon: Icons.person_rounded, label: '我的'),
  ];

  @override
  ConsumerState<AppShell> createState() => _AppShellState();
}

class _AppShellState extends ConsumerState<AppShell> {
  static const _kDefaultUpdateManifest = String.fromEnvironment('MISEVA_UPDATE_MANIFEST_URL', defaultValue: '');
  String _curVer = '';
  int _curBuild = 0;
  bool _dismissedMin = false;
  Timer? _autoTimer;

  @override
  void initState() {
    super.initState();
    _init();
  }

  @override
  void dispose() {
    _autoTimer?.cancel();
    super.dispose();
  }

  Future<void> _init() async {
    try {
      final info = await PackageInfo.fromPlatform();
      if (mounted) {
        setState(() {
          _curVer = info.version;
          _curBuild = int.tryParse(info.buildNumber) ?? 0;
        });
      }
    } catch (_) {}
    // 冷启动后延迟 3 秒静默检查一次更新
    _autoTimer = Timer(const Duration(seconds: 3), _silentCheck);
  }

  Future<void> _silentCheck() async {
    if (!mounted) return;
    final api = ref.read(apiProvider);
    if (api == null || _curVer.isEmpty) return;
    try {
      final cfg = await api.p4AppUpdateGet();
      final origin = ref.read(appControllerProvider).session?.origin ?? '';
      var url = resolveManifestUrl(asStr(cfg['manifest_url'], ref.read(appControllerProvider).appUpdateUrl), origin);
      if (url.isEmpty) url = resolveManifestUrl(_kDefaultUpdateManifest, origin);
      if (url.isEmpty || url == '') return;
      final m = await AppUpdateService.fetchManifest(url);
      if (!mounted) return;
      if (!m.hasUpdateFor(_curVer, _curBuild)) return;
      if (await AppUpdateService.promptedToday(m.versionName)) return;
      await AppUpdateService.markPrompted(m.versionName);
      if (!mounted) return;
      final go = await showAppSheet<bool>(
        context,
        title: '发现新版本 ${m.versionName}',
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (m.releaseNotes.isNotEmpty) SelectableText(m.releaseNotes, style: const TextStyle(fontSize: 13, height: 1.55)),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => Navigator.of(context).pop(true),
            icon: const Icon(Icons.system_update_alt_rounded, size: 18),
            label: const Text('查看并更新'),
          ),
          const SizedBox(height: 6),
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('稍后提醒')),
        ]),
      );
      if (go == true && mounted) {
        await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const about.AboutPage()));
      }
    } catch (_) {
      // 静默检查失败不打扰用户
    }
  }

  Future<void> _openAbout() async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const about.AboutPage()));
  }

  @override
  Widget build(BuildContext context) {
    final online = ref.watch(appControllerProvider.select((v) => v.online));
    final logged = ref.watch(appControllerProvider.select((v) => v.session != null));
    final minVer = ref.watch(appControllerProvider.select((v) => v.minAppVersion));
    final tooLow = logged && _curVer.isNotEmpty && ver.isBelowMinVersion(_curVer, minVer) && !_dismissedMin;
    return Scaffold(
      body: Column(
        children: [
          if (!online && logged)
            Container(
              width: double.infinity,
              color: const Color(0xFF3A2A10),
              padding: EdgeInsets.only(top: MediaQuery.of(context).padding.top + 4, bottom: 4, left: 10, right: 6),
              child: Row(
                children: [
                  const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 1.6, color: AppColors.warn)),
                  const SizedBox(width: 8),
                  const Expanded(child: Text('连接断开，正自动重连（登录已保留）', style: TextStyle(fontSize: 11.5, color: AppColors.warn), maxLines: 1, overflow: TextOverflow.ellipsis)),
                  TextButton(
                    onPressed: () => showManualReconnectSheet(context, ref),
                    style: TextButton.styleFrom(foregroundColor: AppColors.accent, minimumSize: const Size(52, 32), padding: const EdgeInsets.symmetric(horizontal: 6)),
                    child: const Text('换地址', style: TextStyle(fontSize: 12)),
                  ),
                  TextButton(
                    onPressed: () => ref.read(appControllerProvider.notifier).pingNow(),
                    style: TextButton.styleFrom(foregroundColor: AppColors.warn, minimumSize: const Size(44, 32), padding: const EdgeInsets.symmetric(horizontal: 6)),
                    child: const Text('重试', style: TextStyle(fontSize: 12)),
                  ),
                ],
              ),
            ),
          if (tooLow)
            Container(
              width: double.infinity,
              color: const Color(0xFF3A2A10),
              padding: EdgeInsets.only(top: (online || !logged) ? MediaQuery.of(context).padding.top + 4 : 4, bottom: 4, left: 10, right: 4),
              child: Row(children: [
                const Icon(Icons.warning_amber_rounded, size: 16, color: AppColors.warn),
                const SizedBox(width: 6),
                Expanded(
                  child: Text('当前 APP 版本过低，镜像要求最低版本 $minVer，请更新后使用', style: const TextStyle(fontSize: 12, color: AppColors.warn), maxLines: 2, overflow: TextOverflow.ellipsis),
                ),
                TextButton(
                  onPressed: _openAbout,
                  style: TextButton.styleFrom(foregroundColor: AppColors.accent, minimumSize: const Size(44, 36), padding: const EdgeInsets.symmetric(horizontal: 8)),
                  child: const Text('立即更新'),
                ),
                IconButton(
                  tooltip: '暂不处理',
                  visualDensity: VisualDensity.compact,
                  onPressed: () => setState(() => _dismissedMin = true),
                  icon: const Icon(Icons.close_rounded, size: 16, color: AppColors.muted),
                ),
              ]),
            ),
          Expanded(child: widget.navigationShell),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: widget.navigationShell.currentIndex,
        onDestinationSelected: (i) => widget.navigationShell.goBranch(i, initialLocation: i == widget.navigationShell.currentIndex),
        destinations: [
          for (final it in AppShell._items)
            NavigationDestination(icon: Icon(it.icon), selectedIcon: Icon(it.icon), label: it.label),
        ],
      ),
    );
  }
}

/// 未开放 Tab 的原生占位页（不使用网页链接）
class PlaceholderTabPage extends StatelessWidget {
  final String title;
  final String subtitle;
  final List<String> features;
  final IconData icon;
  const PlaceholderTabPage({super.key, required this.title, required this.subtitle, required this.features, this.icon = Icons.auto_awesome_rounded});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: cardDecoration(radius: AppColors.radiusLarge),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 52,
                  height: 52,
                  decoration: BoxDecoration(gradient: AppColors.brandGradient, borderRadius: BorderRadius.circular(16)),
                  child: Icon(icon, color: Colors.white, size: 28),
                ),
                const SizedBox(height: 14),
                Text(title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Text(subtitle, style: const TextStyle(fontSize: 13, color: AppColors.muted, height: 1.6)),
                const SizedBox(height: 14),
                ...features.map((f) => Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Padding(padding: EdgeInsets.only(top: 3), child: Icon(Icons.check_circle_outline_rounded, size: 16, color: AppColors.accent)),
                          const SizedBox(width: 8),
                          Expanded(child: Text(f, style: const TextStyle(fontSize: 13, color: AppColors.text, height: 1.5))),
                        ],
                      ),
                    )),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.10), borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.border)),
            child: const Row(children: [
              Icon(Icons.schedule_rounded, size: 18, color: AppColors.accent),
              SizedBox(width: 8),
              Expanded(child: Text('该模块将在后续版本开放，当前版本先提供原生占位说明，不做网页嵌套。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))),
            ]),
          ),
        ],
      ),
    );
  }
}
