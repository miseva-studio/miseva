import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'app_state.dart';
import 'theme.dart';

/// 底部 5 Tab 壳：每个 Tab 有独立导航栈（StatefulShellRoute.indexedStack 保留滚动位置与筛选状态）
class AppShell extends ConsumerWidget {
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
  Widget build(BuildContext context, WidgetRef ref) {
    final online = ref.watch(appControllerProvider.select((v) => v.online));
    final logged = ref.watch(appControllerProvider.select((v) => v.session != null));
    return Scaffold(
      body: Column(
        children: [
          if (!online && logged)
            Container(
              width: double.infinity,
              color: const Color(0xFF3A2A10),
              padding: EdgeInsets.only(top: MediaQuery.of(context).padding.top + 4, bottom: 4),
              child: const Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 1.6, color: AppColors.warn)),
                  SizedBox(width: 8),
                  Text('连接已断开，正在重连…', style: TextStyle(fontSize: 12, color: AppColors.warn)),
                ],
              ),
            ),
          Expanded(child: navigationShell),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: navigationShell.currentIndex,
        onDestinationSelected: (i) => navigationShell.goBranch(i, initialLocation: i == navigationShell.currentIndex),
        destinations: [
          for (final it in _items)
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
              Expanded(child: Text('该模块将在后续版本开放（P2 / P3），当前版本先提供原生占位说明，不做网页嵌套。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))),
            ]),
          ),
        ],
      ),
    );
  }
}
