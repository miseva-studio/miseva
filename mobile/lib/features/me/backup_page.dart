import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import '../../core/network/file_download.dart';
import 'p4_common.dart';

/// 备份与恢复（owner 专属写/下载）：策略、立即备份、下载到手机（带进度/取消/分享）、恢复备份（输入「恢复」+ 确认头 + 轮询重启）。
class BackupPage extends ConsumerStatefulWidget {
  const BackupPage({super.key});

  @override
  ConsumerState<BackupPage> createState() => _BackupPageState();
}

class _BackupPageState extends ConsumerState<BackupPage> {
  Map<String, dynamic>? _settings;
  List<Map<String, dynamic>> _items = [];
  List<Map<String, dynamic>> _upgrade = [];
  bool _loading = true;
  bool _busy = false;
  bool _includeMedia = false;
  bool _includeKey = false;
  String _err = '';
  String _downloadingName = '';
  double _dlProgress = 0;
  int _dlReceived = 0;
  int _dlTotal = 0;
  CancelToken? _dlToken;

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
      final res = await Future.wait([api.p4BackupList(), api.p4UpdateBackups().catchError((_) => <String, dynamic>{})]);
      if (!mounted) return;
      final list = asMap(res[0]);
      setState(() {
        _settings = asMap(list['settings']);
        _items = asMapList(list['items']);
        _upgrade = asMapList(asMap(res[1])['items']);
        _includeMedia = asBool(asMap(list['settings'])['includeMedia'], false);
        _includeKey = asBool(asMap(list['settings'])['includeKey'], false);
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

  Future<void> _saveSettings({bool? includeMedia, bool? includeKey}) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final r = await api.p4SaveBackupSettings({
        if (includeMedia != null) 'includeMedia': includeMedia,
        if (includeKey != null) 'includeKey': includeKey,
      });
      if (mounted) setState(() => _settings = r);
    } catch (e) {
      p4Toast(context, '保存策略失败：${p4Err(e)}');
    }
  }

