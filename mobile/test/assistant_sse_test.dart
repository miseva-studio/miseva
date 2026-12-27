import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/app/theme.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/network/sse.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';
import 'package:miseva_mobile/features/assistant/assistant_page.dart';

class _FakeAppController extends AppController {
  final AppState _s;
  _FakeAppController(this._s);
  @override
  AppState build() => _s;
}

AppSession _session(String role) => AppSession(
      origin: 'https://inst.example.com',
      instanceId: 'i1',
      instanceName: '测试',
      token: 'mva_tok',
      deviceId: 'd1',
      role: role,
      deviceName: '测试机',
      platform: 'android',
    );

/// 用真实 SseParser 把「分段字节流」还原成 SseEvent，模拟网络 chunk 边界（含中文/emoji 拆断）
Stream<SseEvent> _bytesToEvents(String raw, {List<int> chunkSizes = const [1, 2, 3, 1]}) {
  final ctrl = StreamController<SseEvent>();
  final bytes = utf8.encode(raw);
  final parser = SseParser((ev) {
    if (!ctrl.isClosed) ctrl.add(ev);
  });
  scheduleMicrotask(() {
    var i = 0;
    var k = 0;
    while (i < bytes.length) {
      final n = chunkSizes[k % chunkSizes.length];
      final end = (i + n).clamp(0, bytes.length);
      parser.addBytes(bytes.sublist(i, end));
      i = end;
      k++;
    }
    parser.close();
    ctrl.close();
  });
  return ctrl.stream;
}

class _FakeChatApi extends ApiClient {
  _FakeChatApi({required this.streamFactory, this.messages = const []}) : super(origin: 'https://inst.example.com', token: 'mva_tok');
  final Stream<SseEvent> Function(Map<String, dynamic> body) streamFactory;
  List<ChatMessage> messages;
  Map<String, dynamic>? lastBody;
  bool cancelled = false;

  @override
  Future<List<ProjectItem>> projects() async => [const ProjectItem(id: 'p1', name: '测试项目 · 雨夜')];

  @override
  Future<Map<String, dynamic>> createConversation(String pid, {String title = '新对话', String kbId = ''}) async => {'id': 'c1'};

  @override
  Future<List<ChatMessage>> chatMessages(String cid) async => messages;

  @override
  Future<Map<String, dynamic>> chatSuggest({required String conversationId, String messageId = '', String providerId = '', String model = ''}) async =>
      {'suggestions': ['继续优化节奏']};

  @override
  Stream<SseEvent> chatStream(Map<String, dynamic> body) {
    lastBody = body;
    final inner = streamFactory(body);
    final ctrl = StreamController<SseEvent>();
    final sub = inner.listen(
      (ev) => ctrl.add(ev),
      onError: ctrl.addError,
      onDone: () {
        if (!ctrl.isClosed) ctrl.close();
      },
    );
    ctrl.onCancel = () {
      cancelled = true;
      sub.cancel();
    };
    return ctrl.stream;
  }
}

