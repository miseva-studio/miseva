import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/app/theme.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/permissions/permissions.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';
import 'package:miseva_mobile/features/me/me_page.dart';

class _FakeAppController extends AppController {
  final AppState _initial;
  _FakeAppController(this._initial);

  @override
  AppState build() => _initial;
}

AppSession _session(String role, {String platform = 'android'}) => AppSession(
      origin: 'https://instance.example.com',
      instanceId: 'inst1',
      instanceName: '觅映测试实例',
      token: 'mva_tok',
      deviceId: 'dev1',
      role: role,
      deviceName: '测试机',
      platform: platform,
    );

Future<void> _pumpMe(WidgetTester tester, String role) async {
  // 调大视口，确保「运维与设置」区块也在首屏内完成构建
  tester.view.physicalSize = const Size(1200, 3600);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(() {
    tester.view.resetPhysicalSize();
    tester.view.resetDevicePixelRatio();
  });
  await tester.pumpWidget(ProviderScope(
    overrides: [
      sessionStoreProvider.overrideWithValue(MemorySessionStore()),
      appControllerProvider.overrideWith(() => _FakeAppController(AppState(session: _session(role), booting: false, online: true))),
    ],
    child: MaterialApp(theme: AppTheme.dark(), home: const MePage()),
  ));
  await tester.pumpAndSettle();
}

void main() {
  group('Permissions 矩阵', () {
    test('owner 全部允许', () {
      const p = Permissions('owner');
      expect(p.isOwner, isTrue);
      expect(p.canWrite, isTrue);
      expect(p.canChat, isTrue);
      expect(p.canManageSettings, isTrue);
      expect(p.canManageProviders, isTrue);
      expect(p.canRestart, isTrue);
      expect(p.canBackup, isTrue);
      expect(p.canClearTasks, isTrue);
      expect(p.canManageDevices, isTrue);
      expect(p.canDeleteProject, isTrue);
      expect(p.canCancelTasks, isTrue);
    });

    test('operator 可写可对话，但设置 / 服务商 / 重启 / 清理 / 删项目全部禁止', () {
      const p = Permissions('operator');
      expect(p.canWrite, isTrue);
      expect(p.canChat, isTrue);
      expect(p.canCancelTasks, isTrue);
      expect(p.canToggleDispatch, isTrue);
      expect(p.canManageSettings, isFalse);
      expect(p.canManageProviders, isFalse);
      expect(p.canRestart, isFalse);
      expect(p.canBackup, isFalse);
      expect(p.canClearTasks, isFalse);
      expect(p.canManageDevices, isFalse);
      expect(p.canDeleteProject, isFalse);
      expect(p.canManageDispatchRules, isFalse);
    });

    test('viewer 只读 + 审片；默认禁对话，scopes.chat 开启后可对话', () {
      const p = Permissions('viewer');
      expect(p.canWrite, isFalse);
      expect(p.canChat, isFalse);
      expect(p.canReview, isTrue);
      expect(p.canAdopt, isFalse);
      expect(p.canCancelTasks, isFalse);
      expect(p.canToggleDispatch, isFalse);
      expect(p.canManageSettings, isFalse);
      const p2 = Permissions('viewer', {'chat': true});
      expect(p2.canChat, isTrue);
      expect(p2.canWrite, isFalse);
    });
  });

  group('我的页：服务商设置与重启入口按角色隐藏 / 禁用', () {
    testWidgets('operator：服务商设置与重启入口被禁用并标注无权', (tester) async {
      await _pumpMe(tester, 'operator');
      expect(find.text('模型服务商与接口设置'), findsOneWidget);
      expect(find.textContaining('无权修改'), findsOneWidget);
      expect(find.text('系统重启 / 高危运维'), findsOneWidget);
      expect(find.textContaining('无权执行'), findsOneWidget);
      // 已连接设备入口也被禁用
      expect(find.textContaining('仅机主可管理设备'), findsOneWidget);
      // 点击被禁用的服务商入口不会触发任何操作（无 SnackBar）
      await tester.tap(find.text('模型服务商与接口设置'));
      await tester.pump(const Duration(milliseconds: 200));
      expect(find.byType(SnackBar), findsNothing);
    });

    testWidgets('viewer：服务商设置与重启入口同样被禁用', (tester) async {
      await _pumpMe(tester, 'viewer');
      expect(find.textContaining('无权修改'), findsOneWidget);
      expect(find.textContaining('无权执行'), findsOneWidget);
      // viewer 看到的角色标签是「查看者」
      expect(find.text('查看者'), findsAtLeastNWidgets(1));
    });

    testWidgets('owner：服务商设置与重启入口可用（不再显示无权）', (tester) async {
      await _pumpMe(tester, 'owner');
      expect(find.textContaining('无权修改'), findsNothing);
      expect(find.textContaining('无权执行'), findsNothing);
      expect(find.text('机主'), findsAtLeastNWidgets(1));
      await tester.tap(find.text('系统重启 / 高危运维'));
      await tester.pump(const Duration(milliseconds: 200));
      expect(find.byType(SnackBar), findsOneWidget);
    });
  });
}
