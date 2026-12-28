import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/permissions/permissions.dart';
import 'package:miseva_mobile/features/me/providers_page.dart';
import 'package:miseva_mobile/features/me/space_page.dart';

/// 只拦截 ApiClient 实例方法 get/postConfirmed（扩展方法 p4Space* 最终都走这两个方法），
/// 不访问真实网络，也不做任何删除操作。
class _FakeSpaceApi extends ApiClient {
  _FakeSpaceApi() : super(origin: 'https://example.test', token: 't');
  int cleanCalls = 0;
  List<String>? lastCleanItems;

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    if (path == '/api/space/status') {
      return {
        'disk': {'total': 1000, 'used': 400, 'free': 600},
        'tops': [
          {'name': 'assets', 'bytes': 400},
          {'name': 'logs', 'bytes': 20},
        ],
        'data_dir': '/data',
        'total_bytes': 420,
      };
    }
    if (path == '/api/space/scan') {
      return {
        'candidates': [
          {'rel': 'assets/p4_demo_orphan.png', 'kind': 'orphan', 'bytes': 2048, 'reason': '孤儿文件'},
          {'rel': 'thumbs/p4_demo_thumb.jpg', 'kind': 'thumb', 'bytes': 512, 'reason': '缩略图缓存'},
        ],
        'count': 2,
        'total_bytes': 2560,
        'by_kind': {'orphan': 2048, 'thumb': 512},
      };
    }
    return <String, dynamic>{};
  }

  @override
  Future<dynamic> postConfirmed(String path, [dynamic body]) async {
    if (path == '/api/space/clean') {
      cleanCalls++;
      final items = (body is Map ? body['items'] : null);
      lastCleanItems = items is List ? items.map((e) => '$e').toList() : null;
      return {'ok': true, 'removed': (lastCleanItems ?? const []).length, 'freed_bytes': 2048};
    }
    return <String, dynamic>{};
  }
}

