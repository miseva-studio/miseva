import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/discovery/discovery_client.dart';
import '../core/media/media_url.dart';
import '../core/models/models.dart';
import '../core/network/api_client.dart';
import '../core/network/events_channel.dart';
import '../core/permissions/permissions.dart';
import '../core/storage/session_store.dart';

class AppState {
  final AppSession? session;
  final bool online;
  final bool booting;
  final int reconnectAttempt;
  final String? notice;

  /// 每次后端返回 402（预算拦截）自增，全局监听后弹「预算已达上限」底部弹窗
  final int paymentTick;

  /// 镜像要求的最低 APP 版本（来自 /api/auth/me 的 min_app_version，空表示无要求）
  final String minAppVersion;

  /// APP 在线更新源（version.json，来自 /api/auth/me 的 app_update_url）
  final String appUpdateUrl;

  const AppState({
    this.session,
    this.online = true,
    this.booting = true,
    this.reconnectAttempt = 0,
    this.notice,
    this.paymentTick = 0,
    this.minAppVersion = '',
    this.appUpdateUrl = '',
  });

  AppState copyWith({
    AppSession? session,
    bool? online,
    bool? booting,
    int? reconnectAttempt,
    String? notice,
    bool clearSession = false,
    bool clearNotice = false,
    int? paymentTick,
    String? minAppVersion,
    String? appUpdateUrl,
  }) =>
      AppState(
        session: clearSession ? null : (session ?? this.session),
        online: online ?? this.online,
        booting: booting ?? this.booting,
        reconnectAttempt: reconnectAttempt ?? this.reconnectAttempt,
        notice: clearNotice ? null : (notice ?? this.notice),
        paymentTick: paymentTick ?? this.paymentTick,
        minAppVersion: minAppVersion ?? this.minAppVersion,
        appUpdateUrl: appUpdateUrl ?? this.appUpdateUrl,
      );
}

/// 判断错误是否属于「连不上实例」：网络失败/超时（status 0）、AutoDL 隧道失效 404、网关/服务 5xx。
/// 401 表示实例可达但令牌失效（走登录失效提示），其他 4xx 表示实例可达。
bool isInstanceUnreachable(Object e) {
  if (e is! ApiException) return false;
  final s = e.status;
  return s == 0 || s == 404 || s >= 500;
}

const String kReconnectNotice = '暂时连不上实例（可能正在重启或公网地址已变），正在后台自动重连，登录已保留；也可点「换地址」手动输入新地址。';

/// 把更新源地址解析为可请求的绝对地址：支持 https 绝对地址，或以 / 开头的站内路径（跟随当前实例地址）。
String resolveManifestUrl(String raw, String origin) {
  final u = raw.trim();
  if (u.isEmpty) return '';
  if (u.startsWith('http://') || u.startsWith('https://')) return u;
  if (u.startsWith('/') && origin.isNotEmpty) {
    return origin.replaceAll(RegExp(r'/+$'), '') + u;
  }
  return u;
}

class AppController extends Notifier<AppState> {
  Timer? _hb;
  int _failCount = 0;
  bool _discovering = false;
  DateTime _lastDiscoveryAt = DateTime.fromMillisecondsSinceEpoch(0);

  /// 并发 401 去重：首页/详情页并发多个请求同时 401 时，清理与跳转只执行一次
  bool _handlingUnauthorized = false;

  /// 可注入的 OSS 静态地址簿拉取函数（测试用）
  DiscoveryJsonFetcher discoveryFetcher = fetchDiscoveryJson;

  SessionStore get _store => ref.read(sessionStoreProvider);

  /// 创建 API 客户端；[probe] 用于启动探测，使用更短超时避免长时间停在启动页。
  /// 测试可覆盖此方法注入假客户端。
  ApiClient createClient(AppSession s, {bool probe = false}) => probe
      ? ApiClient(
          origin: s.origin,
          token: s.token,
          connectTimeout: const Duration(seconds: 5),
          receiveTimeout: const Duration(seconds: 8),
        )
      : ApiClient(origin: s.origin, token: s.token);

  @override
  AppState build() {
    ref.onDispose(() => _hb?.cancel());
    Future.microtask(_boot);
    return const AppState(booting: true);
  }

