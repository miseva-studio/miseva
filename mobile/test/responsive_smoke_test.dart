import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:miseva_mobile/app/app_state.dart';
import 'package:miseva_mobile/app/theme.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/network/events_channel.dart';
import 'package:miseva_mobile/core/network/sse.dart';
import 'package:miseva_mobile/core/permissions/permissions.dart';
import 'package:miseva_mobile/core/storage/session_store.dart';
import 'package:miseva_mobile/features/home/home_page.dart';
import 'package:miseva_mobile/features/me/about_page.dart';
import 'package:miseva_mobile/features/me/backup_page.dart';
import 'package:miseva_mobile/features/me/budget_page.dart';
import 'package:miseva_mobile/features/me/dispatch_page.dart';
import 'package:miseva_mobile/features/me/experts_skills_page.dart';
import 'package:miseva_mobile/features/me/me_page.dart';
import 'package:miseva_mobile/features/me/p4_common.dart';
import 'package:miseva_mobile/features/me/providers_page.dart';
import 'package:miseva_mobile/features/me/recipes_page.dart';
import 'package:miseva_mobile/features/me/space_page.dart';
import 'package:miseva_mobile/features/me/status_page.dart';
import 'package:miseva_mobile/features/me/update_page.dart';
import 'package:miseva_mobile/features/me/write_skills_page.dart';
import 'package:miseva_mobile/features/projects/projects_page.dart';
import 'package:miseva_mobile/features/tasks/tasks_page.dart';

/// 多屏溢出巡检用假后端：返回足量「边界脏数据」（超长名称 / 超长错误 / 多标签 / 长列表）。
class _DirtyApi extends ApiClient {
  _DirtyApi() : super(origin: 'https://dirty.example.test', token: 't');

  static const _long = '这是一个非常非常非常长的项目名称用于测试小屏幕下的文字溢出与换行截断行为ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  static final _longEn = 'SuperLongUnbrokenEnglishPromptTokenWithoutAnySpace' * 4;

  @override
  Stream<SseEvent> eventsStream() => const Stream<SseEvent>.empty();

