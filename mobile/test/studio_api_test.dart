import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';
import 'package:miseva_mobile/core/network/request_builders.dart';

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
    final status = (res['status'] as int?) ?? 200;
    return ResponseBody.fromString(
      jsonEncode(res['body'] ?? {}),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

ApiClient _client(_FakeAdapter adapter, {void Function(int, String)? onAuth}) {
  final dio = Dio();
  dio.httpClientAdapter = adapter;
  return ApiClient(origin: 'https://inst.example.com', token: 'mva_tok', dio: dio, onAuthOrPayment: onAuth);
}

void main() {
  test('POST /api/images/generate：必带 prompt 与正确 mode，带 Bearer Token', () async {
    final adapter = _FakeAdapter((req) => {'body': {'task_id': 't_img'}});
    final api = _client(adapter);
    final body = buildImageGenerateBody(prompt: '雨夜街头', mode: 'api', providerId: 'pv', model: 'seedream-4', aspect: '16:9');
    final r = await api.imageGenerate(body);
    expect(r['task_id'], 't_img');
    final req = adapter.log.single;
    expect(req.method, 'POST');
    expect(req.path, '/api/images/generate');
    expect(req.headers['Authorization'], 'Bearer mva_tok');
    final data = req.data as Map<String, dynamic>;
    expect(data['prompt'], '雨夜街头');
    expect(data['mode'], 'api');
    expect(data['provider_id'], 'pv');
    expect(data['model'], 'seedream-4');
  });

  test('402 预算拦截：images/generate 返回 402 触发全局回调并带 detail', () async {
    final adapter = _FakeAdapter((req) => {'status': 402, 'body': {'detail': '今日预算已用完'}});
    int? code;
    String detail = '';
    final api = _client(adapter, onAuth: (s, d) {
      code = s;
      detail = d;
    });
    await expectLater(
      () => api.imageGenerate(buildImageGenerateBody(prompt: 'p', mode: 'api', providerId: 'pv', model: 'm')),
      throwsA(isA<ApiException>().having((e) => e.isPaymentRequired, '402', true)),
    );
    expect(code, 402);
    expect(detail, '今日预算已用完');
  });

  test('POST /api/workflows/{wid}/run：studio 块参数映射（ratio/resolution/duration/seed）+ 参考素材', () async {
    final adapter = _FakeAdapter((req) => {'body': {'task_id': 't_wf'}});
    final api = _client(adapter);
    final body = buildVideoStudioRunBody(
      workflowId: 'cinecore-v24',
      prompt: '推进',
      duration: 8,
      ratio: '16:9',
      resolution: '720p',
      seed: 42,
      images: ['/media/video_studio/a.png'],
    );
    final r = await api.runWorkflow('cinecore-v24', body);
    expect(r['task_id'], 't_wf');
    final req = adapter.log.single;
    expect(req.path, '/api/workflows/cinecore-v24/run');
    final data = req.data as Map<String, dynamic>;
    expect(data['prompt'], '推进');
    expect((data['studio'] as Map)['workflowId'], 'cinecore-v24');
    expect((data['studio'] as Map)['ratio'], '16:9');
    expect((data['studio'] as Map)['resolution'], '720p');
    expect((data['studio'] as Map)['duration'], 8);
    expect((data['studio'] as Map)['seed'], 42);
    expect(data['images'], ['/media/video_studio/a.png']);
  });

  test('POST /api/videos/generate（云端 API）：带 duration / provider_id / model / ratio', () async {
    final adapter = _FakeAdapter((req) => {'body': {'task_id': 't_vid'}});
    final api = _client(adapter);
    await api.videosGenerate(buildVideosGenerateBody(prompt: '海边', providerId: 'pv', model: 'seedance', duration: 6, ratio: '9:16', resolution: '720p'));
    final req = adapter.log.single;
    expect(req.path, '/api/videos/generate');
    final data = req.data as Map<String, dynamic>;
    expect(data['prompt'], '海边');
    expect(data['duration'], 6);
    expect(data['provider_id'], 'pv');
    expect(data['model'], 'seedance');
    expect(data['ratio'], '9:16');
  });

  test('POST /api/assets/upload：multipart 字段名严格为 file/kind/project_id/name', () async {
    final adapter = _FakeAdapter((req) => {'body': {'asset': {'id': 'a1'}, 'updated': false}});
    final api = _client(adapter);
    final r = await api.assetUploadBytes(Uint8List.fromList([1, 2, 3, 4]), 'hero.png', kind: 'CHR', projectId: 'p1', name: '女主');
    expect((r['asset'] as Map)['id'], 'a1');
    final req = adapter.log.single;
    expect(req.path, '/api/assets/upload');
    final form = req.data as FormData;
    expect(form.files.length, 1);
    expect(form.files.first.key, 'file');
    expect(form.files.first.value.filename, 'hero.png');
    final fields = Map<String, String>.fromEntries(form.fields);
    expect(fields['kind'], 'CHR');
    expect(fields['project_id'], 'p1');
    expect(fields['name'], '女主');
  });

  test('POST /api/mv/analyze：只传 {asset_id}', () async {
    final adapter = _FakeAdapter((req) => {
          'body': {
            'ok': true,
            'asset_id': 'aud1',
            'name': 'song',
            'duration': 120.5,
            'method': 'silence',
            'segments': [
              {'idx': 1, 'start': 0, 'end': 12.5, 'duration': 12.5},
              {'idx': 2, 'start': 12.5, 'end': 30, 'duration': 17.5},
            ],
          }
        });
    final api = _client(adapter);
    final res = await api.mvAnalyze('aud1');
    expect(res.assetId, 'aud1');
    expect(res.duration, 120.5);
    expect(res.segments.length, 2);
    expect(res.segments.first.end, 12.5);
    final req = adapter.log.single;
    expect(req.path, '/api/mv/analyze');
    final data = req.data as Map<String, dynamic>;
    expect(data, {'asset_id': 'aud1'});
    expect(data.keys.toList(), ['asset_id']);
  });

  test('POST /api/mv/projects：segments 只提交 start/end + 名称/主题/风格', () async {
    final adapter = _FakeAdapter((req) => {'body': {'ok': true, 'project_id': 'mvp1', 'count': 2, 'script_id': 's1'}});
    final api = _client(adapter);
    final segs = [MvSegment(idx: 1, start: 0, end: 4, note: '开场'), MvSegment(idx: 2, start: 4, end: 8)];
    final r = await api.mvCreate(buildMvCreateBody(assetId: 'aud1', segments: segs, name: '雨夜MV', concept: '释怀', style: '冷青'));
    expect(r['project_id'], 'mvp1');
    final req = adapter.log.single;
    expect(req.path, '/api/mv/projects');
    final data = req.data as Map<String, dynamic>;
    expect(data['asset_id'], 'aud1');
    expect(data['name'], '雨夜MV');
    expect(data['segments'], [
      {'start': 0.0, 'end': 4.0},
      {'start': 4.0, 'end': 8.0},
    ]);
  });

  test('视频工坊提示词工具与上传：/api/video-studio/prompt/check、/api/video-studio/upload(kind)', () async {
    final adapter = _FakeAdapter((req) {
      if (req.path == '/api/video-studio/prompt/check') return {'body': {'ok': true, 'issues': []}};
      if (req.path == '/api/video-studio/upload') return {'body': {'url': '/media/video_studio/vs_1.png', 'name': 'a.png', 'kind': 'image', 'size': 3}};
      return {'body': {}};
    });
    final api = _client(adapter);
    final chk = await api.videoStudioPromptCheck({'prompt': 'p', 'workflowId': 'w', 'counts': {'images': 0, 'audios': 0, 'videos': 0}, 'params': {'ratio': '16:9', 'duration': 8}});
    expect(chk['ok'], true);
    expect(adapter.log.first.path, '/api/video-studio/prompt/check');
    expect((adapter.log.first.data as Map)['workflowId'], 'w');

    final up = await api.videoStudioUpload(Uint8List.fromList([1, 2, 3]), 'a.png', kind: 'image');
    expect(up['url'], '/media/video_studio/vs_1.png');
    final req = adapter.log.last;
    expect(req.path, '/api/video-studio/upload');
    final form = req.data as FormData;
    expect(form.files.first.key, 'file');
    expect(Map<String, String>.fromEntries(form.fields)['kind'], 'image');
  });

  test('素材引用与版本接口 URL', () async {
    final adapter = _FakeAdapter((req) => {'body': {'ok': true, 'added': 1, 'skipped': 0}});
    final api = _client(adapter);
    final r = await api.assetQuote(['a1', 'a2'], 'p1');
    expect(r['added'], 1);
    expect(adapter.log.single.path, '/api/assets/quote');
    expect(adapter.log.single.data, {'ids': ['a1', 'a2'], 'project_id': 'p1'});
  });
}
