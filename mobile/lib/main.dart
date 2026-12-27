import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'app/app_state.dart';
import 'app/router.dart';
import 'app/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ProviderScope(child: MisevaApp()));
}

class MisevaApp extends ConsumerStatefulWidget {
  const MisevaApp({super.key});

  @override
  ConsumerState<MisevaApp> createState() => _MisevaAppState();
}

class _MisevaAppState extends ConsumerState<MisevaApp> with WidgetsBindingObserver {
  int _lastPaymentTick = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref.read(appControllerProvider.notifier).pingNow();
    }
  }

  void _showBudgetSheet() {
    final ctx = rootNavigatorKey.currentContext;
    if (ctx == null) return;
    showAppSheet<void>(
      ctx,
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
              Navigator.of(ctx).pop();
              ctx.go('/me');
            },
            child: const Text('查看预算'),
          ),
          const SizedBox(height: 6),
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('知道了')),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<int>(appControllerProvider.select((v) => v.paymentTick), (prev, next) {
      if (next > _lastPaymentTick) {
        _lastPaymentTick = next;
        _showBudgetSheet();
      }
    });
    final router = ref.watch(routerProvider);
    final mode = ref.watch(themeModeProvider);
    return MaterialApp.router(
      title: '觅映 Miseva',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: mode,
      routerConfig: router,
      builder: (context, child) => MediaQuery.withClampedTextScaling(
        maxScaleFactor: 1.3,
        child: child ?? const SizedBox.shrink(),
      ),
    );
  }
}