  @override
  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    if (path == '/api/mobile/bootstrap') {
      return {
        'instance': {'name': _long, 'instance_id': 'inst-dirty', 'version': '2.0'},
        'system': {'gpu_name': _long, 'vram_used_mb': 16384, 'vram_total_mb': 32760, 'cpu_percent': 99.5, 'mem_percent': 88.8, 'disk_free_gb': 1.2, 'no_gpu': false},
        'comfy': {'online': true, 'running': 3, 'pending': 5, 'source': 'comfy'},
        'dispatch': {'paused': true},
        'tasks_summary': {'running': 2, 'pending': 5, 'failed_recent': 9, 'done_today': 123},
        'review_pending': 12,
        'recent_projects': List.generate(8, (i) => {
              'id': 'p$i',
              'name': '$_long #$i',
              'cover': '',
              'kind': i.isEven ? 'drama' : 'mv',
              'type': i.isEven ? '短剧' : 'MV',
              'description': _longEn,
              'shot_count': 30,
              'segment_count': 12,
              'adopted_count': 9,
              'updated_at': 1798300000000 + i,
              'created_at': 1798200000000,
            }),
        'recent_assets': List.generate(8, (i) => {
              'id': 'a$i',
              'project_id': 'p1',
              'kind': i.isEven ? 'image' : 'video',
              'name': _long,
              'url': '/api/media/asset/a$i',
              'width': 4096,
              'height': 4096,
              'created_at': 1798200000000,
            }),
        'ts': 1798300000,
        'min_app_version': '1.0.0',
        'app_update_url': '',
      };
    }
    if (path == '/api/projects') {
      return List.generate(12, (i) => {
            'id': 'p$i',
            'name': '$_long #$i',
            'cover': '',
            'description': _longEn,
            'shot_count': i,
            'segment_count': i,
            'adopted_count': i,
            'updated_at': 1798300000000,
            'created_at': 1798200000000,
          });
    }
    if (path == '/api/tasks') {
      return List.generate(25, (i) => {
            'id': 't$i',
            'project_id': 'p1',
            'type': 'vedio-generation-long-type-$i',
            'status': ['running', 'pending', 'done', 'failed'][i % 4],
            'progress': i * 3,
            'payload': '{"name":"$_long"}',
            'name': '$_long #$i',
            'error': 'x' * 500,
            'created_at': 1798300000000,
            'updated_at': 1798300000000,
          });
    }
    if (path == '/api/settings') {
      return {
        'app': {'name': '觅映', 'version': '2.0.0-long-version-info', 'update_manifest': 'https://example.com/very/long/update/manifest/url/here/update-manifest.json'},
        'active_llm': {'provider_id': 'prov-long-id-1234567890', 'model': _longEn},
        'purposes': {for (var i = 0; i < 12; i++) 'purpose_key_$i': {'provider_id': 'prov-$i', 'model': _longEn}},
      };
    }
    if (path == '/api/mobile/app-update') {
      return {'ok': true, 'manifest_url': 'https://example.com/very/long/path/to/app/version.json', 'min_app_version': '1.0.0', 'ios_url': 'https://apps.apple.com/app/id0123456789'};
    }
    if (path == '/api/providers') {
      return List.generate(8, (i) => {
            'id': 'prov-$i',
            'name': '$_long 服务商 #$i',
            'kind': ['llm', 'image', 'video', 'audio'][i % 4],
            'base_url': 'https://very-long-subdomain.api-provider-example.com/v1/chat/completions/$i',
            'api_key': 'sk-***1234',
            'models': List.generate(12, (j) => '$_longEn-model-$j'),
            'enabled': i.isEven ? 1 : 0,
            'test_ok': i % 3 == 0 ? 'ok' : 'fail',
            'test_at': 1798300000000,
          });
    }
    if (path == '/api/space/status') {
      return {
        'disk': {'total': 32212254720, 'used': 31000000000, 'free': 1212254720},
        'tops': List.generate(14, (i) => {'name': 'very-long-directory-name-number-$i-with-extra-text', 'kind': 'dir', 'bytes': 1024 * 1024 * (200 - i * 7)}),
        'data_dir': '/opt/aistudio/data/very/long/path/that/keeps/going',
        'total_bytes': 1123456789,
      };
    }
    if (path == '/api/space/scan') {
      return {
        'candidates': List.generate(12, (i) => {'rel': 'assets/project_$i/$_longEn-file-$i.png', 'kind': ['orphan', 'tmp', 'thumb'][i % 3], 'bytes': 1024 * (i + 1), 'reason': '未被素材库 / 采用成片 / 资产卡 / 画布 / 分镜 / 剧本 / 项目引用的孤儿文件'}),
        'count': 12,
        'total_bytes': 123456,
        'by_kind': {'orphan': 1000, 'tmp': 2000, 'thumb': 3000},
      };
    }
    if (path == '/api/budget/summary') {
      return {'today_spent': 12345.67, 'month_spent': 98765.43, 'total_spent': 1234567.89};
    }
    if (path == '/api/budget/settings') {
      return {'enabled': true, 'daily_limit': 999999.99, 'auto_stop': true, 'note': _long};
    }
    if (path == '/api/budget/ledger') {
      return {
        'items': List.generate(60, (i) => {'ts': 1798300000000 - i * 60000, 'model': '$_longEn-model-$i', 'provider': _long, 'cost': i * 0.123456, 'note': _long, 'project_name': _long}),
      };
    }
    if (path == '/api/web-search/settings') {
      return {'provider': 'custom', 'base_url': 'https://very-long-search-endpoint.example.com/api/v1/search?q={query}&limit=20', 'api_key': 'sk-***9999', 'extra': {for (var i = 0; i < 10; i++) 'k$i': _longEn}};
    }
    if (path == '/api/academic-network') {
      return {'enabled': true, 'available': true, 'scope': 'github/huggingface', 'hf_endpoint': 'https://hf-mirror.com', 'note': _long};
    }
    if (path == '/api/recipes/manage') {
      final rows = List.generate(10, (i) => {'id': 'rec-$i', 'kind': 'camera', 'name': '$_long 配方 #$i', 'zh': _longEn, 'builtin': i.isEven, 'overridden': i % 3 == 0, 'disabled': i == 2, 'source': 'builtin'});
      return {'ok': true, 'byKind': {'camera': rows, 'acting': rows, 'relation': rows, 'lighting': rows, 'composition': rows}, 'revision': 3};
    }
    if (path == '/api/recipes/compat') {
      return {'ok': true, 'tags': List.generate(8, (i) => {'id': 'tag-$i', 'label': '画风标签 $_long', 'recipeIds': ['rec-1', 'rec-2']}), 'rules': List.generate(6, (i) => {'id': 'rule_$i', 'enabled': true, 'aesthetic': 'aesthetic-$i', 'skipTags': ['tag-1', 'tag-2']}), 'note': _long};
    }
    if (path == '/api/write-skills') {
      final skills = List.generate(14, (i) => {'id': i.isEven ? 'builtin:$i' : 'u:$i', 'kind': ['base', 'resident', 'author', 'auto', 'scene', 'mv'][i % 6], 'mode': ['on', 'auto', 'off'][i % 3], 'priority': 90 - i, 'name': '$_long 写法规则 #$i', 'summary': _longEn, 'body': _longEn, 'triggers': {}});
      return {'kinds': [for (final k in ['base', 'resident', 'author', 'auto', 'scene', 'mv']) {'key': k, 'label': '类别 $k'}], 'skills': skills};
    }
    if (path == '/api/write-skills/effective') {
      return {'modes': {'builtin:0': 'on'}, 'layers': {}, 'skills': []};
    }
    if (path == '/api/experts') {
      return List.generate(10, (i) => {'id': 'e$i', 'name': '$_long 专家 #$i', 'descr': _longEn, 'copy_policy': 'copy', 'allow_download': 1, 'skills': i, 'created_at': 1798200000000});
    }
    if (path == '/api/system/status') {
      return {
        'gpu': {'name': 'NVIDIA GeForce RTX 4080 SUPER Very Long GPU Name For Overflow Test', 'used_mb': 30000, 'total_mb': 32760, 'mem_used_mb': 30000, 'mem_total_mb': 32760},
        'no_gpu': false,
        'cpu': {'percent': 99.99, 'cores': 16},
        'comfy': {'online': true, 'url': 'http://127.0.0.1:6008', 'public_url': 'https://secret.example.com', 'pid': 1234, 'version': '0.50.0-long', 'switching': '', 'switch_state': 'idle', 'install': {}},
        'queue': {'running': 2, 'pending': 3, 'source': 'comfy'},
        'models': {'ready': 3, 'total': 3, 'providers': 5},
        'version': '2.0.0',
        'academic': true,
        'academic_ok': true,
        'academic_available': true,
        'academic_scope': 'github/huggingface',
        'hf_endpoint': 'https://hf-mirror.com',
        'mem': {'percent': 77.7},
        'disk': {'total_gb': 30, 'used_gb': 29.5, 'free_gb': 0.5},
        'tasks': {'running': 2, 'pending': 3, 'done': 100, 'failed': 20},
        'core': {'version': '1.0.0', 'ok': true, 'files': _longEn},
        'app': {'pid': 1},
      };
    }
    if (path == '/api/local-ai/status') {
      return {'ok': true, 'models': List.generate(5, (i) => {'name': '$_longEn-model-$i', 'loaded': i.isEven, 'vram_mb': 4096, 'note': _long})};
    }
    if (path == '/api/comfy/live') {
      return {'running': true, 'progress': 88, 'node': _longEn, 'prompt_id': 'abc', 'latents': List.generate(8, (i) => i)};
    }
    if (path == '/api/core/status') {
      return {'version': '1.0.0', 'ok': true, 'items': List.generate(6, (i) => {'file': '$_longEn-$i.py', 'ok': true, 'sha256': 'a' * 64})};
    }
    if (path == '/api/services') {
      return {'services': List.generate(8, (i) => {'id': 'svc-$i', 'name': '$_long 服务 #$i', 'status': 'running', 'endpoint': 'http://127.0.0.1:60$i', 'note': _longEn}), 'generatedAt': '2026-12-29T00:00:00Z'};
    }
    if (path == '/api/backup/list') {
      return {
        'items': List.generate(12, (i) => {'name': 'miseva-data-2026122${i % 9}-very-long-backup-filename-extra-$i.tgz', 'kind': i.isEven ? 'data' : 'media', 'bytes': 1024 * 1024 * (i + 1), 'created_at': 1798300000000 - i * 3600000}),
        'settings': {'auto': true, 'intervalH': 24, 'keep': 5, 'includeMedia': true, 'includeKey': true, 'lastAt': 1798300000000, 'lastError': _longEn},
      };
    }
    if (path == '/api/update/backups') {
      return {'items': List.generate(8, (i) => {'id': 'upg-$i', 'version': '2.0.$i', 'created_at': 1798300000000 - i * 3600000, 'note': _longEn})};
    }
    if (path == '/api/dispatch/state') {
      return {
        'ok': true,
        'paused': true,
        'pausedAt': 1798300000000,
        'pauseNote': _long,
        'maxGpuJobs': 4,
        'priority': ['video', 'image', 'audio', 'workflow'],
        'active': List.generate(3, (i) => {'id': 'a$i'}),
        'waiting': List.generate(6, (i) => {'id': 'w$i'}),
        'tasks': List.generate(15, (i) => {'id': 't$i', 'project_id': 'p1', 'type': 'video-generation-long-type-$i', 'status': i < 4 ? 'running' : 'pending', 'progress': i * 5, 'name': '$_long #$i', 'kind': 'video', 'created_at': 1798300000000}),
        'counts': {'running': 4, 'pending': 11, 'done': 120, 'failed': 7, 'cancelled': 3},
        'comfy': {'online': true, 'running': 2, 'pending': 3, 'url': 'http://127.0.0.1:6008'},
        'rules': {},
        'at': 1798300000000,
      };
    }
    if (path == '/api/dispatch/rules') {
      return {'ok': true, 'rules': {'paused': true, 'max_gpu_jobs': 4, 'priority': ['video', 'image'], 'autocheck': {'enabled': true, 'interval_min': 30}}, 'kinds': {}, 'defaults': {}, 'catalog': {}, 'groups': []};
    }
    if (path == '/api/dispatch/autocheck/last') {
      return {'ok': true, 'at': 1798300000000, 'scope': 'all', 'projects': List.generate(3, (i) => {'id': 'p$i', 'name': '$_long 项目 #$i', 'issues': List.generate(5, (j) => {'severity': 'warn', 'rule': 'r$j', 'message': _longEn})})};
    }
    if (path == '/api/dispatch/skill-suggestions') {
      return {'ok': true, 'generated': true, 'items': List.generate(4, (i) => {'project_id': 'p$i', 'project_name': '$_long 项目 #$i', 'skills': List.generate(3, (j) => {'id': 'skill-$j', 'name': '$_long 技能 #$j', 'summary': _longEn, 'count': 5, 'from_rules': ['规则一很长很长', '规则二很长很长']}), 'already_on': []}), 'total': 12};
    }
    return <String, dynamic>{};
  }

  @override
  Future<dynamic> postConfirmed(String path, [dynamic body]) async => <String, dynamic>{'ok': true};
}

