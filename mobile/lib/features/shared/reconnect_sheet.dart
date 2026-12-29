import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';

/// 手动换地址弹窗：保留原设备 Token，向新地址验证 /api/auth/me 通过后替换实例地址。
/// 成功返回 true；取消返回 false；失败原因直接显示在弹窗内且不丢失 Token。
Future<bool?> showManualReconnectSheet(BuildContext context, WidgetRef ref, {AppSession? baseSession}) {
  final session = baseSession ?? ref.read(appControllerProvider).session;
  final ctrl = TextEditingController(text: session?.origin ?? '');
  String? err;
  bool busy = false;
  return showAppSheet<bool>(
    context,
    title: '换地址重连（保留登录）',
    child: StatefulBuilder(
      builder: (ctx, setState) {
        final discOn = (session?.discoveryOssUrl ?? '').isNotEmpty;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              discOn ? '本实例已开启 OSS 自动寻址，通常会自动恢复；这里可手动指定新地址加速恢复。' : '实例关机重启后公网地址可能变化。粘贴新的公网 https 地址，原设备 Token 不变。',
              style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.5),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: ctrl,
              keyboardType: TextInputType.url,
              autocorrect: false,
              enabled: !busy,
              decoration: const InputDecoration(hintText: 'https://新实例公网地址:8443'),
              onChanged: (_) {
                if (err != null) setState(() => err = null);
              },
            ),
            if (err != null) ...[
              const SizedBox(height: 8),
              Text(err!, style: const TextStyle(fontSize: 12, color: AppColors.danger, height: 1.4)),
            ],
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: busy
                  ? null
                  : () async {
                      setState(() {
                        busy = true;
                        err = null;
                      });
                      final e = await ref.read(appControllerProvider.notifier).reconnectWithOrigin(ctrl.text, baseSession: baseSession);
                      if (!ctx.mounted) return;
                      if (e == null) {
                        Navigator.of(ctx).pop(true);
                        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已连接到新地址，登录状态已保留')));
                      } else {
                        setState(() {
                          busy = false;
                          err = e;
                        });
                      }
                    },
              icon: const Icon(Icons.link_rounded, size: 18),
              label: Text(busy ? '正在验证新地址…' : '验证并连接'),
            ),
            const SizedBox(height: 6),
            TextButton(
              onPressed: busy ? null : () => Navigator.of(ctx).pop(false),
              child: const Text('取消'),
            ),
          ],
        );
      },
    ),
  );
}
