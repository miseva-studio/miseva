import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/app/theme.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';
import 'package:miseva_mobile/features/delivery/delivery_page.dart';

class _Req {
  final String method;
  final String path;
  final Map<String, dynamic> headers;
  final dynamic data;
  _Req(this.method, this.path, this.headers, this.data);
}

class _FakeAdapter implements HttpClientAdapter {
  final List<_Req> log = [];
  final Map<String, dynamic> Function(_Req req) handler;
  _FakeAdapter(this.handler);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    final req = _Req(options.method, options.uri.path, options.headers, options.data);
    log.add(req);
    final res = handler(req);
    return ResponseBody.fromString(
      jsonEncode(res['body'] ?? {}),
      (res['status'] as int?) ?? 200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

ApiClient _client(_FakeAdapter adapter) {
  final dio = Dio();
  dio.httpClientAdapter = adapter;
  return ApiClient(origin: 'https://inst.example.com', token: 'mva_tok', dio: dio);
}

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

class _FakeDeliveryApi extends ApiClient {
  _FakeDeliveryApi() : super(origin: 'https://inst.example.com', token: 'mva_tok');
  @override
  Future<Map<String, dynamic>> deliveryAudit(String pid, {String scriptId = ''}) async => {
        'ok': false,
        'total': 1,
        'errors': 1,
        'warnings': 0,
        'total_duration': 5.0,
        'rows': [
          {
            'shot_id': 's9',
            'idx': 0,
            'title': '雨夜重逢',
            'status': 'error',
            'issues': [
              {'level': 'error', 'code': 'no_take', 'message': '还没有已采用成片'},
            ],
          }
        ],
      };
  @override
  Future<Map<String, dynamic>> readiness(String pid, {String scriptId = ''}) async => {
        'total': 1,
        'ready': 0,
        'blocked': 1,
        'rows': [
          {
            'shot_id': 's9',
            'idx': 0,
            'title': '雨夜重逢',
            'status': 'blocked',
            'gates': [
              {'key': 'prompt', 'name': '提示词', 'status': 'ok', 'note': '已有提示词'},
              {'key': 'output', 'name': '成片校验', 'status': 'wait', 'note': '待出片'},
            ],
          }
        ],
      };
  @override
  Future<Map<String, dynamic>> deliveryTimeline(String pid, {String scriptId = ''}) async => {
        'total_duration': 0.0,
        'clips': [],
        'skipped': [],
      };
  @override
  Future<List<ShotItem>> shots(String pid, {String scriptId = ''}) async => const [ShotItem(id: 's9', idx: 0, title: '雨夜重逢')];
}

Future<GoRouter> _pumpDelivery(WidgetTester tester, {String role = 'operator'}) async {
  tester.view.physicalSize = const Size(1000, 2600);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(() {
    tester.view.resetPhysicalSize();
    tester.view.resetDevicePixelRatio();
  });
  final router = GoRouter(
    initialLocation: '/t',
    routes: [
      GoRoute(path: '/t', builder: (_, __) => Scaffold(body: DeliveryTab(pid: 'p1', scripts: const [ScriptItem(id: 's1', title: '第1集')]))),
      GoRoute(path: '/p/:pid/shot/:sid', builder: (c, s) => Scaffold(body: Text('SHOT_PAGE_${s.pathParameters['pid']}_${s.pathParameters['sid']}'))),
      GoRoute(path: '/tasks', builder: (_, __) => const Scaffold(body: Text('TASKS_PAGE'))),
    ],
  );
  await tester.pumpWidget(ProviderScope(
    overrides: [
      sessionStoreProvider.overrideWithValue(MemorySessionStore()),
      appControllerProvider.overrideWith(() => _FakeAppController(AppState(session: _session(role), booting: false, online: true))),
      apiProvider.overrideWithValue(_FakeDeliveryApi()),
    ],
    child: MaterialApp.router(theme: AppTheme.dark(), routerConfig: router),
  ));
  await tester.pumpAndSettle();
  return router;
}

void main() {
  group('知识库请求格式（与源码核对一致）', () {
    test('上传文档：POST /api/kb/{kid}/docs/upload 传 name + data(dataURL base64) + folder_id', () async {
      final adapter = _FakeAdapter((req) => {'body': {'id': 'd1', 'name': '设定.docx'}});
      final api = _client(adapter);
      final raw = utf8.encode('文档正文 content');
      final dataUrl = 'data:application/octet-stream;base64,${base64Encode(raw)}';
      await api.kbDocUpload('k1', name: '设定.docx', data: dataUrl, folderId: 'f1');
      final req = adapter.log.single;
      expect(req.method, 'POST');
      expect(req.path, '/api/kb/k1/docs/upload');
      final data = req.data as Map<String, dynamic>;
      expect(data['name'], '设定.docx');
      expect(data['folder_id'], 'f1');
      expect((data['data'] as String).startsWith('data:application/octet-stream;base64,'), isTrue);
      final decoded = base64Decode((data['data'] as String).split(';base64,').last);
      expect(utf8.decode(decoded), '文档正文 content');
    });

    test('编辑文档：PATCH /api/kb/docs/{did} body {name, content}', () async {
      final adapter = _FakeAdapter((req) => {'body': {'id': 'd1'}});
      final api = _client(adapter);
      await api.kbDocPatch('d1', name: '新标题.md', content: '# 新正文');
      final req = adapter.log.single;
      expect(req.method, 'PATCH');
      expect(req.path, '/api/kb/docs/d1');
      expect(req.data, {'name': '新标题.md', 'content': '# 新正文'});
      expect(req.headers['Authorization'], 'Bearer mva_tok');
    });

    test('文件夹 / 回滚 / 绑定接口路径与字段', () async {
      final adapter = _FakeAdapter((req) => {'body': {'ok': true}});
      final api = _client(adapter);
      await api.kbFolderCreate('k1', name: '设定', parentId: 'f0');
      expect(adapter.log.last.path, '/api/kb/k1/folders');
      expect(adapter.log.last.data, {'name': '设定', 'parent_id': 'f0'});

      await api.kbDocRollback('d1', 'v9');
      expect(adapter.log.last.path, '/api/kb/docs/d1/rollback');
      expect(adapter.log.last.data, {'version_id': 'v9'});

      await api.kbBind('k1', 'p1', sync: true);
      expect(adapter.log.last.path, '/api/kb/k1/bind');
      expect(adapter.log.last.data, {'project_id': 'p1', 'sync': true});

      await api.kbDocPatch('d1', folderId: 'f2');
      expect(adapter.log.last.data, {'folder_id': 'f2'});
    });
  });

  group('交付接口路径核对', () {
    test('门禁用 /api/projects/{pid}/readiness（不含 /delivery/readiness）；体检/时间线路径正确', () async {
      final adapter = _FakeAdapter((req) => {'body': {'ok': true}});
      final api = _client(adapter);
      await api.readiness('p1', scriptId: 's1');
      expect(adapter.log.last.path, '/api/projects/p1/readiness');
      expect(adapter.log.last.path.contains('/delivery/readiness'), isFalse);

      await api.deliveryAudit('p1', scriptId: 's1');
      expect(adapter.log.last.path, '/api/projects/p1/delivery/audit');

      await api.deliveryTimeline('p1', scriptId: 's1');
      expect(adapter.log.last.path, '/api/projects/p1/delivery/timeline');

      await api.concatEpisode('s1');
      expect(adapter.log.last.path, '/api/scripts/s1/deliver/concat');
      expect((adapter.log.last.data as Map)['only_accepted'], true);
    });
  });

  group('交付导出 UI', () {
    testWidgets('交付体检带 shot_id 的问题点「去处理」→ 路由到 /p/<pid>/shot/<sid>', (tester) async {
      await _pumpDelivery(tester, role: 'operator');
      expect(find.text('还没有已采用成片'), findsOneWidget);
      expect(find.textContaining('门禁'), findsWidgets);
      // 展开门禁：检查 gate 名称渲染
      expect(find.text('提示词'), findsWidgets);
      await tester.tap(find.text('去处理 →'));
      await tester.pumpAndSettle();
      expect(find.text('SHOT_PAGE_p1_s9'), findsOneWidget);
      // 路由已离开 /t（进入镜头详情）
      expect(find.text('交付体检'), findsNothing);
    });

    testWidgets('operator：拼接按钮可用', (tester) async {
      await _pumpDelivery(tester, role: 'operator');
      final opBtn = tester.widget<FilledButton>(find.widgetWithText(FilledButton, '拼接整集成片（仅已通过审核段）'));
      expect(opBtn.onPressed, isNotNull);
    });

    testWidgets('viewer：拼接按钮禁用并提示角色', (tester) async {
      await _pumpDelivery(tester, role: 'viewer');
      expect(find.text('当前角色不可拼接'), findsOneWidget);
      final vwBtn = tester.widget<FilledButton>(find.widgetWithText(FilledButton, '当前角色不可拼接'));
      expect(vwBtn.onPressed, isNull);
    });
  });
}