class _FixedAppController extends AppController {
  final AppState _initial;
  _FixedAppController(this._initial);

  @override
  AppState build() => _initial;
}

AppState _ownerState() => AppState(
      session: const AppSession(
        origin: 'https://dirty.example.test',
        instanceId: 'inst-dirty',
        instanceName: '这是一个非常非常长的实例名称用于测试溢出ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
        token: 'tok',
        deviceId: 'dev1',
        role: 'owner',
        deviceName: '测试机（超长设备名用于小屏溢出检查）',
        platform: 'android',
      ),
      booting: false,
      online: true,
      minAppVersion: '0.0.0',
    );

Future<void> _pumpPage(WidgetTester tester, Widget page, Size size, {bool settle = true}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1.0;
  final api = _DirtyApi();
  await tester.pumpWidget(ProviderScope(
    overrides: [
      sessionStoreProvider.overrideWithValue(MemorySessionStore()),
      appControllerProvider.overrideWith(() => _FixedAppController(_ownerState())),
      apiProvider.overrideWithValue(api),
      eventsChannelProvider.overrideWith((ref) => EventsChannel(api)),
      permissionsProvider.overrideWithValue(const Permissions(Permissions.owner)),
    ],
    child: MaterialApp(theme: AppTheme.dark(), home: page),
  ));
  if (settle) {
    await tester.pumpAndSettle(const Duration(milliseconds: 50));
  } else {
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 80));
    }
  }
  // 允许偶发的迟到 setState 帧，但必须没有布局溢出等异常
  final ex = tester.takeException();
  expect(ex, isNull, reason: '页面 ${page.runtimeType} 在 ${size.width.toInt()}x${size.height.toInt()} 下抛出异常：$ex');
  // 卸载以释放页面内定时器 / SSE（Dispatch/Tasks 有 5s 周期 Timer）
  await tester.pumpWidget(const SizedBox.shrink());
  await tester.pump();
  tester.view.resetPhysicalSize();
  tester.view.resetDevicePixelRatio();
}

