import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import 'app/app_state.dart';
import 'app/router.dart';
import 'app/theme.dart';
import 'features/shared/budget_sheet.dart';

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
    showBudgetLimitSheet(ctx, onViewBudget: () => ctx.go('/me'));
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
