import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/app/theme.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';
import 'package:miseva_mobile/features/shared/budget_sheet.dart';

void main() {
  testWidgets('HTTP 402：弹出「预算已达上限」底部面板并带「查看预算」入口', (tester) async {
    var viewed = 0;
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.dark(),
      home: Builder(
        builder: (ctx) => Scaffold(
          body: Center(
            child: ElevatedButton(
              onPressed: () => showBudgetLimitSheet(ctx, onViewBudget: () => viewed++),
              child: const Text('触发 402'),
            ),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('触发 402'));
    await tester.pumpAndSettle();
    expect(find.text('预算已达上限'), findsOneWidget);
    expect(find.textContaining('HTTP 402'), findsOneWidget);
    expect(find.text('查看预算'), findsOneWidget);
    await tester.tap(find.text('查看预算'));
    await tester.pumpAndSettle();
    expect(viewed, 1);
  });

  test('API 层 402 回调 → AppController.handleAuth 增加 paymentTick（全局触发预算面板）', () {
    final container = ProviderContainer(overrides: [
      sessionStoreProvider.overrideWithValue(MemorySessionStore()),
    ]);
    addTearDown(container.dispose);
    container.read(appControllerProvider); // 触发初始化（无已存会话）
    final ctrl = container.read(appControllerProvider.notifier);
    expect(container.read(appControllerProvider).paymentTick, 0);
    ctrl.handleAuth(402, '预算已达上限');
    expect(container.read(appControllerProvider).paymentTick, 1);
    ctrl.handleAuth(402, '预算已达上限');
    expect(container.read(appControllerProvider).paymentTick, 2);
  });
}
