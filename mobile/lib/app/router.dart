import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/models/models.dart';
import '../features/assistant/assistant_page.dart';
import '../features/bible/bible_page.dart';
import '../features/home/home_page.dart';
import '../features/kb/kb_pages.dart';
import '../features/me/me_page.dart';
import '../features/pairing/pairing_page.dart';
import '../features/pairing/scanner_page.dart';
import '../features/projects/project_workbench_page.dart';
import '../features/project/plan_page.dart';
import '../features/post/post_page.dart';
import '../features/projects/project_wizard_page.dart';
import '../features/projects/projects_page.dart';
import '../features/shots/shot_detail_page.dart';
import '../features/studio/ai_tools_page.dart';
import '../features/studio/assets_page.dart';
import '../features/studio/image_workshop_page.dart';
import '../features/studio/mv_studio_page.dart';
import '../features/studio/studio_page.dart';
import '../features/studio/video_workshop_page.dart';
import '../features/studio/workflows_page.dart';
import '../features/tasks/tasks_page.dart';
import '../features/team/team_page.dart';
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
      GoRoute(path: '/p/:pid/bible', builder: (c, s) => BiblePage(pid: s.pathParameters['pid']!)),
      GoRoute(path: '/p/:pid/plan', builder: (c, s) => PlanPage(pid: s.pathParameters['pid']!)),
      GoRoute(path: '/p/:pid/team', builder: (c, s) => TeamPage(pid: s.pathParameters['pid']!)),
      GoRoute(path: '/p/:pid/post', builder: (c, s) => PostPage(pid: s.pathParameters['pid']!, initialShotId: s.uri.queryParameters['shot'] ?? '')),
      GoRoute(path: '/team/:tid', builder: (c, s) => TeamDetailPage(tid: s.pathParameters['tid']!, task: s.extra is TeamTask ? s.extra as TeamTask : null)),
      GoRoute(path: '/p/:pid', builder: (c, s) => ProjectWorkbenchPage(pid: s.pathParameters['pid']!)),
      GoRoute(path: '/asset/:aid', builder: (c, s) => AssetDetailPage(aid: s.pathParameters['aid']!, item: s.extra is AssetItem ? s.extra as AssetItem : null)),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) => AppShell(navigationShell: navigationShell),
        branches: [
          StatefulShellBranch(routes: [GoRoute(path: '/home', builder: (_, __) => const HomePage())]),
          StatefulShellBranch(routes: [GoRoute(path: '/projects', builder: (_, __) => const ProjectsPage())]),
          StatefulShellBranch(routes: [GoRoute(path: '/assistant', builder: (_, __) => const AssistantPage())]),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/studio',
                builder: (_, __) => const StudioPage(),
                routes: [
                  GoRoute(path: 'image', builder: (_, __) => const ImageWorkshopPage()),
                  GoRoute(
                    path: 'video',
                    builder: (_, __) => const VideoWorkshopPage(),
                    routes: [
                      GoRoute(
                        path: 'run/:wid',
                        builder: (c, s) => VideoStudioRunPage(
                          wid: s.pathParameters['wid']!,
                          item: s.extra is VideoStudioItem ? s.extra as VideoStudioItem : null,
                        ),
                      ),
                    ],
                  ),
                  GoRoute(
                    path: 'workflows',
                    builder: (c, s) => WorkflowsPage(initialRunnable: s.uri.queryParameters['filter'] == 'runnable'),
                    routes: [
                      GoRoute(
                        path: ':wid',
                        builder: (c, s) => WorkflowDetailPage(
                          wid: s.pathParameters['wid']!,
                          wf: s.extra is WorkflowItem ? s.extra as WorkflowItem : null,
                        ),
                      ),
                    ],
                  ),
                  GoRoute(path: 'mv', builder: (_, __) => const MvStudioPage()),
                  GoRoute(path: 'assets', builder: (_, __) => const AssetsBrowserPage()),
                  GoRoute(path: 'tools', builder: (_, __) => const AiToolsPage()),
                  GoRoute(
                    path: 'kb',
                    builder: (_, __) => const KbListPage(),
                    routes: [
                      GoRoute(
                        path: ':kid',
                        builder: (c, s) => KbBrowsePage(kid: s.pathParameters['kid']!, kb: s.extra is KbBase ? s.extra as KbBase : null),
                        routes: [
                          GoRoute(
                            path: 'doc/:did',
                            builder: (c, s) => KbDocPage(
                              kid: s.pathParameters['kid']!,
                              did: s.pathParameters['did']!,
                              doc: s.extra is KbDoc ? s.extra as KbDoc : null,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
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
            const SizedBox(height: 12),
            const Text('正在连接实例…', style: TextStyle(fontSize: 12, color: AppColors.muted)),
          ],
        ),
      ),
    );
  }
}
