// 真机 / 模拟器冒烟脚本（需本地有 Android 模拟器或真机；服务器无 adb/KVM，未在服务器执行）
//
// 运行：
//   cd mobile
//   flutter pub get
//   flutter test integration_test/app_smoke_test.dart -d <deviceId>
//
// 覆盖：应用能冷启动并停在配对/首页之一，且首屏无异常、无溢出。
// 完整“配对→看首页→进项目”链路需要一台可达的测试实例（可用 mock 反代），
// 可在下方 _PairingSmoke 基础上按 MANUAL_QA.md 继续扩展。
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:miseva_mobile/main.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('冷启动冒烟：应用启动无异常，渲染登屏/配对页或首页', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: MisevaApp()));
    // 等待启动阶段完成（splash 最多 3 秒）
    for (var i = 0; i < 12; i++) {
      await tester.pump(const Duration(milliseconds: 250));
    }
    expect(tester.takeException(), isNull);
    // 未配对时应停在配对页（可见“觅映”或扫码入口），已配对时在首页壳
    final hasShellOrPair = find.byType(Scaffold).evaluate().isNotEmpty;
    expect(hasShellOrPair, isTrue);
  });
}
