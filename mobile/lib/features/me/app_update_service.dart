import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart' as crypto;
import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

import '../../core/app_version.dart';
import '../../core/network/file_download.dart';
import '../../core/network/p4_api.dart';

/// 当前 APP 版本信息（versionName + build number）。
class AppVer {
  final String versionName;
  final int buildNumber;
  const AppVer(this.versionName, this.buildNumber);
}

/// Android 原生安装通道（MethodChannel，不依赖 WebView）：
/// - installApk(path)：ACTION_VIEW + FileProvider 拉起系统安装器
/// - canInstall()：是否已允许「安装未知应用」
/// - openInstallSettings()：跳转系统「允许安装未知应用」设置页
class InstallChannel {
  static const MethodChannel _ch = MethodChannel('miseva/install');

  static bool get supported => Platform.isAndroid;

  static Future<bool> canInstall() async {
    if (!supported) return false;
    try {
      final r = await _ch.invokeMethod<bool>('canInstall');
      return r == true;
    } catch (_) {
      return true;
    }
  }

  static Future<void> openInstallSettings() async {
    if (!supported) return;
    try {
      await _ch.invokeMethod('openInstallSettings');
    } catch (_) {}
  }

  static Future<void> installApk(String path) async {
    await _ch.invokeMethod('installApk', {'path': path});
  }
}

/// APP 在线更新服务：拉取 version.json、流式下载 APK（进度/取消）、校验大小与 sha256、
/// 记录「每日最多自动提示一次」。
class AppUpdateService {
  static const _storage = FlutterSecureStorage();
  static const _kPromptKey = 'app_update_last_prompt';

  /// 拉取并解析 `version.json`；失败抛异常。
  static Future<AppUpdateManifest> fetchManifest(String url) async {
    final raw = await fetchUpdateManifest(url);
    return AppUpdateManifest.parse(raw, manifestUrl: url);
  }

  /// 下载 APK 到外部缓存目录（失败抛异常，取消抛 DioException cancel）。
  static Future<File> downloadApk({
    required String url,
    required String fileName,
    required CancelToken cancelToken,
    void Function(int received, int total)? onProgress,
  }) async {
    Directory? dir;
    try {
      final dirs = await getExternalCacheDirectories();
      if (dirs != null && dirs.isNotEmpty) dir = dirs.first;
    } catch (_) {}
    dir ??= await getTemporaryDirectory();
    final sub = Directory('${dir.path}/apk');
    if (!await sub.exists()) await sub.create(recursive: true);
    final safe = safeFileName(fileName.isEmpty ? 'miseva-update.apk' : fileName);
    final file = await downloadToFile(
      url: url,
      savePath: '${sub.path}/$safe',
      cancelToken: cancelToken,
      onProgress: onProgress,
    );
    return file;
  }

  /// 校验下载结果：大小 > 0；manifest 给了 sha256 时必须匹配。
  static Future<String> verifyApk(File file, AppUpdateManifest manifest) async {
    final len = await file.length();
    if (len <= 0) return '下载的文件为空，请重试';
    if (manifest.apkSize > 0 && len != manifest.apkSize) {
      return '文件大小不一致（期望 ${manifest.apkSize}，实际 $len），已拒绝安装';
    }
    if (manifest.sha256.isNotEmpty) {
      final bytes = await file.readAsBytes();
      final digest = crypto.sha256.convert(bytes).toString();
      if (digest.toLowerCase() != manifest.sha256.toLowerCase()) {
        return 'sha256 校验失败，文件可能已损坏，已拒绝安装';
      }
    }
    return '';
  }

  /// 今天是否已经自动提示过该版本（一天内最多自动弹一次）。
  static Future<bool> promptedToday(String version) async {
    try {
      final raw = await _storage.read(key: _kPromptKey);
      if (raw == null || raw.isEmpty) return false;
      final j = jsonDecode(raw);
      if (j is! Map) return false;
      final d = DateTime.now();
      final today = '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
      return j['date'] == today && j['version'] == version;
    } catch (_) {
      return false;
    }
  }

  static Future<void> markPrompted(String version) async {
    try {
      final d = DateTime.now();
      final today = '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
      await _storage.write(key: _kPromptKey, value: jsonEncode({'date': today, 'version': version}));
    } catch (_) {}
  }
}
