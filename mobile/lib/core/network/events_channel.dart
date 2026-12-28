import 'dart:async';

import 'sse.dart';
import 'api_client.dart';

/// 实例 `/api/events` 共享事件通道：同一实例任何时候最多只存在一条底层 SSE 订阅。
///
/// - 多个页面（首页、任务中心等）通过 [subscribe] 共享同一条广播流；
/// - 所有订阅者 [release] 后才真正取消底层连接；
/// - 页面 pause/重进时反复 subscribe/release 不会叠加出多条并发流。
class EventsChannel {
  final ApiClient api;
  EventsChannel(this.api);

  StreamController<SseEvent>? _ctrl;
  StreamSubscription<SseEvent>? _sub;
  int _refs = 0;
  int _listenCount = 0;

  /// 底层真实 `eventsStream()` listen 次数（测试用）。
  int get listenCount => _listenCount;

  /// 当前是否有一条活跃的底层订阅。
  bool get active => _sub != null;

  /// 当前共享订阅的页面数（测试用）。
  int get refCount => _refs;

  Stream<SseEvent> subscribe() {
    _ctrl ??= StreamController<SseEvent>.broadcast();
    _refs++;
    _ensureConnected();
    return _ctrl!.stream;
  }

  void _ensureConnected() {
    if (_sub != null) return;
    _listenCount++;
    _sub = api.eventsStream().listen(
      (ev) {
        final c = _ctrl;
        if (c != null && !c.isClosed) c.add(ev);
      },
      onError: (Object e, StackTrace st) {
        final c = _ctrl;
        if (c != null && !c.isClosed) c.addError(e, st);
        _sub = null;
      },
      onDone: () {
        _sub = null;
      },
      cancelOnError: true,
    );
  }

  void release() {
    if (_refs > 0) _refs--;
    if (_refs <= 0) {
      _refs = 0;
      _close();
    }
  }

  void _close() {
    final s = _sub;
    _sub = null;
    try {
      s?.cancel();
    } catch (_) {}
    final c = _ctrl;
    _ctrl = null;
    try {
      c?.close();
    } catch (_) {}
  }

  /// 页面/会话销毁时调用：强制断开。
  void dispose() {
    _refs = 0;
    _close();
  }
}