  /// 从 /api/auth/me 同步角色、名称、实例号与 OSS 自动寻址参数。
  /// 只在服务端确实下发了非空寻址参数时覆盖，避免临时异常把本地已存的钥匙抹掉。
  AppSession _enrichFromMe(AppSession s, Map<String, dynamic> me) {
    String ossUrl = s.discoveryOssUrl;
    String verifyKey = s.discoveryVerifyKey;
    final disc = me['discovery'];
    if (disc is Map) {
      final u = asStr(disc['oss_json_url']).trim();
      final k = asStr(disc['verify_key']).trim();
      if (u.isNotEmpty && k.isNotEmpty) {
        ossUrl = u;
        verifyKey = k;
      }
    } else {
      final u = asStr(me['discovery_oss_url']).trim();
      final k = asStr(me['discovery_verify_key']).trim();
      if (u.isNotEmpty && k.isNotEmpty) {
        ossUrl = u;
        verifyKey = k;
      }
    }
    return s.copyWith(
      role: asStr(me['role'], s.role),
      deviceName: asStr(me['name'], s.deviceName),
      instanceName: asStr(me['instance_name'], s.instanceName),
      instanceId: asStr(me['instance_id'], s.instanceId),
      scopes: asMap(me['scopes']),
      discoveryOssUrl: ossUrl,
      discoveryVerifyKey: verifyKey,
    );
  }

  /// 原子持久化新 origin：先写新会话、再删旧 origin 会话，最后更新当前活跃地址。
  Future<void> _persistOriginSwitch(AppSession oldSession, AppSession newSession) async {
    await _store.saveSession(newSession);
    if (newSession.origin != oldSession.origin) {
      await _store.removeSession(oldSession.origin);
    }
    await _store.setActive(newSession.origin);
  }

