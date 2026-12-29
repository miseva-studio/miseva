import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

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

const String kReconnectNotice = '连不上已配对的实例（实例可能已重启或地址已变更），请用桌面端「设置 → 手机连接」的新二维码重新扫码连接。';

/// 把更新源地址解析为可请求的绝对地址：支持 https 绝对地址，或以 / 开头的站内路径（跟随当前实例地址）。
/// 实例重启/换地址后，站内路径会自动指向新地址，无需重新配置更新源。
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

  /// 并发 401 去重：首页/详情页并发多个请求同时 401 时，清理与跳转只执行一次
  bool _handlingUnauthorized = false;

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
    // 旧地址连不上时重试一次（间隔 600ms），仍失败则自动回到首次配对的扫码状态
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        me = await api.authMe();
        break;
      } catch (e) {
        lastErr = e;
        if (!isInstanceUnreachable(e)) break;
        if (attempt == 0) await Future<void>.delayed(const Duration(milliseconds: 600));
      }
    }
    if (me != null) {
      final s2 = s.copyWith(
        role: asStr(me['role'], s.role),
        deviceName: asStr(me['name'], s.deviceName),
        instanceName: asStr(me['instance_name'], s.instanceName),
        scopes: asMap(me['scopes']),
      );
      await _store.saveSession(s2);
      await _store.setActive(s2.origin);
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
      state = AppState(session: null, booting: false, notice: '设备令牌已失效：${lastErr.message}');
    } else if (lastErr != null && isInstanceUnreachable(lastErr)) {
      // 实例重启/换地址：清掉失效会话，路由自动切回配对页（等同首次下载后的扫码连接状态）
      _failCount = 0;
      await _store.removeSession(s.origin);
      state = const AppState(session: null, booting: false, notice: kReconnectNotice);
    } else {
      state = AppState(session: s, booting: false, online: false);
      _scheduleHeartbeat(const Duration(seconds: 2));
    }
  }

  Future<void> activate(AppSession s) async {
    await _store.saveSession(s);
    await _store.setActive(s.origin);
    _failCount = 0;
    String minVer = state.minAppVersion;
    String upUrl = state.appUpdateUrl;
    try {
      final me = await ApiClient(origin: s.origin, token: s.token).authMe();
      minVer = asStr(me['min_app_version'], minVer);
      upUrl = asStr(me['app_update_url'], upUrl);
    } catch (_) {}
    state = state.copyWith(session: s, notice: null, clearNotice: true, online: true, minAppVersion: minVer, appUpdateUrl: upUrl);
    _scheduleHeartbeat(const Duration(seconds: 15));
  }

  Future<void> logout() async {
    final s = state.session;
    if (s != null) {
      try {
        await ApiClient(origin: s.origin, token: s.token).authLogout();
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

  /// 连不上实例（非 401）时自动回到配对页：清掉旧会话，等同首次安装后的扫码连接状态。
  Future<void> _fallbackToPairing() async {
    final s = state.session;
    if (s == null) return;
    _hb?.cancel();
    _failCount = 0;
    await _store.removeSession(s.origin);
    if (state.session?.origin != s.origin) return;
    state = const AppState(session: null, booting: false, notice: kReconnectNotice);
  }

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
    final api = createClient(s);
    try {
      await api.get('/api/health');
      _failCount = 0;
      if (!state.online || state.reconnectAttempt != 0) {
        state = state.copyWith(online: true, reconnectAttempt: 0);
      }
      _scheduleHeartbeat(const Duration(seconds: 15));
    } catch (e) {
      if (e is ApiException && e.isUnauthorized) {
        await _kick(e.message);
        return;
      }
      _failCount++;
      // 运行中连续 3 次连不上（实例关机/重启换地址）也自动回到配对页
      if (isInstanceUnreachable(e) && _failCount >= 3) {
        await _fallbackToPairing();
        return;
      }
      // 退避 2s → 4s → 8s → 15s 封顶
      const seq = [2, 4, 8, 15];
      final sec = seq[(_failCount - 1).clamp(0, seq.length - 1)];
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