Future<void> _pumpAssistant(WidgetTester tester, ApiClient api, {String role = 'operator'}) async {
  tester.view.physicalSize = const Size(1000, 2400);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(() {
    tester.view.resetPhysicalSize();
    tester.view.resetDevicePixelRatio();
  });
  await tester.pumpWidget(ProviderScope(
    overrides: [
      sessionStoreProvider.overrideWithValue(MemorySessionStore()),
      appControllerProvider.overrideWith(() => _FakeAppController(AppState(session: _session(role), booting: false, online: true))),
      apiProvider.overrideWithValue(api),
    ],
    child: MaterialApp(theme: AppTheme.dark(), home: const AssistantPage()),
  ));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('对话流：分段字节流解析，中文/emoji 不乱码；思考默认折叠；info/error/未知事件/done 正确渲染', (tester) async {
    const raw = 'event: start\n'
        'data: {"conversation_id":"c1"}\n'
        '\n'
        'event: reasoning\n'
        'data: {"text":"先分析中文与 emoji 🎬 的边界"}\n'
        '\n'
        'event: delta\n'
        'data: {"text":"你好，世界！🎬 "}\n'
        '\n'
        'event: info\n'
        'data: {"message":"已切换备用接口"}\n'
        '\n'
        'event: delta\n'
        'data: {"text":"这是完整回复"}\n'
        '\n'
        'event: image_done\n'
        'data: {"message":"图片已生成","task_id":"t9"}\n'
        '\n'
        'event: error\n'
        'data: {"message":"上游超时（可重试）"}\n'
        '\n'
        'event: done\n'
        'data: {"conversation_id":"c1"}\n'
        '\n';
    final api = _FakeChatApi(
      streamFactory: (body) => _bytesToEvents(raw),
      messages: [
        ChatMessage(id: 'm1', role: 'user', content: '你好'),
        ChatMessage(id: 'm2', role: 'assistant', content: '你好，世界！🎬 这是完整回复', meta: {'reasoning': '先分析中文与 emoji 🎬 的边界'}),
      ],
    );
    await _pumpAssistant(tester, api);

    await tester.enterText(find.byType(TextField), '你好');
    await tester.tap(find.byIcon(Icons.arrow_upward_rounded));
    await tester.pumpAndSettle();

    // 请求体带 content / conversation_id / project_id
    expect(api.lastBody?['content'], '你好');
    expect(api.lastBody?['conversation_id'], 'c1');
    expect(api.lastBody?['project_id'], 'p1');

    // 最终正文完整无乱码（done 后已对齐服务端消息）
    expect(find.textContaining('这是完整回复', findRichText: true), findsWidgets);
    // 思考过程默认折叠：标题在、正文不显示
    expect(find.text('思考过程'), findsOneWidget);
    expect(find.textContaining('先分析中文与 emoji'), findsNothing);
    await tester.tap(find.text('思考过程'));
    await tester.pumpAndSettle();
    expect(find.textContaining('先分析中文与 emoji'), findsOneWidget);
    // info 提示胶囊可见
    expect(find.text('已切换备用接口'), findsOneWidget);
    // 未知事件兜底任务卡 + 查看任务
    expect(find.text('已触发创作任务'), findsOneWidget);
    expect(find.text('查看任务'), findsWidgets);
    // error 卡（来自流式阶段）在本地保留展示
    expect(find.textContaining('上游超时'), findsOneWidget);
    expect(find.text('重试'), findsOneWidget);
    // done 后发送按钮恢复可用
    expect(find.byIcon(Icons.arrow_upward_rounded), findsOneWidget);
    expect(find.byIcon(Icons.stop_rounded), findsNothing);
  });

  testWidgets('点「停止」取消流订阅并恢复发送按钮', (tester) async {
    final ctrl = StreamController<SseEvent>();
    final api = _FakeChatApi(streamFactory: (body) => ctrl.stream);
    await _pumpAssistant(tester, api);
    await tester.enterText(find.byType(TextField), '写一段开头');
    await tester.tap(find.byIcon(Icons.arrow_upward_rounded));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    ctrl.add(const SseEvent('delta', '{"text":"正在生成"}'));
    await tester.pump();
    expect(find.byIcon(Icons.stop_rounded), findsOneWidget);
    await tester.tap(find.byIcon(Icons.stop_rounded));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(api.cancelled, isTrue);
    expect(find.byIcon(Icons.arrow_upward_rounded), findsOneWidget);
    expect(find.text('已停止生成'), findsOneWidget);
    ctrl.close();
  });

  testWidgets('viewer 角色：显示查看者提示且发送按钮禁用', (tester) async {
    final api = _FakeChatApi(streamFactory: (body) => const Stream<SseEvent>.empty());
    await _pumpAssistant(tester, api, role: 'viewer');
    expect(find.text('当前为查看者角色，仅可查看会话记录'), findsOneWidget);
    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.enabled, isFalse);
    final btn = tester.widget<FilledButton>(find.widgetWithIcon(FilledButton, Icons.arrow_upward_rounded));
    expect(btn.onPressed, isNull);
  });
}
