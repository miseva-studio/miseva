import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';

/// 后端返回 HTTP 402（预算预检拦截）时的专用底部面板：预算已达上限 + 查看预算入口。
Future<void> showBudgetLimitSheet(BuildContext context, {VoidCallback? onViewBudget}) {
  return showAppSheet<void>(
    context,
    title: '预算已达上限',
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        const Row(children: [
          Icon(Icons.account_balance_wallet_rounded, color: AppColors.warn, size: 22),
          SizedBox(width: 8),
          Expanded(child: Text('云端 API 提交被预算预检拦截（HTTP 402）。', style: TextStyle(fontSize: 13.5))),
        ]),
        const SizedBox(height: 10),
        const Text('这不是网络错误，而是当前实例的预算保护生效：可到桌面端「设置 → 预算与费用」调整上限或查看台账，也可以改用本机工作流继续生成。',
            style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.6)),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: () {
            Navigator.of(context).pop();
            onViewBudget?.call();
          },
          child: const Text('查看预算'),
        ),
        const SizedBox(height: 6),
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('知道了')),
      ],
    ),
  );
}