  Future<void> _boot() async {
    _hb?.cancel();
    final s = await _store.activeSession();
    if (s == null) {
      state = const AppState(booting: false);
      return;
    }
    final api = createClient(s, probe: true);
    Map<String, dynamic>? me;
    Object? lastErr;
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        me = await api.authMe();
        break;
      } catch (e) {
        lastErr = e;
        // 401 代表令牌失效，无需重试；非 401 统一视为实例暂时连不上，再试一次
        if (e is ApiException && e.isUnauthorized) break;
        if (attempt == 0) await Future<void>.delayed(const Duration(milliseconds: 600));
      }
    }
    if (!ref.mounted) return;
    if (me != null) {
      final s2 = _enrichFromMe(s, me);
      await _store.saveSession(s2);
      await _store.setActive(s2.origin);
      _failCount = 0;
      state = AppState(
        session: s2,
        booting: false,
        online: true,
        minAppVersion: asStr(me['min_app_version']),
        appUpdateUrl: asStr(me['app_update_url']),
      );
      _scheduleHeartbeat(const Duration(seconds: 15));
      return;
    }
    if (lastErr is ApiException && lastErr.isUnauthorized) {
      await _store.removeSession(s.origin);
      if (!ref.mounted) return;
      state = AppState(session: null, booting: false, notice: '设备令牌已失效：${lastErr.message}');
      return;
    }
    if (!ref.mounted) return;
    // 非 401：实例重启/关机/换公网地址。绝不删 Token、绝不清会话，后台自动重连 + OSS 自动寻址。
    _failCount = 0;
    state = AppState(session: s, booting: false, online: false, reconnectAttempt: 1, notice: kReconnectNotice);
    unawaited(_maybeDiscover(force: true));
    _scheduleHeartbeat(const Duration(seconds: 3));
  }

  Future<void> activate(AppSession s) async {
    await _store.saveSession(s);
    await _store.setActive(s.origin);
    _failCount = 0;
    String minVer = state.minAppVersion;
    String upUrl = state.appUpdateUrl;
    AppSession s2 = s;
    try {
      final me = await createClient(s).authMe();
      s2 = _enrichFromMe(s, me);
      minVer = asStr(me['min_app_version'], minVer);
      upUrl = asStr(me['app_update_url'], upUrl);
      await _store.saveSession(s2);
    } catch (_) {}
    state = state.copyWith(session: s2, notice: null, clearNotice: true, online: true, minAppVersion: minVer, appUpdateUrl: upUrl);
    _scheduleHeartbeat(const Duration(seconds: 15));
  }

  Future<void> logout() async {
    final s = state.session;
    if (s != null) {
      try {
        await createClient(s).authLogout();
      } catch (_) {}
      await _store.removeSession(s.origin);
    }
    _hb?.cancel();
    state = const AppState(session: null, booting: false);
  }

  void clearNotice() {
    if (state.notice != null) state = state.copyWith(clearNotice: true);
  }

  /// API 层统一回调：401 清 Token 跳回配对页（幂等，并发只处理一次）；402 触发预算弹窗
  void handleAuth(int status, String detail) {
    if (status == 401) {
      if (_handlingUnauthorized) return;
      if (state.session == null) return;
      _handlingUnauthorized = true;
      _kick('登录已失效：$detail').whenComplete(() => _handlingUnauthorized = false);
    } else if (status == 402) {
      state = state.copyWith(paymentTick: state.paymentTick + 1);
    }
  }

  Future<void> _kick(String reason) async {
    final s = state.session;
    if (s == null) return;
    _hb?.cancel();
    await _store.removeSession(s.origin);
    if (state.session?.origin != s.origin) return;
    state = AppState(session: null, booting: false, notice: reason.isNotEmpty ? reason : '登录已失效，请重新扫码配对');
  }

  /// 手动换地址（保留原 Token）：用原 Token 请求新地址 /api/auth/me，确认同一实例后原子替换 origin。
  /// 返回 null 表示成功，非 null 为可直接展示的中文错误原因（绝不删除 Token）。
  Future<String?> reconnectWithOrigin(String newOrigin, {AppSession? baseSession}) async {
    final old = baseSession ?? state.session;
    if (old == null) return '当前没有可保留的登录凭证，请先扫码配对';
    var clean = newOrigin.trim();
    if (clean.isEmpty) return '请输入新实例地址';
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) clean = 'https://$clean';
    clean = clean.replaceAll(RegExp(r'/+$'), '');
    final uri = Uri.tryParse(clean);
    if (uri == null || uri.host.isEmpty || uri.path != '' || uri.query.isNotEmpty) {
      return '地址格式不正确，请输入形如 https://xxx.westd.seetacloud.com:8443 的根地址';
    }
    try {
      final probeClient = createClient(old.copyWith(origin: clean), probe: true);
      final me = await probeClient.authMe();
      final newInst = asStr(me['instance_id']);
      if (old.instanceId.isNotEmpty && newInst.isNotEmpty && newInst != old.instanceId) {
        return '该地址是另一台实例（编号不一致），为避免串号已停止切换';
      }
      final ns = _enrichFromMe(old.copyWith(origin: clean), me);
      await _persistOriginSwitch(old, ns);
      _failCount = 0;
      state = AppState(
        session: ns,
        booting: false,
        online: true,
        notice: '已连接到新地址（登录已保留）',
        minAppVersion: asStr(me['min_app_version'], state.minAppVersion),
        appUpdateUrl: asStr(me['app_update_url'], state.appUpdateUrl),
      );
      _scheduleHeartbeat(const Duration(seconds: 15));
      return null;
    } on ApiException catch (e) {
      if (e.status == 401) return '新地址可以连通，但原 Token 已不被认可（HTTP 401），请确认是否重装过系统盘；原登录未删除';
      return '新地址验证失败：${e.message}（原登录已保留，可稍后重试）';
    } catch (e) {
      return '新地址暂时连不上：$e（原登录已保留，请检查地址或实例是否开机）';
    }
  }

  /// OSS 自动寻址：拉取实例地址簿 JSON → HMAC 验签 → 原 Token 到新地址验明正身 → 原子切换。
  Future<bool> _maybeDiscover({bool force = false}) async {
    final s = state.session;
    if (s == null || s.discoveryOssUrl.isEmpty || s.discoveryVerifyKey.isEmpty) return false;
    if (_discovering) return false;
    final now = DateTime.now();
    if (!force && now.difference(_lastDiscoveryAt).inSeconds < 20) return false;
    _lastDiscoveryAt = now;
    _discovering = true;
    try {
      final data = await discoveryFetcher(s.discoveryOssUrl);
      if (data == null || state.session?.token != s.token) return false;
      final verified = verifyDiscoveryOrigin(
        data,
        instanceId: s.instanceId,
        verifyKey: s.discoveryVerifyKey,
      );
      if (verified == null || verified == s.origin) return false;
      final candidate = s.copyWith(origin: verified);
      final me = await createClient(candidate, probe: true).authMe();
      final newInst = asStr(me['instance_id']);
      if (newInst.isNotEmpty && s.instanceId.isNotEmpty && newInst != s.instanceId) return false;
      final ns = _enrichFromMe(candidate, me);
      await _persistOriginSwitch(s, ns);
      if (!ref.mounted || state.session?.token != s.token) return false;
      _failCount = 0;
      state = state.copyWith(session: ns, online: true, reconnectAttempt: 0, notice: '已自动切换至实例最新地址', clearNotice: false);
      _scheduleHeartbeat(const Duration(seconds: 15));
      return true;
    } catch (_) {
      return false;
    } finally {
      _discovering = false;
    }
  }

  /// 立即手动触发一次自动寻址（供测试或界面按钮调用）
  Future<bool> tryDiscoveryNow() => _maybeDiscover(force: true);

  void _scheduleHeartbeat(Duration d) {
    _hb?.cancel();
    _hb = Timer(d, _ping);
  }

  Future<void> pingNow() async {
    _hb?.cancel();
    await _ping();
  }

  Future<void> _ping() async {
    final s = state.session;
    if (s == null) return;
    final api = createClient(s, probe: true);
    try {
      final me = await api.authMe();
      _failCount = 0;
      final ns = _enrichFromMe(s, me);
      final changed = ns.role != s.role || ns.discoveryOssUrl != s.discoveryOssUrl || ns.discoveryVerifyKey != s.discoveryVerifyKey || ns.scopes.length != s.scopes.length;
      if (changed) {
        await _store.saveSession(ns);
        await _store.setActive(ns.origin);
      }
      if (!ref.mounted) return;
      state = state.copyWith(session: ns, online: true, reconnectAttempt: 0, minAppVersion: asStr(me['min_app_version'], state.minAppVersion), appUpdateUrl: asStr(me['app_update_url'], state.appUpdateUrl));
      _scheduleHeartbeat(const Duration(seconds: 15));
    } catch (e) {
      if (e is ApiException && e.isUnauthorized) {
        await _kick(e.message);
        return;
      }
      _failCount++;
      // 非 401 绝不回配对页；连续 2 次失败尝试 OSS 自动寻址（内部有 20s 节流）
      if (_failCount >= 2) {
        unawaited(_maybeDiscover());
      }
      const seq = [2, 4, 8, 15, 30];
      final sec = seq[(_failCount - 1).clamp(0, seq.length - 1)];
      if (!ref.mounted) return;
      state = state.copyWith(online: false, reconnectAttempt: _failCount);
      _scheduleHeartbeat(Duration(seconds: sec));
    }
  }
}

