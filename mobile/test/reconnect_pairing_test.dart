import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';

class _FakeApi extends ApiClient {
  Object? meError;
  Object? getError;
  Map<String, dynamic> meData;
  _FakeApi({this.meError, this.meData = const {}}) : super(origin: 'https://old.example', token: 't');

  @override
  Future<Map<String, dynamic>> authMe() async {
    final e = meError;
    if (e != null) throw e;
    return meData;
  }

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    final e = getError;
    if (e != null) throw e;
    return {'ok': true};
  }
}

class _TestController extends AppController {
  final ApiClient Function(AppSession s, {bool probe}) _factory;
  _TestController(this._factory);

  @override
  ApiClient createClient(AppSession s, {bool probe = false}) => _factory(s, probe: probe);
}

AppSession _session() => AppSession(
      origin: 'https://old.example',
      instanceId: 'instA',
      instanceName: '觅映测试实例',
      token: 'mva_tok',
      deviceId: 'dev1',
      role: 'owner',
      deviceName: '测试机',
      platform: 'android',
    );

Future<void> _seed(MemorySessionStore store) async {
  await store.saveSession(_session());
  await store.setActive('https://old.example');
}

void main() {
  group('实例连不上时自动回到配对状态', () {
    test('判定规则：网络错误/404/5xx 算连不上，401/403/400 不算', () {
      expect(isInstanceUnreachable(const ApiException(0, 'net')), isTrue);
      expect(isInstanceUnreachable(const ApiException(404, 'Not Found')), isTrue);
      expect(isInstanceUnreachable(const ApiException(502, 'bad gateway')), isTrue);
      expect(isInstanceUnreachable(const ApiException(503, 'unavailable')), isTrue);
      expect(isInstanceUnreachable(const ApiException(401, 'unauthorized')), isFalse);
      expect(isInstanceUnreachable(const ApiException(400, 'bad')), isFalse);
      expect(isInstanceUnreachable(StateError('other')), isFalse);
    });

    test('更新源站内路径跟随当前实例地址（换地址后自动指向新地址）', () {
      expect(resolveManifestUrl('/media/mobile/version.json', 'https://new.example'),
          'https://new.example/media/mobile/version.json');
      expect(resolveManifestUrl('/media/mobile/version.json', 'https://new.example/'),
          'https://new.example/media/mobile/version.json');
      expect(resolveManifestUrl('https://cdn.example/v.json', 'https://new.example'),
          'https://cdn.example/v.json');
      expect(resolveManifestUrl('', 'https://new.example'), '');
    });

    test('启动时旧地址 404（隧道失效）→ 清理会话并回配对页，带提示', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final api = _FakeApi(meError: const ApiException(404, 'Not Found'));
      final container = ProviderContainer(overrides: [
        sessionStoreProvider.overrideWithValue(store),
        appControllerProvider.overrideWith(() => _TestController((s, {probe = false}) => api)),
      ]);
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 900));
      final st = container.read(appControllerProvider);
      expect(st.booting, isFalse);
      expect(st.session, isNull, reason: '旧地址连不上应清掉会话');
      expect(st.notice, kReconnectNotice);
      expect(await store.loadSessions(), isEmpty, reason: '应回到首次安装后的扫码连接状态');
    });

    test('启动时网络超时（status 0）→ 同样回配对页', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final api = _FakeApi(meError: const ApiException(0, '网络连接失败'));
      final container = ProviderContainer(overrides: [
        sessionStoreProvider.overrideWithValue(store),
        appControllerProvider.overrideWith(() => _TestController((s, {probe = false}) => api)),
      ]);
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 900));
      final st = container.read(appControllerProvider);
      expect(st.session, isNull);
      expect(st.notice, kReconnectNotice);
      expect(await store.loadSessions(), isEmpty);
    });

    test('启动时旧地址可连（200）→ 保留登录并同步新地址的更新源', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final api = _FakeApi(meData: {
        'role': 'owner',
        'name': '测试机',
        'instance_name': '觅映新实例',
        'min_app_version': '1.0.0',
        'app_update_url': 'https://new.example/media/mobile/version.json',
      });
      final container = ProviderContainer(overrides: [
        sessionStoreProvider.overrideWithValue(store),
        appControllerProvider.overrideWith(() => _TestController((s, {probe = false}) => api)),
      ]);
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      final st = container.read(appControllerProvider);
      expect(st.session, isNotNull);
      expect(st.online, isTrue);
      expect(st.appUpdateUrl, 'https://new.example/media/mobile/version.json');
      expect(st.notice, isNull);
    });

    test('启动时 401（实例可达但令牌失效）→ 提示令牌失效而不是地址变更', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final api = _FakeApi(meError: const ApiException(401, '令牌无效'));
      final container = ProviderContainer(overrides: [
        sessionStoreProvider.overrideWithValue(store),
        appControllerProvider.overrideWith(() => _TestController((s, {probe = false}) => api)),
      ]);
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      final st = container.read(appControllerProvider);
      expect(st.session, isNull);
      expect(st.notice ?? '', contains('设备令牌已失效'));
      expect(st.notice, isNot(kReconnectNotice));
    });

    test('运行中连续 3 次心跳连不上 → 自动回配对页', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final api = _FakeApi(meData: {'role': 'owner'});
      final container = ProviderContainer(overrides: [
        sessionStoreProvider.overrideWithValue(store),
        appControllerProvider.overrideWith(() => _TestController((s, {probe = false}) => api)),
      ]);
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(container.read(appControllerProvider).session, isNotNull);
      // 实例关机/隧道失效：后续心跳全部 503
      api.getError = const ApiException(503, 'Service Unavailable');
      final ctrl = container.read(appControllerProvider.notifier);
      await ctrl.pingNow();
      expect(container.read(appControllerProvider).session, isNotNull, reason: '第 1 次失败先显示重连中');
      await ctrl.pingNow();
      expect(container.read(appControllerProvider).session, isNotNull, reason: '第 2 次失败仍重连中');
      await ctrl.pingNow();
      final st = container.read(appControllerProvider);
      expect(st.session, isNull, reason: '连续 3 次连不上应回到配对页');
      expect(st.notice, kReconnectNotice);
      expect(await store.loadSessions(), isEmpty);
    });
  });
}
