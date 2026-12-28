import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/network/api_client.dart';

/// P4 页面通用组件：分组卡片、条目、KV、JSON 块、确认弹窗、输入框、格式化。
void p4Toast(BuildContext context, String msg) {
  if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
}

String p4Err(Object e) => e is ApiException ? e.message : '$e';

String formatBytes(num? bytes) {
  var b = (bytes ?? 0).toDouble();
  if (b < 1024) return '${b.toStringAsFixed(0)} B';
  if (b < 1024 * 1024) return '${(b / 1024).toStringAsFixed(1)} KB';
  if (b < 1024 * 1024 * 1024) return '${(b / 1024 / 1024).toStringAsFixed(1)} MB';
  return '${(b / 1024 / 1024 / 1024).toStringAsFixed(2)} GB';
}

String formatTs(int? ms, {bool withTime = true}) {
  if (ms == null || ms <= 0) return '-';
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  String two(int x) => x.toString().padLeft(2, '0');
  final date = '${d.year}-${two(d.month)}-${two(d.day)}';
  return withTime ? '$date ${two(d.hour)}:${two(d.minute)}' : date;
}

class P4SectionTitle extends StatelessWidget {
  final String text;
  final Widget? trailing;
  const P4SectionTitle(this.text, {super.key, this.trailing});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 12, 4, 6),
        child: Row(children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 12.5, color: AppColors.muted, fontWeight: FontWeight.w700))),
          if (trailing != null) trailing!,
        ]),
      );
}

class P4Card extends StatelessWidget {
  final String? title;
  final List<Widget> children;
  final EdgeInsetsGeometry padding;
  const P4Card({super.key, this.title, required this.children, this.padding = const EdgeInsets.symmetric(horizontal: 12, vertical: 6)});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: padding,
      decoration: cardDecoration(),
      child: Material(
        color: Colors.transparent,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (title != null)
              Padding(
                padding: const EdgeInsets.only(top: 6, bottom: 4),
                child: Text(title!, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.text)),
              ),
            ...children,
          ],
        ),
      ),
    );
  }
}

class P4Tile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback? onTap;
  final Widget? trailing;
  final bool enabled;
  final Color? color;
  const P4Tile({super.key, required this.icon, required this.title, this.subtitle = '', this.onTap, this.trailing, this.enabled = true, this.color});

  @override
  Widget build(BuildContext context) {
    final c = !enabled ? AppColors.muted.withValues(alpha: 0.6) : (color ?? AppColors.accent);
    return InkWell(
      onTap: enabled ? onTap : null,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: AppColors.minTap),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 9),
          child: Row(children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(10)),
              child: Icon(icon, color: c, size: 19),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: enabled ? AppColors.text : AppColors.muted)),
                if (subtitle.isNotEmpty) Text(subtitle, style: const TextStyle(fontSize: 11, color: AppColors.muted, height: 1.4)),
              ]),
            ),
            trailing ?? (enabled ? const Icon(Icons.chevron_right_rounded, color: AppColors.muted) : const Icon(Icons.lock_outline_rounded, color: AppColors.muted, size: 16)),
          ]),
        ),
      ),
    );
  }
}

class P4Kv extends StatelessWidget {
  final String k;
  final String v;
  final Color? color;
  const P4Kv(this.k, this.v, {super.key, this.color});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 104, child: Text(k, style: const TextStyle(fontSize: 12, color: AppColors.muted))),
          Expanded(child: SelectableText(v, style: TextStyle(fontSize: 12.5, color: color ?? AppColors.text, height: 1.4))),
        ]),
      );
}

class P4JsonView extends StatelessWidget {
  final dynamic data;
  final double maxHeight;
  const P4JsonView(this.data, {super.key, this.maxHeight = 260});

  @override
  Widget build(BuildContext context) {
    String txt;
    try {
      txt = JsonEncoder.withIndent('  ').convert(data);
    } catch (_) {
      txt = '$data';
    }
    return Container(
      constraints: BoxConstraints(maxHeight: maxHeight),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(color: AppColors.bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.border)),
      child: SingleChildScrollView(
        child: SelectableText(txt, style: const TextStyle(fontSize: 10.5, height: 1.45, fontFamily: 'monospace', color: AppColors.text)),
      ),
    );
  }
}

class P4ErrorBox extends StatelessWidget {
  final String message;
  final VoidCallback? onRetry;
  const P4ErrorBox(this.message, {super.key, this.onRetry});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(14),
        decoration: cardDecoration(borderColor: AppColors.danger.withValues(alpha: 0.4)),
        child: Row(children: [
          const Icon(Icons.error_outline_rounded, color: AppColors.danger, size: 18),
          const SizedBox(width: 8),
          Expanded(child: Text(message, style: const TextStyle(fontSize: 12.5, color: AppColors.text, height: 1.45))),
          if (onRetry != null)
            TextButton(onPressed: onRetry, child: const Text('重试')),
        ]),
      );
}

class P4Banner extends StatelessWidget {
  final String text;
  final Color color;
  final IconData icon;
  const P4Banner(this.text, {super.key, this.color = AppColors.warn, this.icon = Icons.warning_amber_rounded});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12), border: Border.all(color: color.withValues(alpha: 0.4))),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, size: 17, color: color),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: TextStyle(fontSize: 12.5, color: color, height: 1.45, fontWeight: FontWeight.w600))),
        ]),
      );
}

