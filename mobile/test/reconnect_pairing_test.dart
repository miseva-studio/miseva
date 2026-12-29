import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/core/discovery/discovery_client.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';

class _FakeApi extends ApiClient {
  Object? meError;
  Map<String, dynamic> meData;
  _FakeApi({this.meError, this.meData = const {}}) : super(origin: 'https://old.example', token: 't');

  @override
  Future<Map<String, dynamic>> authMe() async {
    final e = meError;
    if (e != null) throw e;
    return meData;
  }
}

class _OriginApi extends ApiClient {
  final Object? oldError;
  final Map<String, dynamic>? newMe;
  final int? newStatus;
  _OriginApi(String origin, {this.oldError, this.newMe, this.newStatus}) : super(origin: origin, token: 'mva_tok');

  @override
  Future<Map<String, dynamic>> authMe() async {
    if (origin == 'https://new.example') {
      if (newStatus == 401) throw const ApiException(401, 'unauthorized');
      if (newMe != null) return newMe!;
    }
    throw oldError ?? const ApiException(0, '网络连接失败');
  }
}

class _TestController extends AppController {
  final ApiClient Function(AppSession s, {bool probe}) _factory;
  final DiscoveryJsonFetcher? fetcher;
  _TestController(this._factory, {this.fetcher}) {
    if (fetcher != null) discoveryFetcher = fetcher!;
  }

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

Future<void> _seed(MemorySessionStore store, {AppSession? s}) async {
  final v = s ?? _session();
  await store.saveSession(v);
  await store.setActive(v.origin);
}

ProviderContainer _makeContainer(MemorySessionStore store, AppController Function() build) {
  return ProviderContainer(overrides: [
    sessionStoreProvider.overrideWithValue(store),
    appControllerProvider.overrideWith(build),
  ]);
}

void main() {
  group('非 401 连不上绝不删 Token，401 才回扫码', () {
    test('判定规则：网络错误/404/5xx 属于连不上，401 属于鉴权失败', () {
      expect(isInstanceUnreachable(const ApiException(0, 'net')), isTrue);
      expect(isInstanceUnreachable(const ApiException(404, 'Not Found')), isTrue);
      expect(isInstanceUnreachable(const ApiException(503, 'bad gateway')), isTrue);
      expect(isInstanceUnreachable(const ApiException(401, 'unauthorized')), isFalse);
      expect(isInstanceUnreachable(const ApiException(400, 'bad')), isFalse);
    });

    test('更新源站内路径跟随当前实例地址', () {
      expect(resolveManifestUrl('/media/mobile/version.json', 'https://new.example'), 'https://new.example/media/mobile/version.json');
      expect(resolveManifestUrl('https://cdn.example/v.json', 'https://new.example'), 'https://cdn.example/v.json');
      expect(resolveManifestUrl('', 'https://new.example'), '');
    });

    test('启动时旧地址 404（隧道失效）→ 保留 Token 并进入离线重连，绝不回配对页', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final container = _makeContainer(store, () => _TestController((s, {probe = false}) => _OriginApi(s.origin, oldError: const ApiException(404, 'Not Found'), newMe: null)));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 900));
      final st = container.read(appControllerProvider);
      expect(st.booting, isFalse);
      expect(st.session, isNotNull, reason: '404 代表实例换地址/重启，必须保留登录态');
      expect(st.online, isFalse);
      expect(st.session!.token, 'mva_tok');
      expect(await store.loadSessions(), isNotEmpty);
    });

