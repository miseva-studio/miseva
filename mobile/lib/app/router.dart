import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/home/home_page.dart';
import '../features/me/me_page.dart';
import '../features/pairing/pairing_page.dart';
import '../features/pairing/scanner_page.dart';
import '../features/projects/project_workbench_page.dart';
import '../features/projects/project_wizard_page.dart';
import '../features/projects/projects_page.dart';
import '../features/shots/shot_detail_page.dart';
import '../features/tasks/tasks_page.dart';
import 'app_state.dart';
import 'shell.dart';
import 'theme.dart';

final rootNavigatorKey = GlobalKey<NavigatorState>();

class _RefreshListenable extends ChangeNotifier {
  void ping() => notifyListeners();
}

final routerProvider = Provider<GoRouter>((ref) {
  final refresh = _RefreshListenable();
  ref.listen(appControllerProvider, (_, __) => refresh.ping());
  return GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: '/splash',
    refreshListenable: refresh,
    redirect: (context, state) {
      final app = ref.read(appControllerProvider);
      final loc = state.matchedLocation;
      if (app.booting) return loc == '/splash' ? null : '/splash';
      final loggedIn = app.session != null;
      if (!loggedIn) {
        // 配对页及其子路由（原生扫码页）都允许未登录访问，否则点「扫码配对」会被弹回配对页
        return (loc == '/pairing' || loc == '/pairing/scan') ? null : '/pairing';
      }
      if (loc == '/splash' || loc == '/pairing' || loc == '/pairing/scan') return '/home';
      return null;
    },
    routes: [
      GoRoute(path: '/splash', builder: (_, __) => const SplashPage()),
      GoRoute(
        path: '/pairing',
        builder: (_, __) => const PairingPage(),
        routes: [GoRoute(path: 'scan', builder: (_, __) => const ScannerPage())],
      ),
      GoRoute(path: '/tasks', builder: (c, s) => TasksPage(initialTab: s.uri.queryParameters['tab'] == 'review' ? 1 : 0)),
      GoRoute(path: '/new-project', builder: (c, s) => ProjectWizardPage(initialMode: s.uri.queryParameters['mode'] ?? 'ai')),
      GoRoute(path: '/p/:pid/shot/:sid', builder: (c, s) => ShotDetailPage(pid: s.pathParameters['pid']!, sid: s.pathParameters['sid']!)),
      GoRoute(path: '/p/:pid', builder: (c, s) => ProjectWorkbenchPage(pid: s.pathParameters['pid']!)),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) => AppShell(navigationShell: navigationShell),
        branches: [
          StatefulShellBranch(routes: [GoRoute(path: '/home', builder: (_, __) => const HomePage())]),
          StatefulShellBranch(routes: [GoRoute(path: '/projects', builder: (_, __) => const ProjectsPage())]),
          StatefulShellBranch(routes: [GoRoute(path: '/assistant', builder: (_, __) => const AssistantPlaceholder())]),
          StatefulShellBranch(routes: [GoRoute(path: '/studio', builder: (_, __) => const StudioPlaceholder())]),
          StatefulShellBranch(routes: [GoRoute(path: '/me', builder: (_, __) => const MePage())]),
        ],
      ),
    ],
  );
});

class SplashPage extends StatelessWidget {
  const SplashPage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: BoxDecoration(gradient: AppColors.brandGradient, borderRadius: BorderRadius.circular(22)),
              alignment: Alignment.center,
              child: const Text('M', style: TextStyle(fontSize: 40, fontWeight: FontWeight.w900, color: Colors.white)),
            ),
            const SizedBox(height: 16),
            const Text('觅映 Miseva', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(height: 18),
            const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.2)),
          ],
        ),
      ),
    );
  }
}

class AssistantPlaceholder extends StatelessWidget {
  const AssistantPlaceholder({super.key});

  @override
  Widget build(BuildContext context) {
    return const PlaceholderTabPage(
      title: '助手',
      subtitle: 'AI 对话（SSE 流式 / Markdown / 思考折叠）、专家与技能、知识库检索将在下一阶段（P2）接入。',
      icon: Icons.chat_bubble_rounded,
      features: [
        'SSE 流式对话与 Markdown 原生渲染',
        '项目上下文 / 专家技能 / 知识库选择',
        '对话任务触发与保存到知识库',
      ],
    );
  }
}

class StudioPlaceholder extends StatelessWidget {
  const StudioPlaceholder({super.key});

  @override
  Widget build(BuildContext context) {
    return const PlaceholderTabPage(
      title: '创作',
      subtitle: '图片工坊、视频工坊、工作流目录与 MV 工作室将在后续版本（P2 / P3）开放；本版本的核心短剧生成入口在「项目 → 分镜选片」。',
      icon: Icons.auto_awesome_rounded,
      features: [
        '图片 / 视频 / 工作流统一运行表单',
        '工作流目录与缺失节点提示',
        'MV 音乐视频工作台',
      ],
    );
  }
}