final _pages = <String, Widget Function()>{
  'HomePage': () => const HomePage(),
  'ProjectsPage': () => const ProjectsPage(),
  'TasksPage': () => const TasksPage(),
  'MePage': () => const MePage(),
  'AboutPage': () => const AboutPage(),
  'ProvidersPage': () => const ProvidersPage(),
  'SpacePage': () => const SpacePage(),
  'BudgetPage': () => const BudgetPage(),
  'WebSearchSettingsPage': () => const WebSearchSettingsPage(),
  'RecipesPage': () => const RecipesPage(),
  'WriteSkillsPage': () => const WriteSkillsPage(),
  'ExpertsPage': () => const ExpertsPage(),
  'StatusPage': () => const StatusPage(),
  'BackupPage': () => const BackupPage(),
  'UpdatePage': () => const UpdatePage(),
  'DispatchPage': () => const DispatchPage(),
};

void main() {
  const sizes = <Size>[
    Size(320, 568), // 极小屏（重点）
    Size(360, 640), // 常见安卓紧凑屏
    Size(390, 844), // 主流大屏
    Size(768, 1024), // 平板竖屏
  ];

  for (final entry in _pages.entries) {
    for (final size in sizes) {
      testWidgets('${entry.key} @ ${size.width.toInt()}x${size.height.toInt()} 无溢出/无未捕获异常', (tester) async {
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
          tester.view.resetViewInsets();
        });
        await _pumpPage(tester, entry.value(), size, settle: entry.key != 'DispatchPage' && entry.key != 'TasksPage');
      });
    }
  }

  testWidgets('320x568 软键盘弹起时底部输入面板不溢出（showAppSheet + TextField）', (tester) async {
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
      tester.view.resetViewInsets();
    });
    final api = _DirtyApi();
    await tester.pumpWidget(ProviderScope(
      overrides: [
        sessionStoreProvider.overrideWithValue(MemorySessionStore()),
        appControllerProvider.overrideWith(() => _FixedAppController(_ownerState())),
        apiProvider.overrideWithValue(api),
        eventsChannelProvider.overrideWith((ref) => EventsChannel(api)),
        permissionsProvider.overrideWithValue(const Permissions(Permissions.owner)),
      ],
      child: MaterialApp(
        theme: AppTheme.dark(),
        home: Builder(
          builder: (ctx) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () => showAppSheet<void>(
                  ctx,
                  title: '带输入框的底部面板（小屏 + 软键盘）',
                  child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    TextField(decoration: p4InputDecoration('很长的输入项名称用于测试小屏宽度下是否溢出ABCDEFGHIJKLMNOPQRSTUVWXYZ'), maxLines: 3),
                    const SizedBox(height: 12),
                    FilledButton(onPressed: () {}, child: const Text('确认提交按钮')),
                  ]),
                ),
                child: const Text('打开面板'),
              ),
            ),
          ),
        ),
      ),
    ));
    await tester.tap(find.text('打开面板'));
    await tester.pumpAndSettle();
    expect(find.text('确认提交按钮'), findsOneWidget);
    // 模拟软键盘弹起（逻辑 320 高度）
    tester.view.viewInsets = const FakeViewPadding(bottom: 320);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 200));
    expect(tester.takeException(), isNull);
    expect(find.text('确认提交按钮'), findsOneWidget);
    // 按钮应仍在可视区（不被键盘完全顶出屏幕）
    final rect = tester.getRect(find.text('确认提交按钮'));
    expect(rect.bottom, lessThanOrEqualTo(568));
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });
}