    test('启动时网络超时（status 0）→ 同样保留 Token 后台重连', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final container = _makeContainer(store, () => _TestController((s, {probe = false}) => _OriginApi(s.origin, oldError: const ApiException(0, '网络连接失败'), newMe: null)));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 900));
      final st = container.read(appControllerProvider);
      expect(st.session, isNotNull);
      expect(st.online, isFalse);
      expect((await store.loadSessions()).single.token, 'mva_tok');
    });

    test('启动时 401（令牌被吊销）→ 清除会话并提示重新配对', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final api = _FakeApi(meError: const ApiException(401, '令牌无效'));
      final container = _makeContainer(store, () => _TestController((s, {probe = false}) => api));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      final st = container.read(appControllerProvider);
      expect(st.session, isNull);
      expect(st.notice ?? '', contains('设备令牌已失效'));
      expect(await store.loadSessions(), isEmpty);
    });

    test('运行中连续 10 次心跳 503 → Token 与会话始终保留，恢复后自动上线', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final api = _FakeApi(meData: {'role': 'owner', 'instance_id': 'instA'});
      final container = _makeContainer(store, () => _TestController((s, {probe = false}) => api));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(container.read(appControllerProvider).session, isNotNull);
      api.meError = const ApiException(503, 'Service Unavailable');
      final ctrl = container.read(appControllerProvider.notifier);
      for (var i = 0; i < 10; i++) {
        await ctrl.pingNow();
      }
      var st = container.read(appControllerProvider);
      expect(st.session, isNotNull, reason: '连续 10 次 503 也不删 Token');
      expect(st.online, isFalse);
      expect((await store.loadSessions()).single.token, 'mva_tok');
      api.meError = null;
      await ctrl.pingNow();
      st = container.read(appControllerProvider);
      expect(st.online, isTrue);
      expect(st.reconnectAttempt, 0);
    });
  });

  group('手动换地址与 OSS 自动寻址（保留原 Token）', () {
    test('reconnectWithOrigin：新地址验证 200 且实例一致 → 原子替换 origin、保留 Token', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final container = _makeContainer(store, () => _TestController((s, {probe = false}) => _OriginApi(s.origin,
          oldError: const ApiException(404, 'tunnel gone'),
          newMe: {'instance_id': 'instA', 'role': 'owner', 'name': '测试机'})));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 750));
      final err = await container.read(appControllerProvider.notifier).reconnectWithOrigin('https://new.example/', baseSession: _session());
      expect(err, isNull);
      final st = container.read(appControllerProvider);
      expect(st.online, isTrue);
      expect(st.session?.origin, 'https://new.example');
      expect(st.session?.token, 'mva_tok');
      final saved = await store.loadSessions();
      expect(saved.length, 1);
      expect(saved.single.origin, 'https://new.example');
      expect((await store.activeSession())?.origin, 'https://new.example');
    });

    test('reconnectWithOrigin：新地址返回 401 → 保留原 Token 并报错', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final container = _makeContainer(store, () => _TestController((s, {probe = false}) => _OriginApi(s.origin,
          oldError: const ApiException(0, 'offline'), newStatus: 401)));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 750));
      final err = await container.read(appControllerProvider.notifier).reconnectWithOrigin('https://new.example', baseSession: _session());
      expect(err, isNotNull);
      expect(err, contains('401'));
      expect((await store.loadSessions()).single.origin, 'https://old.example');
      expect((await store.loadSessions()).single.token, 'mva_tok');
    });

    test('reconnectWithOrigin：新地址是另一台实例 → 拒绝换址并保留原会话', () async {
      final store = MemorySessionStore();
      await _seed(store);
      final container = _makeContainer(store, () => _TestController((s, {probe = false}) => _OriginApi(s.origin,
          oldError: const ApiException(0, 'offline'),
          newMe: {'instance_id': 'OTHER_INSTANCE', 'role': 'owner'})));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 750));
      final err = await container.read(appControllerProvider.notifier).reconnectWithOrigin('https://new.example', baseSession: _session());
      expect(err, contains('另一台实例'));
      expect(container.read(appControllerProvider).session?.origin, 'https://old.example');
    });

    test('OSS 自动寻址：验签通过且新地址 200 → 自动切到新 origin 并保留 Token', () async {
      final store = MemorySessionStore();
      const vk = '8c9b6ce38a63b8a1911bd231fea9f0f87811d7bc518b6d798c2c82a257dee980';
      await _seed(store, s: _session().copyWith(
        discoveryOssUrl: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/endpoints/abc.json',
        discoveryVerifyKey: vk,
      ));
      final ts = DateTime.now().millisecondsSinceEpoch ~/ 1000;
      final container = _makeContainer(store, () => _TestController(
        (s, {probe = false}) => _OriginApi(s.origin, oldError: const ApiException(503, 'restarting'), newMe: {'instance_id': 'instA', 'role': 'owner'}),
        fetcher: (url) async => {
          'instance_id': 'instA',
          'origin': 'https://new.example',
          'ts': ts,
          'sig': computeDiscoverySig(vk, 'instA', 'https://new.example', ts),
        },
      ));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 900));
      final st = container.read(appControllerProvider);
      expect(st.online, isTrue);
      expect(st.session?.origin, 'https://new.example');
      expect(st.session?.token, 'mva_tok');
    });

    test('OSS 自动寻址：签名错误 → 忽略伪造地址不切换', () async {
      final store = MemorySessionStore();
      await _seed(store, s: _session().copyWith(
        discoveryOssUrl: 'https://bucket.example/ep.json',
        discoveryVerifyKey: 'vk',
      ));
      final container = _makeContainer(store, () => _TestController(
        (s, {probe = false}) => _OriginApi(s.origin, oldError: const ApiException(503, 'restarting'), newMe: {'instance_id': 'instA', 'role': 'owner'}),
        fetcher: (url) async => {
          'instance_id': 'instA',
          'origin': 'https://new.example',
          'ts': DateTime.now().millisecondsSinceEpoch ~/ 1000,
          'sig': '0000000000000000000000000000000000000000000000000000000000000000',
        },
      ));
      addTearDown(container.dispose);
      container.read(appControllerProvider);
      await Future<void>.delayed(const Duration(milliseconds: 900));
      final ok = await container.read(appControllerProvider.notifier).tryDiscoveryNow();
      expect(ok, isFalse);
      expect(container.read(appControllerProvider).session?.origin, 'https://old.example');
      expect(container.read(appControllerProvider).session?.token, 'mva_tok');
    });
  });
}
