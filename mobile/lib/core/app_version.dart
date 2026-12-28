/// APP 版本比较与在线更新清单解析（纯函数，便于单元测试）。

/// 解析版本号为数字段（忽略 `+build` / `-pre` 后缀），缺位补 0。
List<int> versionParts(String v) {
  var s = v.trim();
  if (s.startsWith('v') || s.startsWith('V')) s = s.substring(1);
  if (s.contains('+')) s = s.split('+').first;
  if (s.contains('-')) s = s.split('-').first;
  final out = <int>[];
  for (final seg in s.split('.')) {
    final m = RegExp(r'\d+').firstMatch(seg);
    out.add(m == null ? 0 : int.parse(m.group(0)!));
  }
  while (out.length < 3) {
    out.add(0);
  }
  return out;
}

/// 比较两个版本号：a > b 返回 1，相等 0，a < b 返回 -1。
/// 支持 `1.10.0 > 1.9.0`，忽略 build 号与预发布后缀（如 `1.0.0+3`、`1.2.0-beta.1`）。
int compareVersions(String a, String b) {
  final pa = versionParts(a);
  final pb = versionParts(b);
  final n = pa.length > pb.length ? pa.length : pb.length;
  for (var i = 0; i < n; i++) {
    final x = i < pa.length ? pa[i] : 0;
    final y = i < pb.length ? pb[i] : 0;
    if (x != y) return x > y ? 1 : -1;
  }
  return 0;
}

/// 当前 APP 版本是否低于要求的最低兼容版本。
bool isBelowMinVersion(String current, String minVersion) {
  final m = minVersion.trim();
  if (m.isEmpty || m == '0.0.0' || m == '0') return false;
  return compareVersions(current, m) < 0;
}

/// `version.json` 在线更新清单（字段全部宽容解析，缺字段给默认值）。
class AppUpdateManifest {
  final String versionName;
  final int versionCode;
  final String apkUrl;
  final String releaseNotes;
  final String minAppVersion;
  final String iosUrl;
  final int apkSize;
  final String sha256;

  const AppUpdateManifest({
    this.versionName = '',
    this.versionCode = 0,
    this.apkUrl = '',
    this.releaseNotes = '',
    this.minAppVersion = '0.0.0',
    this.iosUrl = '',
    this.apkSize = 0,
    this.sha256 = '',
  });

  /// 解析清单 JSON。[manifestUrl] 用于把相对 `apkUrl` / `iosUrl` 解析为绝对地址。
  static AppUpdateManifest parse(dynamic raw, {String manifestUrl = ''}) {
    final m = raw is Map ? raw : const {};
    String pick(List<String> keys) {
      for (final k in keys) {
        final v = m[k];
        if (v != null && v.toString().trim().isNotEmpty) return v.toString().trim();
      }
      return '';
    }

    int pickInt(List<String> keys) {
      for (final k in keys) {
        final v = m[k];
        if (v is num) return v.toInt();
        final p = int.tryParse(v?.toString() ?? '');
        if (p != null) return p;
      }
      return 0;
    }

    String resolve(String u) {
      if (u.isEmpty) return '';
      final uri = Uri.tryParse(u);
      if (uri != null && uri.hasScheme) return u;
      final base = Uri.tryParse(manifestUrl);
      if (base == null) return u;
      try {
        return base.resolve(u).toString();
      } catch (_) {
        return u;
      }
    }

    final apk = resolve(pick(['apkUrl', 'apk_url', 'url', 'androidUrl']));
    final ios = resolve(pick(['iosUrl', 'ios_url']));
    final mv = pick(['minAppVersion', 'min_app_version']);
    return AppUpdateManifest(
      versionName: pick(['versionName', 'version_name', 'version']),
      versionCode: pickInt(['versionCode', 'version_code', 'buildNumber']),
      apkUrl: apk,
      releaseNotes: pick(['releaseNotes', 'release_notes', 'notes', 'changelog']),
      minAppVersion: mv.isEmpty ? '0.0.0' : mv,
      iosUrl: ios,
      apkSize: pickInt(['apkSize', 'apk_size', 'size']),
      sha256: pick(['sha256', 'sha256sum']).toLowerCase(),
    );
  }

  bool hasUpdateFor(String currentVersionName, int currentVersionCode) {
    if (versionName.isEmpty) return false;
    final cmp = compareVersions(versionName, currentVersionName);
    if (cmp > 0) return true;
    if (cmp < 0) return false;
    return versionCode > currentVersionCode;
  }

  bool get hasApk => apkUrl.isNotEmpty;
}