final sessionStoreProvider = Provider<SessionStore>((ref) => SecureSessionStore());

final appControllerProvider = NotifierProvider<AppController, AppState>(AppController.new);

final apiProvider = Provider<ApiClient?>((ref) {
  final s = ref.watch(appControllerProvider.select((v) => v.session));
  if (s == null) return null;
  return ApiClient(
    origin: s.origin,
    token: s.token,
    onAuthOrPayment: (status, detail) => ref.read(appControllerProvider.notifier).handleAuth(status, detail),
  );
});

final mediaProvider = Provider<MediaUrlResolver?>((ref) {
  final s = ref.watch(appControllerProvider.select((v) => v.session));
  if (s == null) return null;
  return MediaUrlResolver(origin: s.origin, token: s.token);
});

final permissionsProvider = Provider<Permissions>((ref) {
  final s = ref.watch(appControllerProvider.select((v) => v.session));
  return Permissions(s?.role ?? Permissions.viewer, s?.scopes ?? const {});
});

/// 当前实例共享的 `/api/events` 事件通道（同一实例只保留一条活跃底层订阅）。
/// 切换实例 / 退出登录时旧通道自动 dispose 关闭。
final eventsChannelProvider = Provider<EventsChannel?>((ref) {
  final s = ref.watch(appControllerProvider.select((v) => v.session));
  if (s == null) return null;
  final ch = EventsChannel(ApiClient(origin: s.origin, token: s.token));
  ref.onDispose(ch.dispose);
  return ch;
});
