import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../models/models.dart';

/// 多实例会话存储（Token 只进安全存储：Android Keystore / iOS Keychain，不放 SharedPreferences）。
abstract class SessionStore {
  Future<List<AppSession>> loadSessions();
  Future<AppSession?> activeSession();
  Future<void> saveSession(AppSession s);
  Future<void> removeSession(String origin);
  Future<void> setActive(String origin);
}

class SecureSessionStore implements SessionStore {
  static const String _kSessions = 'miseva_sessions_v1';
  static const String _kActive = 'miseva_active_origin';
  final FlutterSecureStorage _s;

  SecureSessionStore([FlutterSecureStorage? s]) : _s = s ?? const FlutterSecureStorage();

  @override
  Future<List<AppSession>> loadSessions() async {
    try {
      final raw = await _s.read(key: _kSessions);
      if (raw == null || raw.isEmpty) return [];
      final j = jsonDecode(raw);
      if (j is! List) return [];
      return j.whereType<Map>().map((e) => AppSession.fromJson(e.map((k, v) => MapEntry(k.toString(), v)))).toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> _write(List<AppSession> list) async {
    await _s.write(key: _kSessions, value: jsonEncode(list.map((e) => e.toJson()).toList()));
  }

  @override
  Future<AppSession?> activeSession() async {
    final list = await loadSessions();
    if (list.isEmpty) return null;
    String origin = '';
    try {
      origin = await _s.read(key: _kActive) ?? '';
    } catch (_) {}
    for (final s in list) {
      if (s.origin == origin) return s;
    }
    return list.first;
  }

  @override
  Future<void> saveSession(AppSession s) async {
    final list = await loadSessions();
    final idx = list.indexWhere((e) => e.origin == s.origin);
    if (idx >= 0) {
      list[idx] = s;
    } else {
      list.add(s);
    }
    await _write(list);
  }

  @override
  Future<void> removeSession(String origin) async {
    final list = await loadSessions();
    list.removeWhere((e) => e.origin == origin);
    await _write(list);
    try {
      final cur = await _s.read(key: _kActive);
      if (cur == origin) await _s.delete(key: _kActive);
    } catch (_) {}
  }

  @override
  Future<void> setActive(String origin) async {
    await _s.write(key: _kActive, value: origin);
  }
}

/// 测试 / 预览用内存实现
class MemorySessionStore implements SessionStore {
  final List<AppSession> _list = [];
  String _active = '';

  @override
  Future<List<AppSession>> loadSessions() async => List.of(_list);

  @override
  Future<AppSession?> activeSession() async {
    if (_list.isEmpty) return null;
    for (final s in _list) {
      if (s.origin == _active) return s;
    }
    return _list.first;
  }

  @override
  Future<void> saveSession(AppSession s) async {
    final i = _list.indexWhere((e) => e.origin == s.origin);
    if (i >= 0) {
      _list[i] = s;
    } else {
      _list.add(s);
    }
  }

  @override
  Future<void> removeSession(String origin) async {
    _list.removeWhere((e) => e.origin == origin);
    if (_active == origin) _active = '';
  }

  @override
  Future<void> setActive(String origin) async {
    _active = origin;
  }
}
