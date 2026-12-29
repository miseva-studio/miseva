import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';

import '../models/models.dart';

/// 拉取 OSS 地址簿 JSON（不带实例 Token，公开静态文件读取，超时 8 秒）。
typedef DiscoveryJsonFetcher = Future<Map<String, dynamic>?> Function(String url);

Future<Map<String, dynamic>?> fetchDiscoveryJson(String url) async {
  try {
    final dio = Dio(BaseOptions(connectTimeout: const Duration(seconds: 8), receiveTimeout: const Duration(seconds: 8)));
    final r = await dio.get<String>(url, options: Options(headers: {'Cache-Control': 'no-cache'}));
    final d = r.data;
    if (d == null || d.isEmpty) return null;
    final j = jsonDecode(d);
    return j is Map ? j.map((k, v) => MapEntry(k.toString(), v)) : null;
  } catch (_) {
    return null;
  }
}

/// 与后端 app/discovery.py 完全一致的 HMAC-SHA256 签名：
/// verifyKey 是 64 位 hex 字符串本身（UTF-8 字节作为 HMAC 密钥），消息为 `instanceId|origin|ts`。
String computeDiscoverySig(String verifyKey, String instanceId, String origin, int ts) {
  final cleanOrigin = origin.replaceAll(RegExp(r'/+$'), '');
  final msg = '$instanceId|$cleanOrigin|$ts';
  final h = Hmac(sha256, utf8.encode(verifyKey)).convert(utf8.encode(msg));
  return h.toString();
}

bool _safeEqual(String a, String b) {
  if (a.length != b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.codeUnitAt(i) ^ b.codeUnitAt(i);
  }
  return diff == 0;
}

/// 验证 OSS 地址簿内容：instance_id 匹配、origin 为合法 https 地址、时间戳合理、HMAC 签名正确。
/// 返回去掉尾斜杠的新 origin；任何一项不符返回 null（绝不使用未验签地址）。
String? verifyDiscoveryOrigin(
  Map<String, dynamic>? j, {
  required String instanceId,
  required String verifyKey,
  int? nowSec,
  int maxAgeSeconds = 45 * 24 * 3600,
}) {
  if (j == null || instanceId.isEmpty || verifyKey.isEmpty) return null;
  final iid = asStr(j['instance_id']);
  if (iid.isEmpty || iid != instanceId) return null;
  final origin = asStr(j['origin']).replaceAll(RegExp(r'/+$'), '');
  if (!RegExp(r'^https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?$').hasMatch(origin)) return null;
  final host = Uri.tryParse(origin)?.host.toLowerCase() ?? '';
  if (host.isEmpty || host == 'localhost' || host.startsWith('127.') || host.startsWith('10.') || host.startsWith('192.168.')) return null;
  final tsVal = j['ts'];
  final ts = tsVal is int ? tsVal : int.tryParse(asStr(tsVal)) ?? 0;
  if (ts <= 0) return null;
  final now = nowSec ?? (DateTime.now().millisecondsSinceEpoch ~/ 1000);
  if (now - ts > maxAgeSeconds || ts - now > 600) return null;
  final sig = asStr(j['sig']).toLowerCase();
  if (sig.length != 64) return null;
  final want = computeDiscoverySig(verifyKey, instanceId, origin, ts);
  return _safeEqual(sig, want) ? origin : null;
}