/// 二次确认弹窗：可要求输入指定文字才能点亮确认按钮。
/// 返回 true 表示用户点了确认。
Future<bool> p4Confirm(
  BuildContext context, {
  required String title,
  required String message,
  String confirmText = '确认执行',
  bool danger = false,
  String? requireText,
  String? hint,
}) async {
  final ctrl = TextEditingController();
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) {
      return StatefulBuilder(builder: (ctx, setState) {
        final matched = requireText == null || ctrl.text.trim() == requireText;
        return AlertDialog(
          backgroundColor: AppColors.card,
          title: Text(title),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(message, style: const TextStyle(fontSize: 13, height: 1.55, color: AppColors.text)),
            if (requireText != null) ...[
              const SizedBox(height: 12),
              TextField(
                controller: ctrl,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  hintText: hint ?? '请输入「$requireText」以确认',
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ],
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
            FilledButton(
              style: danger ? FilledButton.styleFrom(backgroundColor: AppColors.danger) : null,
              onPressed: matched ? () => Navigator.pop(ctx, true) : null,
              child: Text(confirmText),
            ),
          ],
        );
      });
    },
  );
  return ok == true;
}

InputDecoration p4InputDecoration(String label, {String? hint, Widget? suffix}) => InputDecoration(
      labelText: label,
      hintText: hint,
      suffixIcon: suffix,
      isDense: true,
      border: const OutlineInputBorder(),
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
    );

/// 文本输入弹窗（返回 null 表示取消）。
Future<String?> p4PromptText(
  BuildContext context, {
  required String title,
  String initial = '',
  String hint = '',
  int maxLines = 1,
  String confirmText = '保存',
  bool allowEmpty = false,
}) async {
  final ctrl = TextEditingController(text: initial);
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      backgroundColor: AppColors.card,
      title: Text(title),
      content: ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 360, maxWidth: 520),
        child: TextField(
          controller: ctrl,
          autofocus: true,
          maxLines: maxLines,
          minLines: maxLines > 1 ? (maxLines > 10 ? 10 : maxLines) : 1,
          decoration: InputDecoration(hintText: hint, border: const OutlineInputBorder(), isDense: true),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('取消')),
        FilledButton(
          onPressed: () {
            final t = ctrl.text;
            if (!allowEmpty && t.trim().isEmpty) return;
            Navigator.pop(ctx, t);
          },
          child: Text(confirmText),
        ),
      ],
    ),
  );
}

/// 全屏「正在重启/恢复」等待页：轮询 /api/health，总超时 180s。
Future<bool> p4WaitForHealth(WidgetRef ref, BuildContext context, {String title = '正在重启并等待服务恢复…', int timeoutSec = 180}) async {
  final api = ref.read(apiProvider);
  if (api == null) return false;
  final res = await showDialog<bool>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) => _WaitHealthDialog(api: api, title: title, timeoutSec: timeoutSec),
  );
  return res == true;
}

class _WaitHealthDialog extends StatefulWidget {
  final ApiClient api;
  final String title;
  final int timeoutSec;
  const _WaitHealthDialog({required this.api, required this.title, required this.timeoutSec});

  @override
  State<_WaitHealthDialog> createState() => _WaitHealthDialogState();
}

class _WaitHealthDialogState extends State<_WaitHealthDialog> {
  int _elapsed = 0;
  bool _ok = false;
  bool _timeout = false;

  @override
  void initState() {
    super.initState();
    _poll();
  }

  Future<void> _poll() async {
    // 先等 2 秒让服务端开始重启
    await Future<void>.delayed(const Duration(seconds: 2));
    while (mounted) {
      try {
        await widget.api.get('/api/health');
        if (mounted && _elapsed > 0) {
          setState(() => _ok = true);
          await Future<void>.delayed(const Duration(milliseconds: 600));
          if (mounted) Navigator.of(context).pop(true);
          return;
        }
      } catch (_) {}
      if (_elapsed + 3 > widget.timeoutSec) {
        if (mounted) setState(() => _timeout = true);
        return;
      }
      await Future<void>.delayed(const Duration(seconds: 3));
      if (!mounted) return;
      setState(() => _elapsed += 3);
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      child: AlertDialog(
        backgroundColor: AppColors.card,
        title: Text(_ok ? '服务已恢复' : (_timeout ? '等待超时' : widget.title)),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          if (!_timeout && !_ok) const CircularProgressIndicator(strokeWidth: 2.2),
          const SizedBox(height: 12),
          Text(
            _timeout
                ? '恢复超时，请去电脑端查看服务状态。'
                : (_ok ? '连接成功，即将返回。' : '已等待 $_elapsed 秒… 重启/恢复期间短暂断连属正常现象。'),
            style: const TextStyle(fontSize: 13, height: 1.5),
            textAlign: TextAlign.center,
          ),
        ]),
        actions: [
          if (_timeout) TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('关闭')),
        ],
      ),
    );
  }
}

/// 分组页面统一骨架（带下拉刷新）。
class P4Page extends StatelessWidget {
  final String title;
  final Widget child;
  final List<Widget>? actions;
  const P4Page({super.key, required this.title, required this.child, this.actions});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(title), actions: actions),
        body: child,
      );
}
