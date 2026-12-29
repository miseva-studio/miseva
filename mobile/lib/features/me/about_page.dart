import 'dart:io';

import 'package:dio/dio.dart';
  // ignore: unnecessary_import
import 'package:flutter/painting.dart' show PaintingBinding;
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/app_version.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'app_update_service.dart';
import 'p4_common.dart';

/// 可选：编译时默认内置更新源（--dart-define=MISEVA_UPDATE_MANIFEST_URL=https://.../version.json）
const String _kDefaultUpdateManifest = String.fromEnvironment('MISEVA_UPDATE_MANIFEST_URL', defaultValue: '');

/// 关于与应用：当前版本 / 镜像版本 / 更新源设置（仅机主）/ 检查更新 / 下载安装（Android）/ iOS 分支 / 外观与权限信息。
class AboutPage extends ConsumerStatefulWidget {
  const AboutPage({super.key});

  @override
  ConsumerState<AboutPage> createState() => _AboutPageState();
}

class _AboutPageState extends ConsumerState<AboutPage> {
  Map<String, dynamic>? _serverCfg;
  String _appVersion = '-';
  int _appBuild = 0;
  String _mirrorVersion = '-';
  bool _loading = true;
  String _err = '';
  bool _checking = false;
  bool _busy = false;
  AppUpdateManifest? _manifest;
  String _statusMsg = '';
  // 下载状态
  bool _downloading = false;
  double _progress = 0;
  int _received = 0;
  int _total = 0;
  CancelToken? _cancelToken;
  String _downloadedPath = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final info = await PackageInfo.fromPlatform();
      final cfg = await api.p4AppUpdateGet().catchError((_) => <String, dynamic>{});
      Map<String, dynamic> settings = {};
      try {
        settings = await api.p4Settings();
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _appVersion = info.version;
        _appBuild = int.tryParse(info.buildNumber) ?? 0;
        _serverCfg = cfg;
        _mirrorVersion = asStr(asMap(settings['app'])['version'], '-');
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _err = p4Err(e);
          _loading = false;
        });
      }
    }
  }

  String get _manifestUrl {
    final fromCfg = asStr(_serverCfg?['manifest_url']);
    final origin = ref.read(appControllerProvider).session?.origin ?? '';
    return resolveManifestUrl(fromCfg.isNotEmpty ? fromCfg : _kDefaultUpdateManifest, origin);
  }

  Future<void> _editConfig() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可设置 APP 更新源');
      return;
    }
    final urlCtrl = TextEditingController(text: asStr(_serverCfg?['manifest_url'], _kDefaultUpdateManifest));
    final minCtrl = TextEditingController(text: asStr(_serverCfg?['min_app_version'], '0.0.0'));
    final iosCtrl = TextEditingController(text: asStr(_serverCfg?['ios_url']));
    await showAppSheet<void>(
      context,
      title: 'APP 在线更新源设置（仅机主）',
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        TextField(controller: urlCtrl, keyboardType: TextInputType.url, decoration: p4InputDecoration('version.json 地址（https 或 /站内路径）', hint: 'https://example.com/app/version.json 或 /media/mobile/version.json')),
        const SizedBox(height: 8),
        TextField(controller: minCtrl, decoration: p4InputDecoration('最低兼容版本 min_app_version', hint: '如 1.0.0')),
        const SizedBox(height: 8),
        TextField(controller: iosCtrl, keyboardType: TextInputType.url, decoration: p4InputDecoration('iOS 更新地址（可选）', hint: 'App Store / TestFlight 链接')),
        const SizedBox(height: 10),
        FilledButton(
          onPressed: _busy
              ? null
              : () async {
                  setState(() => _busy = true);
                  try {
                    final r = await api.p4AppUpdateSave({
                      'manifest_url': urlCtrl.text.trim(),
                      'min_app_version': minCtrl.text.trim(),
                      'ios_url': iosCtrl.text.trim(),
                    });
                    if (mounted) {
                      setState(() => _serverCfg = r);
                      if (Navigator.of(context).canPop()) Navigator.of(context).pop();
                    }
                    p4Toast(context, '已保存更新源设置');
                  } catch (e) {
                    p4Toast(context, '保存失败：${p4Err(e)}');
                  } finally {
                    if (mounted) setState(() => _busy = false);
                  }
                },
          child: const Text('保存'),
        ),
      ]),
    );
  }

  Future<void> _checkUpdate() async {
    if (_checking) return;
    final url = _manifestUrl;
    if (url.isEmpty) {
      setState(() => _statusMsg = '尚未配置更新源（version.json 地址），请机主先在「APP 在线更新源设置」填写。');
      return;
    }
    setState(() {
      _checking = true;
      _statusMsg = '';
      _manifest = null;
    });
    try {
      final m = await AppUpdateService.fetchManifest(url);
      if (!mounted) return;
      setState(() {
        _manifest = m;
        if (m.versionName.isEmpty) {
          _statusMsg = '更新源返回的 version.json 缺少版本号';
        } else if (m.hasUpdateFor(_appVersion, _appBuild)) {
          _statusMsg = '发现新版本 ${m.versionName}${m.versionCode > 0 ? ' (${m.versionCode})' : ''}';
        } else {
          _statusMsg = '当前已是最新版本（${m.versionName}）';
        }
      });
      // 最低版本强提醒（非阻断可关闭）
      if (isBelowMinVersion(_appVersion, m.minAppVersion)) {
        _showMinVersionSheet(m.minAppVersion);
      }
    } catch (e) {
      if (mounted) setState(() => _statusMsg = '检查更新失败：$e');
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  void _showMinVersionSheet(String minVer) {
    if (!mounted) return;
    showAppSheet<void>(
      context,
      title: '当前 APP 版本过低',
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('当前 APP 版本过低，镜像要求最低版本 $minVer，请更新后使用。', style: const TextStyle(fontSize: 13.5, height: 1.5)),
        const SizedBox(height: 12),
        FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('立即更新（在线更新）')),
        const SizedBox(height: 6),
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('暂不处理')),
      ]),
    );
  }

  Future<void> _downloadAndInstall(AppUpdateManifest m) async {
    if (!Platform.isAndroid) {
      await _openIos(m);
      return;
    }
    if (_downloading) return;
    if (!m.hasApk) {
      p4Toast(context, '更新清单没有提供 apkUrl');
      return;
    }
    final token = CancelToken();
    _cancelToken = token;
    setState(() {
      _downloading = true;
      _progress = 0;
      _received = 0;
      _total = 0;
      _downloadedPath = '';
    });
    try {
      final fname = m.apkUrl.split('/').last.split('?').first;
      final file = await AppUpdateService.downloadApk(
        url: m.apkUrl,
        fileName: fname.isEmpty ? 'miseva-update.apk' : fname,
        cancelToken: token,
        onProgress: (r, t) {
          if (!mounted) return;
          setState(() {
            _received = r;
            _total = t > 0 ? t : m.apkSize;
            _progress = _total > 0 ? (r / _total).clamp(0.0, 1.0) : 0;
          });
        },
      );
      if (!mounted) return;
      setState(() {
        _downloading = false;
        _cancelToken = null;
      });
      final err = await AppUpdateService.verifyApk(file, m);
      if (err.isNotEmpty) {
        p4Toast(context, err);
        return;
      }
      setState(() {
        _downloadedPath = file.path;
      });
      await _installDownloaded();
    } on DioException catch (e) {
      if (mounted) {
        setState(() {
          _downloading = false;
          _cancelToken = null;
        });
      }
      p4Toast(context, CancelToken.isCancel(e) ? '已取消下载' : '下载失败：${p4Err(e)}');
    } catch (e) {
      if (mounted) {
        setState(() {
          _downloading = false;
          _cancelToken = null;
        });
      }
      p4Toast(context, '下载失败：$e');
    }
  }

  /// 清理本地临时缓存（下载缓存/图片缓存）——只删本机缓存，不删服务器数据。
  Future<void> _clearLocalCache() async {
    final ok = await p4Confirm(
      context,
      title: '清理本地缓存',
      message: '将清理本机临时下载文件与图片内存/磁盘缓存。\n不会删除服务器上的项目、素材与已生成图片/视频（不影响云端数据）。',
      confirmText: '清理缓存',
    );
    if (ok != true) return;
    try {
      final dir = await getTemporaryDirectory();
      var files = 0;
      num bytes = 0;
      if (await dir.exists()) {
        await for (final e in dir.list(recursive: true, followLinks: false)) {
          if (e is File) {
            try {
              bytes += await e.length();
              await e.delete();
              files++;
            } catch (_) {}
          }
        }
      }
      PaintingBinding.instance.imageCache.clear();
      PaintingBinding.instance.imageCache.clearLiveImages();
      if (mounted) setState(() => _downloadedPath = '');
      p4Toast(context, '已清理本地缓存：$files 个文件，释放 ${formatBytes(bytes)}');
    } catch (e) {
      p4Toast(context, '清理失败：$e');
    }
  }

  Future<void> _installDownloaded() async {
    final path = _downloadedPath;
    if (path.isEmpty) return;
    if (!Platform.isAndroid) return;
    final can = await InstallChannel.canInstall();
    if (!can) {
      if (!mounted) return;
      final go = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: AppColors.card,
          title: const Text('需要安装权限'),
          content: const Text('需要允许觅映安装应用，才能直接在线更新。\n\n点「去设置」在系统页面打开「允许安装未知应用」，授权后返回本页再点「安装已下载的包」，无需重新下载。'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('暂不')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('去设置')),
          ],
        ),
      );
      if (go == true) await InstallChannel.openInstallSettings();
      return;
    }
    try {
      await InstallChannel.installApk(path);
      p4Toast(context, '已调起系统安装器，点「安装」覆盖升级即可，已配对登录状态会保留');
    } catch (e) {
      p4Toast(context, '无法调起安装器：$e');
    }
  }

  Future<void> _openIos(AppUpdateManifest m) async {
    if (m.iosUrl.isNotEmpty) {
      await showAppSheet<void>(
        context,
        title: 'iOS 更新',
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (m.releaseNotes.isNotEmpty) Text(m.releaseNotes, style: const TextStyle(fontSize: 13, height: 1.55)),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => launchUrl(Uri.parse(m.iosUrl), mode: LaunchMode.externalApplication),
            icon: const Icon(Icons.open_in_new_rounded, size: 18),
            label: const Text('前往更新'),
          ),
        ]),
      );
    } else {
      p4Toast(context, 'iOS 请通过 TestFlight 或电脑 Xcode 安装新版');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final app = ref.watch(appControllerProvider);
    final mode = ref.watch(themeModeProvider);
    final m = _manifest;
    final hasUpdate = m != null && m.versionName.isNotEmpty && m.hasUpdateFor(_appVersion, _appBuild);
    final minVer = asStr(_serverCfg?['min_app_version'], '0.0.0');
    final tooLow = _appVersion != '-' && isBelowMinVersion(_appVersion, minVer);
    return Scaffold(
      appBar: AppBar(title: const Text('关于与应用'), actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))]),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
        children: [
          if (tooLow) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前 APP 版本过低，镜像要求最低版本 $minVer，请更新后使用', color: AppColors.warn)),
          if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：更新源设置仅机主可修改')),
          if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
          P4SectionTitle('版本信息'),
          P4Card(children: [
            P4Kv('当前 APP 版本', '$_appVersion${_appBuild > 0 ? ' +$_appBuild' : ''}'),
            P4Kv('镜像版本', _mirrorVersion),
            P4Kv('最低兼容版本', minVer),
            P4Kv('平台', Platform.isAndroid ? 'Android' : (Platform.isIOS ? 'iOS' : Platform.operatingSystem)),
            const SizedBox(height: 6),
            Row(children: [
              Expanded(child: Text('更新源：${_manifestUrl.isEmpty ? '未配置' : _manifestUrl}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted, fontFamily: 'monospace'), maxLines: 2, overflow: TextOverflow.ellipsis)),
              if (perms.isOwner) TextButton(onPressed: _busy ? null : _editConfig, child: const Text('设置更新源')),
            ]),
          ]),
          const SizedBox(height: 8),
          P4SectionTitle('在线更新'),
          P4Card(children: [
            Row(children: [
              Expanded(
                child: Text(
                  _statusMsg.isEmpty ? '点击「检查更新」读取 version.json 并对比版本' : _statusMsg,
                  style: const TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.45),
                ),
              ),
              FilledButton.icon(
                onPressed: _checking ? null : _checkUpdate,
                icon: _checking ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.system_update_alt_rounded, size: 18),
                label: Text(_checking ? '检查中…' : '检查更新'),
              ),
            ]),
            if (hasUpdate) ...[
              const Divider(height: 18),
              P4Kv('新版本', '${m.versionName}${m.versionCode > 0 ? ' (${m.versionCode})' : ''}'),
              if (m.releaseNotes.isNotEmpty) ...[
                const SizedBox(height: 4),
                SelectableText(m.releaseNotes, style: const TextStyle(fontSize: 12.5, height: 1.55)),
              ],
              const SizedBox(height: 10),
              if (Platform.isIOS)
                FilledButton.icon(
                  onPressed: () => _openIos(m),
                  icon: const Icon(Icons.open_in_new_rounded, size: 18),
                  label: Text(m.iosUrl.isNotEmpty ? '前往更新' : '查看 iOS 更新说明'),
                )
              else if (m.hasApk)
                FilledButton.icon(
                  onPressed: _downloading ? null : () => _downloadAndInstall(m),
                  icon: const Icon(Icons.system_update_alt_rounded, size: 18),
                  label: Text(_downloading ? '正在下载…' : '在线更新'),
                )
              else
                const Text('该更新源未提供 Android 安装包地址', style: TextStyle(fontSize: 12.5, color: AppColors.warn)),
            ] else if (m != null && m.versionName.isNotEmpty)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text('当前已是最新版本，无需下载或重新安装。', style: TextStyle(fontSize: 12.5, color: AppColors.ok)),
              ),
            if (_downloading) ...[
              const SizedBox(height: 12),
              LinearProgressIndicator(value: _total > 0 ? _progress : null, minHeight: 8),
              const SizedBox(height: 6),
              Row(children: [
                Expanded(child: Text('${formatBytes(_received)} / ${_total > 0 ? formatBytes(_total) : '未知大小'}（${(_progress * 100).toStringAsFixed(0)}%）', style: const TextStyle(fontSize: 12, color: AppColors.muted))),
                TextButton(
                  style: TextButton.styleFrom(foregroundColor: AppColors.danger),
                  onPressed: () {
                    if (_cancelToken != null && !_cancelToken!.isCancelled) _cancelToken!.cancel('cancel');
                  },
                  child: const Text('取消下载'),
                ),
              ]),
            ],
            if (_downloadedPath.isNotEmpty && !_downloading)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Text('已下载：$_downloadedPath', style: const TextStyle(fontSize: 11, color: AppColors.ok), maxLines: 2, overflow: TextOverflow.ellipsis),
                  const SizedBox(height: 6),
                  OutlinedButton.icon(
                    onPressed: _installDownloaded,
                    icon: const Icon(Icons.install_mobile_rounded, size: 18),
                    label: const Text('安装已下载的包'),
                  ),
                ]),
              ),
            const SizedBox(height: 8),
            const Text('提示：系统安装器拉起后点「安装」覆盖升级，本地已配对 Token 会保留，不需要重新扫码。下载文件保存在 APP 外部缓存目录。', style: TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.5)),
          ]),
          const SizedBox(height: 8),
          P4SectionTitle('外观与通知'),
          P4Card(children: [
            P4Tile(
              icon: Icons.palette_outlined,
              title: '深色外观',
              subtitle: mode == ThemeMode.dark ? '深色（品牌默认）' : '浅色',
              trailing: Switch(value: mode == ThemeMode.dark, onChanged: (_) => ref.read(themeModeProvider.notifier).toggle()),
              onTap: () => ref.read(themeModeProvider.notifier).toggle(),
            ),
            P4Tile(
              icon: Icons.cleaning_services_outlined,
              title: '清理本地缓存',
              subtitle: '清理本机临时下载与图片缓存（不影响服务器项目与已生成内容）',
              onTap: _clearLocalCache,
            ),
          ]),
          const SizedBox(height: 8),
          P4SectionTitle('当前权限信息'),
          P4Card(children: [
            P4Kv('角色', perms.label),
            P4Kv('实例', '${app.session?.instanceName ?? '-'} · ${app.session?.origin ?? '-'}'),
            P4Kv('设备', app.session?.deviceName ?? '-'),
            P4Kv('可编辑设置', perms.canManageSettings ? '是（机主）' : '否（只读）'),
            const SizedBox(height: 4),
            P4JsonView(app.session?.scopes ?? const {}, maxHeight: 100),
          ]),
          const SizedBox(height: 14),
          const Center(child: Text('觅映 Miseva · 原生移动端 P4', style: TextStyle(fontSize: 11, color: AppColors.muted))),
        ],
      ),
    );
  }
}