  Future<void> _runBackup() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final msg = '将创建新的数据备份包${_includeMedia ? '（含媒体文件，包体积可能很大、耗时较长）' : '（轻包，不含媒体文件）'}${_includeKey ? '\n⚠️ 已勾选包含 .enc_key（密钥解密文件）' : ''}。';
    final ok = await p4Confirm(context, title: '立即备份', message: msg, confirmText: '开始备份');
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      final r = await api.p4BackupRun(includeMedia: _includeMedia, includeKey: _includeKey);
      p4Toast(context, '备份完成${r['name'] != null ? '：${r['name']}' : ''}');
      await _load();
    } catch (e) {
      p4Toast(context, '备份失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _download(String name, int bytes) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    if (_downloadingName.isNotEmpty) return;
    final safe = safeFileName(name);
    final est = bytes > 0 ? '（约 ${formatBytes(bytes)}）' : '';
    final ok = await p4Confirm(
      context,
      title: '下载备份到手机',
      message: '确认下载「$safe」$est？\n\n⚠️ 备份包可能包含密钥解密文件（.enc_key），任何人拿到都能解密你的 API Key，请勿发给他人！',
      confirmText: '开始下载',
    );
    if (ok != true) return;
    final token = CancelToken();
    _dlToken = token;
    setState(() {
      _downloadingName = safe;
      _dlProgress = 0;
      _dlReceived = 0;
      _dlTotal = bytes;
    });
    try {
      final dir = await getTemporaryDirectory();
      final file = await downloadToFile(
        url: api.absolute('/api/backup/download/${Uri.encodeComponent(name)}'),
        savePath: '${dir.path}/$safe',
        headers: api.authHeaders,
        cancelToken: token,
        onProgress: (r, t) {
          if (!mounted) return;
          setState(() {
            _dlReceived = r;
            _dlTotal = t > 0 ? t : bytes;
            _dlProgress = _dlTotal > 0 ? (r / _dlTotal).clamp(0.0, 1.0) : 0;
          });
        },
      );
      if (!mounted) return;
      setState(() {
        _downloadingName = '';
        _dlToken = null;
      });
      if (file.lengthSync() <= 0) {
        p4Toast(context, '下载失败：文件为空');
        return;
      }
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '备份已下载',
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('文件：$safe（${formatBytes(file.lengthSync())}）', style: const TextStyle(fontSize: 13)),
          const SizedBox(height: 10),
          P4Banner('⚠️ 备份包含密钥解密文件（.enc_key），任何人拿到都能解密你的 API Key，请勿发给他人。', color: AppColors.danger),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => SharePlus.instance.share(ShareParams(files: [XFile(file.path)], text: safe)),
            icon: const Icon(Icons.share_rounded, size: 18),
            label: const Text('分享备份文件'),
          ),
        ]),
      );
    } on DioException catch (e) {
      if (mounted) {
        setState(() {
          _downloadingName = '';
          _dlToken = null;
        });
      }
      if (CancelToken.isCancel(e)) {
        p4Toast(context, '已取消下载');
      } else {
        p4Toast(context, '下载失败：${p4Err(e)}');
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _downloadingName = '';
          _dlToken = null;
        });
      }
      p4Toast(context, '下载失败：${p4Err(e)}');
    }
  }

  Future<void> _restore(String name) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可恢复备份');
      return;
    }
    final ok = await p4Confirm(
      context,
      title: '恢复备份（高危）',
      message: '将用「$name」覆盖当前数据库与配置！\n服务端恢复前会自动做完整性检查并创建 pre-restore 快照。',
      confirmText: '确认恢复',
      danger: true,
      requireText: '恢复',
      hint: '请输入「恢复」以确认',
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await api.p4BackupRestore(name);
      if (!mounted) return;
      final healthy = await p4WaitForHealth(ref, context, title: '正在恢复并重启…');
      if (!mounted) return;
      if (healthy) {
        p4Toast(context, '恢复成功，已返回最新数据');
        await _load();
      }
    } catch (e) {
      p4Toast(context, '恢复失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('备份与恢复'),
        actions: [IconButton(onPressed: _loading || _busy ? null : _load, icon: const Icon(Icons.refresh_rounded))],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) Padding(padding: const EdgeInsets.only(bottom: 8), child: P4Banner('当前角色（${perms.label}）只读：立即备份 / 下载 / 恢复仅机主可操作')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_downloadingName.isNotEmpty) ...[
              P4Card(title: '正在下载：$_downloadingName', children: [
                const SizedBox(height: 4),
                LinearProgressIndicator(value: _dlTotal > 0 ? _dlProgress : null, minHeight: 8),
                const SizedBox(height: 6),
                Row(children: [
                  Expanded(child: Text('${formatBytes(_dlReceived)} / ${_dlTotal > 0 ? formatBytes(_dlTotal) : '未知大小'}（${(_dlProgress * 100).toStringAsFixed(0)}%）', style: const TextStyle(fontSize: 12, color: AppColors.muted))),
                  TextButton(
                    onPressed: () {
                      if (_dlToken != null && !_dlToken!.isCancelled) _dlToken!.cancel('用户取消下载');
                    },
                    style: TextButton.styleFrom(foregroundColor: AppColors.danger),
                    child: const Text('取消下载'),
                  ),
                ]),
              ]),
              const SizedBox(height: 8),
            ],
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else ...[
              P4SectionTitle('备份策略'),
              P4Card(children: [
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _includeMedia,
                  onChanged: (perms.isOwner && !_busy) ? (v) => setState(() => _includeMedia = v) : null,
                  title: const Text('默认包含媒体文件', style: TextStyle(fontSize: 13.5)),
                  subtitle: const Text('包体积可能很大、耗时较长', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  value: _includeKey,
                  onChanged: (perms.isOwner && !_busy) ? (v) => setState(() => _includeKey = v) : null,
                  title: const Text('包含 .enc_key（密钥解密文件）', style: TextStyle(fontSize: 13.5, color: AppColors.danger)),
                  subtitle: const Text('普通人不需要开启；开启后备份包可解密 API Key，请妥善保管', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
                ),
                Row(children: [
                  Expanded(child: Text('自动备份：${asBool(_settings?['auto'], true) ? '开' : '关'} · 间隔 ${asInt(_settings?['intervalH'], 24)}h · 保留 ${asInt(_settings?['keep'], 5)} 份', style: const TextStyle(fontSize: 12, color: AppColors.muted))),
                  if (perms.isOwner)
                    TextButton(
                      onPressed: _busy ? null : () => _saveSettings(includeMedia: _includeMedia, includeKey: _includeKey),
                      child: const Text('保存策略'),
                    ),
                ]),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: perms.isOwner && !_busy ? _runBackup : null,
                    icon: _busy ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.backup_outlined, size: 18),
                    label: Text(perms.isOwner ? '立即备份' : '仅机主可备份'),
                  ),
                ),
              ]),
              const SizedBox(height: 8),
              P4SectionTitle('备份列表（${_items.length}）'),
              if (_items.isEmpty)
                P4Card(children: const [Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Text('还没有备份包', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))])
              else
                ..._items.map((b) {
                  final name = asStr(b['name']);
                  final kind = asStr(b['kind'], 'data');
                  final bytes = asInt(b['bytes']);
                  final isMedia = name.contains('media');
                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(11),
                    decoration: cardDecoration(),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(name, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, fontFamily: 'monospace')),
                      const SizedBox(height: 2),
                      Text('$kind · ${formatBytes(bytes)} · ${formatTs(asInt(b['created_at']))}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                      const SizedBox(height: 6),
                      Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                        OutlinedButton.icon(
                          onPressed: perms.isOwner && _downloadingName.isEmpty && !_busy ? () => _download(name, bytes) : null,
                          icon: const Icon(Icons.download_rounded, size: 16),
                          label: const Text('下载到手机'),
                        ),
                        const SizedBox(width: 8),
                        if (!isMedia)
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger),
                            onPressed: perms.isOwner && !_busy ? () => _restore(name) : null,
                            icon: const Icon(Icons.restore_rounded, size: 16),
                            label: const Text('恢复'),
                          ),
                      ]),
                    ]),
                  );
                }),
              if (_upgrade.isNotEmpty) ...[
                const SizedBox(height: 8),
                P4SectionTitle('升级前快照（回滚用，在「版本更新」中回滚）'),
                P4Card(children: _upgrade.take(5).map((u) => P4Kv(asStr(u['version'], asStr(u['id'])), formatTs(asInt(u['created_at'])))).toList()),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
