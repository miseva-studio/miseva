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

class AppController extends Notifier<AppState> {
  Timer? _hb;
  int _failCount = 0;

  /// 并发 401 去重：首页/详情页并发多个请求同时 401 时，清理与跳转只执行一次
  bool _handlingUnauthorized = false;

  SessionStore get _store => ref.read(sessionStoreProvider);

  @override
  AppState build() {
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
    final api = ApiClient(origin: s.origin, token: s.token);
    try {
      final me = await api.authMe();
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
    } catch (e) {
      if (e is ApiException && e.isUnauthorized) {
        await _store.removeSession(s.origin);
        state = AppState(session: null, booting: false, notice: '设备令牌已失效：${e.message}');
      } else {
        state = AppState(session: s, booting: false, online: false);
        _scheduleHeartbeat(const Duration(seconds: 2));
      }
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
    final api = ApiClient(origin: s.origin, token: s.token);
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
