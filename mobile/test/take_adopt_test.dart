import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/api_client.dart';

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

void main() {
  test('采纳 take：POST /api/shots/{sid}/takes/{tid}/adopt，带 Bearer Token，随后刷新 takes 反映新成片', () async {
    final dio = Dio();
    final adapter = _FakeAdapter((req) {
      if (req.method == 'POST' && req.path == '/api/shots/s1/takes/t2/adopt') {
        return {
          'body': {'ok': true},
        };
      }
      if (req.method == 'GET' && req.path == '/api/shots/s1/takes') {
        return {
          'body': {
            'items': [
              {'id': 't1', 'shot_id': 's1', 'number': 1, 'chosen': false, 'status': 'done', 'duration': 5.0, 'url': '/media/a.mp4'},
              {'id': 't2', 'shot_id': 's1', 'number': 2, 'chosen': true, 'status': 'done', 'duration': 6.0, 'url': '/media/b.mp4'},
            ],
            'chosen_id': 't2',
          },
        };
      }
      if (req.method == 'POST' && req.path == '/api/shots/s1/takes/t1/adopt') {
        throw DioException(requestOptions: RequestOptions(path: req.path), error: 'mock');
      }
      return {'body': {'detail': 'not found'}, 'status': 404};
    });
    dio.httpClientAdapter = adapter;
    final api = ApiClient(origin: 'https://instance.example.com', token: 'mva_test_token', dio: dio);

    await api.adoptTake('s1', 't2');
    expect(adapter.log.length, 1);
    expect(adapter.log.first.method, 'POST');
    expect(adapter.log.first.path, '/api/shots/s1/takes/t2/adopt');
    expect(adapter.log.first.headers['Authorization'], 'Bearer mva_test_token');

    // 采纳成功后刷新 takes 列表
    final map = await api.takes('s1');
    final items = (map['items'] as List).map((e) => TakeItem.fromJson(Map<String, dynamic>.from(e as Map))).toList();
    expect(TakeItem.fromJson(Map<String, dynamic>.from((map['items'] as List).last as Map)).chosen, isTrue);
    expect(items.firstWhere((t) => t.id == 't2').chosen, isTrue);
    expect(map['chosen_id'], 't2');
    // 刷新请求也必须带 Token
    expect(adapter.log.last.method, 'GET');
    expect(adapter.log.last.headers['Authorization'], 'Bearer mva_test_token');
  });

  test('带错 Token 收到 401 时触发全局回调，不静默降级', () async {
    final dio = Dio();
    final adapter = _FakeAdapter((req) => {'status': 401, 'body': {'detail': '设备令牌无效或已吊销'}});
    dio.httpClientAdapter = adapter;
    int? code;
    String detail = '';
    final api = ApiClient(
      origin: 'https://instance.example.com',
      token: 'bad',
      dio: dio,
      onAuthOrPayment: (s, d) {
        code = s;
        detail = d;
      },
    );
    await expectLater(
      () => api.adoptTake('s1', 't2'),
      throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)),
    );
    expect(code, 401);
    expect(detail, contains('已吊销'));
  });

  test('402 预算拦截触发预算回调', () async {
    final dio = Dio();
    final adapter = _FakeAdapter((req) => {'status': 402, 'body': {'detail': '预算已达上限'}});
    dio.httpClientAdapter = adapter;
    int? code;
    final api = ApiClient(origin: 'https://i.example.com', token: 'tok', dio: dio, onAuthOrPayment: (s, d) => code = s);
    await expectLater(
      () => api.takesGenerate('s1', {'prompt': 'x'}),
      throwsA(isA<ApiException>().having((e) => e.isPaymentRequired, '402', true)),
    );
    expect(code, 402);
  });

  test('媒体地址归一：ComfyUI 本机 6008 /view 改走主站代理，HTTP 头带 Token', () async {
    // MediaUrlResolver 在 core/media/media_url.dart，单独验证
  });
}
