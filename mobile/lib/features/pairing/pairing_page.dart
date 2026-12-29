import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/reconnect_sheet.dart';
import 'pairing_uri.dart';

class PairingPage extends ConsumerStatefulWidget {
  const PairingPage({super.key});

  @override
  ConsumerState<PairingPage> createState() => _PairingPageState();
}

class _PairingPageState extends ConsumerState<PairingPage> {
  List<AppSession> _sessions = [];
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadSessions();
  }

  Future<void> _loadSessions() async {
    final list = await ref.read(sessionStoreProvider).loadSessions();
    if (!mounted) return;
    setState(() {
      _sessions = list;
      _loading = false;
    });
  }

  String get _platform => defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';

  Future<void> pairWith({
    required String origin,
    String? pairCode,
    String? shortCode,
    String deviceName = '我的手机',
  }) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final r = await pairWithInstance(
        origin: origin,
        pairCode: pairCode,
        shortCode: shortCode,
        deviceName: deviceName.trim().isEmpty ? '我的手机' : deviceName.trim(),
        platform: _platform,
      );
      final token = asStr(r['device_token']);
      if (token.isEmpty) throw const ApiException(400, '配对失败：未返回设备令牌');
      final s = AppSession(
        origin: origin,
        instanceId: asStr(r['instance_id']),
        instanceName: asStr(r['instance_name'], '觅映'),
        token: token,
        deviceId: asStr(r['device_id']),
        role: asStr(r['role'], 'operator'),
        deviceName: deviceName.trim().isEmpty ? '我的手机' : deviceName.trim(),
        platform: _platform,
      );
      await ref.read(appControllerProvider.notifier).activate(s);
      if (mounted) context.go('/home');
    } catch (e) {
      if (mounted) {
        final msg = e is ApiException ? e.message : e.toString();
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('配对失败：$msg')));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openScanner() async {
    final uri = await context.push<PairingUri>('/pairing/scan');
    if (uri != null && mounted) {
      await pairWith(origin: uri.origin, pairCode: uri.code, deviceName: uri.instanceName.isNotEmpty ? '我的手机' : '我的手机');
    }
  }

  Future<void> _openManual() async {
    final originCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    final nameCtrl = TextEditingController(text: '我的手机');
    final formKey = GlobalKey<FormState>();
    final ok = await showAppSheet<bool>(
      context,
      title: '手动配对',
      child: Form(
        key: formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('① 实例地址（公网 HTTPS 入口）', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 6),
            TextFormField(
              controller: originCtrl,
              keyboardType: TextInputType.url,
              autocorrect: false,
              decoration: const InputDecoration(hintText: 'https://xxx.weste.seetacloud.com:8443'),
              validator: (v) => PairingUri.normalizeOrigin(v ?? '') == null ? '请输入有效的 https 实例地址' : null,
            ),
            const SizedBox(height: 14),
            const Text('② 8 位短码（二维码下方显示，去掉空格）', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 6),
            TextFormField(
              controller: codeCtrl,
              textCapitalization: TextCapitalization.characters,
              decoration: const InputDecoration(hintText: '例如 K7M2P9XQ'),
              validator: (v) {
                final s = (v ?? '').replaceAll(RegExp(r'\s+'), '');
                if (s.length != 8) return '短码为 8 位字母数字';
                return null;
              },
            ),
            const SizedBox(height: 14),
            const Text('③ 设备备注', style: TextStyle(fontSize: 12, color: AppColors.muted)),
            const SizedBox(height: 6),
            TextFormField(controller: nameCtrl, decoration: const InputDecoration(hintText: '例如 我的 iPhone')),
            const SizedBox(height: 18),
            FilledButton(
              onPressed: () {
                if (formKey.currentState?.validate() ?? false) {
                  Navigator.of(context).pop(true);
                }
              },
              child: const Text('连接并配对'),
            ),
            const SizedBox(height: 6),
            TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('取消')),
          ],
        ),
      ),
    );
    if (ok == true && mounted) {
      final origin = PairingUri.normalizeOrigin(originCtrl.text);
      final code = codeCtrl.text.replaceAll(RegExp(r'\s+'), '').toUpperCase();
      await pairWith(origin: origin!, shortCode: code, deviceName: nameCtrl.text);
    }
  }

  Future<void> _activateSession(AppSession s) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final api = ApiClient(origin: s.origin, token: s.token);
      final me = await api.authMe();
      final s2 = s.copyWith(role: asStr(me['role'], s.role), deviceName: asStr(me['name'], s.deviceName), instanceName: asStr(me['instance_name'], s.instanceName));
      await ref.read(appControllerProvider.notifier).activate(s2);
      if (mounted) context.go('/home');
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (e is ApiException && e.isUnauthorized) {
        await ref.read(sessionStoreProvider).removeSession(s.origin);
        await _loadSessions();
      }
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('连接失败：$msg')));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _removeSession(AppSession s) async {
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('移除实例'),
        content: Text('移除「${s.instanceName}」的本地连接信息？需要时重新扫码即可。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('移除')),
        ],
      ),
    );
    if (sure == true) {
      await ref.read(sessionStoreProvider).removeSession(s.origin);
      await _loadSessions();
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = ref.watch(appControllerProvider);
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 28, 20, 28),
          children: [
            Row(
              children: [
                Container(
                  width: 54,
                  height: 54,
                  decoration: BoxDecoration(gradient: AppColors.brandGradient, borderRadius: BorderRadius.circular(16)),
                  alignment: Alignment.center,
                  child: const Text('M', style: TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: Colors.white)),
                ),
                const SizedBox(width: 14),
                const Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('觅映 Miseva', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
                    Text('MISEVA STUDIO · 移动端', style: TextStyle(fontSize: 11, letterSpacing: 2, color: AppColors.muted)),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 18),
            if (app.notice != null && app.notice!.isNotEmpty)
              Container(
                margin: const EdgeInsets.only(bottom: 14),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: AppColors.danger.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(12), border: Border.all(color: AppColors.danger.withValues(alpha: 0.4))),
                child: Row(children: [
                  const Icon(Icons.info_outline, color: AppColors.danger, size: 18),
                  const SizedBox(width: 8),
                  Expanded(child: Text(app.notice!, style: const TextStyle(color: Color(0xFFFFC2C7), fontSize: 13))),
                ]),
              ),
            const Text('连接你的觅映实例', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
            const SizedBox(height: 4),
            const Text('在桌面端「设置 → 手机连接」生成配对二维码，用下方扫码即可；无法扫码时可手动输入 8 位短码。', style: TextStyle(fontSize: 12, color: AppColors.muted, height: 1.5)),
            const SizedBox(height: 16),
            SizedBox(
              height: AppColors.buttonHeight,
              child: FilledButton.icon(
                onPressed: _busy ? null : _openScanner,
                icon: const Icon(Icons.qr_code_scanner_rounded),
                label: Text(_busy ? '连接中…' : '扫码配对'),
              ),
            ),
            const SizedBox(height: 10),
            SizedBox(
              height: AppColors.buttonHeight,
              child: OutlinedButton.icon(
                onPressed: _busy ? null : _openManual,
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: AppColors.border),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppColors.radiusButton)),
                ),
                icon: const Icon(Icons.keyboard_alt_outlined),
                label: const Text('手动输入短码 / 实例地址'),
              ),
            ),
            const SizedBox(height: 26),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text('已保存的实例', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                TextButton(onPressed: _loading ? null : _loadSessions, child: const Text('刷新')),
              ],
            ),
            if (_loading)
              const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator()))
            else if (_sessions.isEmpty)
              Container(
                padding: const EdgeInsets.all(18),
                decoration: cardDecoration(),
                child: const Text('还没有连接过任何实例。\n扫码或手动配对后，这里会保存实例入口与设备令牌（仅存在系统安全存储中）。', style: TextStyle(fontSize: 12, color: AppColors.muted, height: 1.6)),
              )
            else
              ..._sessions.map((s) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Material(
                      color: Colors.transparent,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                        onTap: _busy ? null : () => _activateSession(s),
                        child: Container(
                          padding: const EdgeInsets.all(14),
                          decoration: cardDecoration(),
                          child: Row(
                            children: [
                              Container(
                                width: 44,
                                height: 44,
                                decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(12)),
                                child: const Icon(Icons.dns_rounded, color: AppColors.accent),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('${s.instanceName} · ${s.deviceName}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14), overflow: TextOverflow.ellipsis),
                                    const SizedBox(height: 2),
                                    Text('${s.origin}\n角色：${s.role}', style: const TextStyle(fontSize: 11, color: AppColors.muted), maxLines: 2, overflow: TextOverflow.ellipsis),
                                  ],
                                ),
                              ),
                              IconButton(
                                tooltip: '换地址（保留 Token）',
                                onPressed: _busy
                                    ? null
                                    : () async {
                                        await showManualReconnectSheet(context, ref, baseSession: s);
                                        await _loadSessions();
                                      },
                                icon: const Icon(Icons.link_rounded, color: AppColors.accent),
                              ),
                              IconButton(
                                tooltip: '移除',
                                onPressed: () => _removeSession(s),
                                icon: const Icon(Icons.delete_outline_rounded, color: AppColors.muted),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  )),
          ],
        ),
      ),
    );
  }
}
