import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/app/theme.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/network/events_channel.dart';
import 'package:miseva_mobile/core/network/sse.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';
import 'package:miseva_mobile/features/me/providers_page.dart';
import 'package:miseva_mobile/features/shared/widgets.dart';

class _CountingStore extends MemorySessionStore {
  int removed = 0;
  @override
  Future<void> removeSession(String origin) {
    removed++;
    return super.removeSession(origin);
  }
}

class _FixedAppController extends AppController {
  final AppState _initial;
  _FixedAppController(this._initial);

  @override
  AppState build() => _initial;
}

AppSession _session(String origin, String instanceId) => AppSession(
      origin: origin,
      instanceId: instanceId,
      instanceName: '觅映测试实例',
      token: 'mva_tok',
      deviceId: 'dev1',
      role: 'owner',
      deviceName: '测试机',
      platform: 'android',
    );

class _FakeSseApi extends ApiClient {
  _FakeSseApi() : super(origin: 'https://example.test', token: 't');
  int listenCount = 0;
  final List<StreamController<SseEvent>> ctrls = [];
  Completer<List<Map<String, dynamic>>>? providersCompleter;

  @override
  Stream<SseEvent> eventsStream() {
    listenCount++;
    final c = StreamController<SseEvent>();
    ctrls.add(c);
    return c.stream;
  }

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    if (path == '/api/providers') {
      final c = providersCompleter;
      if (c != null) return c.future;
      return <Map<String, dynamic>>[];
    }
    return <String, dynamic>{};
  }
}

