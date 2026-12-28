import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/core/app_version.dart';

void main() {
  group('compareVersions', () {
    test('数字分段比较：1.10.0 > 1.9.0', () {
      expect(compareVersions('1.10.0', '1.9.0'), 1);
      expect(compareVersions('1.9.0', '1.10.0'), -1);
      expect(compareVersions('1.2.0', '1.2.0'), 0);
    });

    test('忽略 build 号与预发布后缀', () {
      expect(compareVersions('1.0.0+3', '1.0.0'), 0);
      expect(compareVersions('1.2.0-beta.1', '1.2.0'), 0);
      expect(compareVersions('v1.2.3', '1.2.3'), 0);
      expect(compareVersions('1.2.1', '1.2.0+99'), 1);
    });

    test('缺位按 0 补齐', () {
      expect(compareVersions('1.0', '1.0.0'), 0);
      expect(compareVersions('1', '1.0.1'), -1);
      expect(compareVersions('2', '1.9.9'), 1);
    });

    test('isBelowMinVersion', () {
      expect(isBelowMinVersion('1.0.0', '0.0.0'), false);
      expect(isBelowMinVersion('1.0.0', '1.1.0'), true);
      expect(isBelowMinVersion('1.2.0', '1.1.9'), false);
      expect(isBelowMinVersion('1.0.0', ''), false);
      expect(isBelowMinVersion('1.10.0', '1.9.0'), false);
    });
  });

  group('AppUpdateManifest.parse', () {
    test('完整字段解析 + 相对 apkUrl 解析为绝对地址', () {
      final m = AppUpdateManifest.parse({
        'versionName': '1.2.0',
        'versionCode': 3,
        'apkUrl': 'miseva-1.2.0.apk',
        'releaseNotes': '1. 修复\n2. 新增',
        'minAppVersion': '1.0.0',
        'apkSize': 123456,
        'sha256': 'ABCDEF',
      }, manifestUrl: 'https://cdn.example.com/app/version.json');
      expect(m.versionName, '1.2.0');
      expect(m.versionCode, 3);
      expect(m.apkUrl, 'https://cdn.example.com/app/miseva-1.2.0.apk');
      expect(m.minAppVersion, '1.0.0');
      expect(m.apkSize, 123456);
      expect(m.sha256, 'abcdef');
      expect(m.releaseNotes, contains('修复'));
      expect(m.hasApk, true);
    });

    test('缺可选字段不崩，默认值合理', () {
      final m = AppUpdateManifest.parse({'versionName': '1.0.1'}, manifestUrl: 'https://x/y/version.json');
      expect(m.versionName, '1.0.1');
      expect(m.versionCode, 0);
      expect(m.apkUrl, '');
      expect(m.releaseNotes, '');
      expect(m.minAppVersion, '0.0.0');
      expect(m.iosUrl, '');
      expect(m.apkSize, 0);
      expect(m.sha256, '');
      expect(m.hasApk, false);
    });

    test('非对象输入与空输入容错', () {
      final m = AppUpdateManifest.parse(null);
      expect(m.versionName, '');
      expect(m.hasUpdateFor('1.0.0', 1), false);
      final m2 = AppUpdateManifest.parse('not-a-map');
      expect(m2.versionName, '');
    });

    test('绝对地址保持原样、相对 iosUrl 解析', () {
      final m = AppUpdateManifest.parse({
        'versionName': '2.0.0',
        'apkUrl': 'https://other.example.com/a.apk',
        'iosUrl': '../ios',
      }, manifestUrl: 'https://cdn.example.com/app/version.json');
      expect(m.apkUrl, 'https://other.example.com/a.apk');
      expect(m.iosUrl, 'https://cdn.example.com/ios');
    });

    test('hasUpdateFor：版本号比较 + build 号', () {
      const m = AppUpdateManifest(versionName: '1.2.0', versionCode: 3);
      expect(m.hasUpdateFor('1.1.0', 2), true);
      expect(m.hasUpdateFor('1.2.0', 3), false);
      expect(m.hasUpdateFor('1.2.0', 2), true);
      expect(m.hasUpdateFor('1.3.0', 4), false);
      expect(m.hasUpdateFor('1.10.0', 1), false);
      const m2 = AppUpdateManifest(versionName: '1.10.0', versionCode: 5);
      expect(m2.hasUpdateFor('1.9.0', 99), true);
    });

    test('解析 minAppVersion 判定低于最低版本', () {
      final m = AppUpdateManifest.parse({'versionName': '1.2.0', 'minAppVersion': '1.1.0'}, manifestUrl: 'https://x/version.json');
      expect(isBelowMinVersion('1.0.0', m.minAppVersion), true);
      expect(isBelowMinVersion('1.1.0', m.minAppVersion), false);
    });
  });
}
