import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/app/theme.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/features/shots/duration_selector.dart';

WorkflowItem _wf({int min = 0, int max = 0, int def = 0}) => WorkflowItem(id: 'w', name: '测试工作流', use: 'video', durationMin: min, durationMax: max, defaultSeconds: def);

void main() {
  test('DurationRange：全局 5–15 与工作流区间取交集', () {
    final g = DurationRange.forWorkflow(null);
    expect(g.empty, isFalse);
    expect(g.min, 5);
    expect(g.max, 15);

    final narrow = DurationRange.forWorkflow(_wf(min: 8, max: 12));
    expect(narrow.empty, isFalse);
    expect(narrow.min, 8);
    expect(narrow.max, 12);

    final wider = DurationRange.forWorkflow(_wf(min: 3, max: 20));
    expect(wider.min, 5);
    expect(wider.max, 15);

    final upper = DurationRange.forWorkflow(_wf(min: 0, max: 10));
    expect(upper.min, 5);
    expect(upper.max, 10);

    final none = DurationRange.forWorkflow(_wf(min: 16, max: 20));
    expect(none.empty, isTrue);
    expect(none.emptyHint, contains('请更换工作流'));

    final none2 = DurationRange.forWorkflow(_wf(min: 1, max: 3));
    expect(none2.empty, isTrue);
  });

  testWidgets('默认无工作流限制时锁在 5–15s，Slider 拖动回调正确', (tester) async {
    var changed = -1;
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.dark(),
      home: Scaffold(
        body: DurationSelector(range: DurationRange.forWorkflow(null), initial: 10, onChanged: (v) => changed = v),
      ),
    ));
    final slider = tester.widget<Slider>(find.byType(Slider));
    expect(slider.min, 5.0);
    expect(slider.max, 15.0);
    expect(slider.value, 10.0);
    expect(find.text('10s'), findsOneWidget);
    // 拖到最右端 → 15s
    await tester.drag(find.byType(Slider), const Offset(600, 0));
    await tester.pump();
    expect(changed, 15);
    expect(find.text('15s'), findsOneWidget);
  });

  testWidgets('与工作流更窄区间正确取交集（8–12s），超界初值被收敛', (tester) async {
    var changed = -1;
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.dark(),
      home: Scaffold(
        body: DurationSelector(range: DurationRange.forWorkflow(_wf(min: 8, max: 12)), initial: 30, onChanged: (v) => changed = v),
      ),
    ));
    final slider = tester.widget<Slider>(find.byType(Slider));
    expect(slider.min, 8.0);
    expect(slider.max, 12.0);
    expect(slider.value, 12.0);
    expect(find.text('12s'), findsOneWidget);
    await tester.drag(find.byType(Slider), const Offset(-600, 0));
    await tester.pump();
    expect(changed, 8);
    expect(find.text('8s'), findsOneWidget);
  });

  testWidgets('工作流区间与 5–15s 无交集时提示更换工作流并禁用选择', (tester) async {
    var changed = -1;
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.dark(),
      home: Scaffold(
        body: DurationSelector(range: DurationRange.forWorkflow(_wf(min: 20, max: 30)), onChanged: (v) => changed = v),
      ),
    ));
    expect(find.byType(Slider), findsNothing);
    expect(find.textContaining('请更换工作流'), findsOneWidget);
    expect(changed, -1);
  });
}