void main() {
  test('buildProviderPayload：空输入 / 掩码都不提交 api_key（不覆盖已保存密钥）', () {
    final p1 = buildProviderPayload(
      id: 'p1',
      name: 'DeepSeek',
      kind: 'llm',
      baseUrl: 'https://api.example.com/v1',
      apiKeyInput: '',
      models: const ['deepseek-chat'],
    );
    expect(p1.containsKey('api_key'), false);
    expect(p1['id'], 'p1');
    expect(p1['models'], ['deepseek-chat']);

    final p2 = buildProviderPayload(
      id: 'p1',
      name: 'DeepSeek',
      kind: 'llm',
      baseUrl: 'https://api.example.com/v1',
      apiKeyInput: 'sk-***1234',
      models: const [],
    );
    expect(p2.containsKey('api_key'), false);

    final p3 = buildProviderPayload(
      name: 'New',
      kind: 'image',
      baseUrl: 'https://api.example.com/v1',
      apiKeyInput: ' sk-new-key ',
      models: const ['m1'],
      enabled: false,
    );
    expect(p3['api_key'], 'sk-new-key');
    expect(p3.containsKey('id'), false);
    expect(p3['enabled'], 0);
  });

  testWidgets('服务商编辑表单：已有掩码时不回填输入框，也不把掩码放入提交体', (tester) async {
    Map<String, dynamic>? submitted;
    String? submittedKeyInput;
    await tester.pumpWidget(ProviderScope(
      child: MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: ProviderForm(
              existing: const {
                'id': 'p1',
                'name': 'DeepSeek',
                'kind': 'llm',
                'base_url': 'https://api.deepseek.com/v1',
                'api_key': 'sk-***1234',
                'models': ['deepseek-chat'],
                'enabled': 1,
              },
              canEdit: true,
              onSubmit: (payload, {required String apiKeyInput}) async {
                submitted = payload;
                submittedKeyInput = apiKeyInput;
              },
            ),
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();

    // API Key 输入框初始必须为空（带「留空则保持原密钥不变」提示），绝不能把 sk-*** 填进去
    final keyField = tester.widgetList<TextField>(find.byType(TextField)).firstWhere((f) => f.decoration?.hintText == '留空则保持原密钥不变');
    expect(keyField.controller?.text ?? '', '');
    // 掩码只在提示文字里展示
    expect(find.textContaining('sk-***1234'), findsOneWidget);

    // 不修改密钥直接保存 → 提交体不含 api_key
    await tester.ensureVisible(find.text('保存修改'));
    await tester.tap(find.text('保存修改'));
    await tester.pumpAndSettle();
    expect(submitted, isNotNull);
    expect(submitted!.containsKey('api_key'), false);
    expect(submittedKeyInput, '');
    expect(submitted!['id'], 'p1');
  });

  testWidgets('角色权限 UI：operator/viewer 进入服务商设置时输入框与保存按钮禁用，owner 可编辑', (tester) async {
    Future<void> pump({required bool canEdit}) async {
      await tester.pumpWidget(ProviderScope(
        child: MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: ProviderForm(
                existing: const {'id': 'p1', 'name': 'X', 'kind': 'llm', 'base_url': 'https://a/v1', 'models': [], 'enabled': 1},
                canEdit: canEdit,
                onSubmit: (p, {required String apiKeyInput}) async {},
              ),
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
    }

    await pump(canEdit: false);
    expect(find.textContaining('当前角色只读'), findsOneWidget);
    final fields = tester.widgetList<TextField>(find.byType(TextField)).toList();
    expect(fields.every((f) => f.enabled == false), true);
    final saveBtn = tester.widget<FilledButton>(find.widgetWithText(FilledButton, '仅机主可保存'));
    expect(saveBtn.onPressed, isNull);
    final sw = tester.widget<Switch>(find.byType(Switch).first);
    expect(sw.onChanged, isNull);

    await pump(canEdit: true);
    expect(find.textContaining('当前角色只读'), findsNothing);
    final fields2 = tester.widgetList<TextField>(find.byType(TextField)).toList();
    expect(fields2.any((f) => f.enabled == true), true);
    final saveBtn2 = tester.widget<FilledButton>(find.widgetWithText(FilledButton, '保存修改'));
    expect(saveBtn2.onPressed, isNotNull);
  });

  test('权限矩阵：调度规则仅机主可编辑，operator/viewer 只读', () {
    const owner = Permissions(Permissions.owner);
    const op = Permissions(Permissions.operatorRole);
    const vw = Permissions(Permissions.viewer);
    expect(owner.canManageDispatchRules, true);
    expect(op.canManageDispatchRules, false);
    expect(vw.canManageDispatchRules, false);
    expect(owner.canManageProviders, true);
    expect(op.canManageProviders, false);
    expect(vw.canManageProviders, false);
    expect(owner.canRestart, true);
    expect(op.canRestart, false);
    expect(vw.canRestart, false);
    expect(op.canToggleDispatch, true);
    expect(vw.canToggleDispatch, false);
  });

  testWidgets('空间清理：预演清单 → 未确认不发清理请求；确认后才调用一次', (tester) async {
    final fake = _FakeSpaceApi();
    await tester.pumpWidget(ProviderScope(
      overrides: [
        apiProvider.overrideWithValue(fake),
        permissionsProvider.overrideWithValue(const Permissions(Permissions.owner)),
      ],
      child: const MaterialApp(home: SpacePage()),
    ));
    await tester.pumpAndSettle();
    expect(find.text('存储空间'), findsOneWidget);

    // 1) 打开预演清单
    await tester.tap(find.text('扫描可清理文件'));
    await tester.pumpAndSettle();
    expect(find.text('assets/p4_demo_orphan.png'), findsOneWidget);
    expect(fake.cleanCalls, 0, reason: '只打开预演清单，绝不能发清理请求');

    // 2) 进入二次确认，点取消 → 仍不发请求
    await tester.tap(find.text('下一步：确认清理'));
    await tester.pumpAndSettle();
    expect(find.text('确认清理'), findsWidgets);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(fake.cleanCalls, 0, reason: '取消确认后不得发清理请求');

    // 3) 再次进入并确认 → 只调用一次，且只传勾选的条目
    await tester.tap(find.text('扫描可清理文件'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('下一步：确认清理'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, '确认清理'));
    await tester.pumpAndSettle();
    expect(fake.cleanCalls, 1);
    expect(fake.lastCleanItems, containsAll(['assets/p4_demo_orphan.png', 'thumbs/p4_demo_thumb.jpg']));
  });
}