void main() {
  group('并发 401 去重（幂等锁）', () {
    test('6 个并发 401 只清理会话一次，只跳回一次登录失效状态', () async {
      final store = _CountingStore();
      final initial = AppState(session: _session('https://a.example', 'instA'), booting: false, online: true);
      final container = ProviderContainer(overrides: [
        sessionStoreProvider.overrideWithValue(store),
        appControllerProvider.overrideWith(() => _FixedAppController(initial)),
      ]);
      addTearDown(container.dispose);
      final ctrl = container.read(appControllerProvider.notifier);
      // 首页/详情页并发 6 个请求同时 401
      for (var i = 0; i < 6; i++) {
        ctrl.handleAuth(401, '设备令牌无效或已吊销，请重新配对');
      }
      await Future<void>.delayed(const Duration(milliseconds: 20));
      final st = container.read(appControllerProvider);
      expect(st.session, isNull, reason: '401 后应清空 session');
      expect(st.notice ?? '', contains('登录已失效'));
      expect(store.removed, 1, reason: '并发 401 只能清理会话一次');
      // 已退出后再次 401 不得重复清理
      ctrl.handleAuth(401, 'again');
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(store.removed, 1);
    });

    test('402 仍只递增 paymentTick，不影响会话', () async {
      final store = _CountingStore();
      final initial = AppState(session: _session('https://a.example', 'instA'), booting: false, online: true);
      final container = ProviderContainer(overrides: [
        sessionStoreProvider.overrideWithValue(store),
        appControllerProvider.overrideWith(() => _FixedAppController(initial)),
      ]);
      addTearDown(container.dispose);
      final ctrl = container.read(appControllerProvider.notifier);
      ctrl.handleAuth(402, '预算已达上限');
      ctrl.handleAuth(402, '预算已达上限');
      expect(container.read(appControllerProvider).paymentTick, 2);
      expect(container.read(appControllerProvider).session, isNotNull);
      expect(store.removed, 0);
    });
  });

  group('多实例缓存隔离', () {
    test('不同实例相同相对路径生成不同图片缓存 key', () {
      final a = authImageCacheKey('https://inst-a.example', 'https://inst-a.example/media/x.png');
      final b = authImageCacheKey('https://inst-b.example', 'https://inst-b.example/media/x.png');
      expect(a, isNot(b));
      // 同一实例稳定
      expect(authImageCacheKey('instA', '/media/x.png'), authImageCacheKey('instA', '/media/x.png'));
      // 空实例回退 default，不产生空 key
      expect(authImageCacheKey('', '/media/x.png'), startsWith('default|'));
    });
  });

  group('SSE 单例订阅与重连', () {
    test('多页面共享同一实例只 listen 一次；全部释放后才断开；反复 pause/resume 不泄漏', () async {
      final api = _FakeSseApi();
      final ch = EventsChannel(api);
      final s1 = ch.subscribe().listen((_) {});
      final s2 = ch.subscribe().listen((_) {});
      expect(api.listenCount, 1, reason: '首页+任务中心同时订阅也只能有 1 条底层 SSE');
      expect(ch.refCount, 2);
      expect(ch.active, true);

      // 页面 A 销毁（如切走）——页面 B 仍在，底层连接保持
      await s1.cancel();
      ch.release();
      expect(ch.active, true);
      expect(api.listenCount, 1);
      expect(ch.refCount, 1);

      // 页面 B 也销毁 → 底层断开
      await s2.cancel();
      ch.release();
      expect(ch.active, false);
      expect(ch.refCount, 0);

      // 多次 pause(>30s 断开) / resume 重进页面：每次最多 1 条，不叠加
      for (var i = 0; i < 4; i++) {
        final sub = ch.subscribe().listen((_) {});
        expect(api.listenCount, i + 2, reason: '第 ${i + 1} 次重连只新增 1 条底层订阅');
        expect(ch.refCount, 1);
        // 同一轮内再“重进页面”重复 subscribe，不应再新增底层连接
        final extra = ch.subscribe().listen((_) {});
        expect(api.listenCount, i + 2);
        expect(ch.refCount, 2);
        await sub.cancel();
        ch.release();
        await extra.cancel();
        ch.release();
        expect(ch.active, false);
      }
      expect(ch.refCount, 0);
      ch.dispose();
      for (final c in api.ctrls) {
        if (!c.isClosed) await c.close();
      }
    });

    test('dispose 强制关闭底层订阅', () async {
      final api = _FakeSseApi();
      final ch = EventsChannel(api);
      ch.subscribe();
      expect(api.listenCount, 1);
      ch.dispose();
      expect(ch.active, false);
      expect(ch.refCount, 0);
      for (final c in api.ctrls) {
        if (!c.isClosed) await c.close();
      }
    });
  });

  group('表单防连点', () {
    testWidgets('服务商保存按钮连点两次，只提交一次', (tester) async {
      var count = 0;
      final done = Completer<void>();
      await tester.pumpWidget(ProviderScope(
        child: MaterialApp(
          theme: AppTheme.dark(),
          home: Scaffold(
            body: SingleChildScrollView(
              child: ProviderForm(
                existing: const {
                  'id': 'p1',
                  'name': 'DeepSeek',
                  'kind': 'llm',
                  'base_url': 'https://api.deepseek.com/v1',
                  'api_key': 'sk-***1234',
                  'models': ['deepseek-chat'],
                  'enabled': 1,
                },
                canEdit: true,
                onSubmit: (payload, {required String apiKeyInput}) async {
                  count++;
                  await done.future;
                },
              ),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('保存修改'));
      await tester.tap(find.text('保存修改'));
      await tester.tap(find.text('保存修改'), warnIfMissed: false);
      await tester.pump();
      expect(count, 1, reason: '提交中按钮必须禁用，连点只能发 1 次请求');
      done.complete();
      await tester.pumpAndSettle();
    });
  });

  group('异步返回时页面已销毁（setState after dispose）', () {
    testWidgets('请求未完成就返回上一页，随后响应到达不抛异常', (tester) async {
      final fake = _FakeSseApi();
      final completer = Completer<List<Map<String, dynamic>>>();
      fake.providersCompleter = completer;
      await tester.pumpWidget(ProviderScope(
        overrides: [apiProvider.overrideWithValue(fake)],
        child: MaterialApp(
          theme: AppTheme.dark(),
          home: Builder(
            builder: (ctx) => Scaffold(
              body: Center(
                child: ElevatedButton(
                  onPressed: () => Navigator.of(ctx).push(MaterialPageRoute(builder: (_) => const ProvidersPage())),
                  child: const Text('打开服务商页'),
                ),
              ),
            ),
          ),
        ),
      ));
      await tester.tap(find.text('打开服务商页'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));
      expect(find.byType(ProvidersPage), findsOneWidget);
      // 请求还在飞：立刻返回上一页
      await tester.pageBack();
      for (var i = 0; i < 8; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(find.byType(ProvidersPage), findsNothing);
      // 迟到的响应到达
      completer.complete([
        {'id': 'p1', 'name': '迟到的服务商', 'kind': 'llm', 'base_url': 'https://x', 'models': [], 'enabled': 1},
      ]);
      await tester.pump(const Duration(milliseconds: 100));
      expect(tester.takeException(), isNull);
    });

    testWidgets('AuthImage 空 URL 安全占位，不抛异常', (tester) async {
      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: AuthImage(url: '', width: 80, height: 80, memCacheWidth: 300, tapToRetry: true))));
      await tester.pump();
      expect(tester.takeException(), isNull);
    });
  });
}
