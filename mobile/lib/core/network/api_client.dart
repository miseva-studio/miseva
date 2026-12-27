import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../models/models.dart';
import 'request_builders.dart';
import 'sse.dart';

class ApiException implements Exception {
  final int status;
  final String message;
  const ApiException(this.status, this.message);

  bool get isUnauthorized => status == 401;
  bool get isPaymentRequired => status == 402;
  bool get isForbidden => status == 403;
  bool get isNetwork => status == 0;

  @override
  String toString() => message;
}

/// 觅映 REST / SSE 客户端。baseUrl 为当前实例 origin（结尾无 `/`），自动注入 Bearer Token。
class ApiClient {
  final String origin;
  final String token;
  final Dio _dio;
  final void Function(int status, String detail)? onAuthOrPayment;

  ApiClient({required this.origin, required this.token, Dio? dio, this.onAuthOrPayment}) : _dio = dio ?? Dio() {
    _dio.options.baseUrl = origin;
    _dio.options.connectTimeout = const Duration(seconds: 15);
    _dio.options.receiveTimeout = const Duration(seconds: 30);
    _dio.options.sendTimeout = const Duration(seconds: 30);
    _dio.options.headers['Accept'] = 'application/json';
    _dio.interceptors.add(InterceptorsWrapper(
      onRequest: (options, handler) {
        if (token.isNotEmpty && !options.path.startsWith('/api/auth/pair')) {
          options.headers['Authorization'] = 'Bearer $token';
        }
        handler.next(options);
      },
    ));
  }

  Map<String, String> get authHeaders => token.isEmpty ? const {} : {'Authorization': 'Bearer $token'};

  String absolute(String path) {
    if (path.startsWith('http://') || path.startsWith('https://')) return path;
    if (path.startsWith('/')) return '$origin$path';
    return '$origin/$path';
  }

  Never _fail(DioException e, String path) {
    final res = e.response;
    final status = res?.statusCode ?? 0;
    dynamic data = res?.data;
    if (data is String && data.trim().isNotEmpty) {
      try {
        data = jsonDecode(data);
      } catch (_) {}
    }
    String detail = '';
    if (data is Map && data['detail'] != null) {
      final d = data['detail'];
      detail = d is String ? d : jsonEncode(d);
    } else if (status == 0) {
      detail = '网络连接失败，请检查网络后重试';
    } else {
      detail = e.message ?? '请求失败（HTTP $status）';
    }
    if ((status == 401 || status == 402) && !path.startsWith('/api/auth/pair') && !path.startsWith('/api/auth/login-web')) {
      onAuthOrPayment?.call(status, detail);
    }
    throw ApiException(status, detail);
  }

  Future<dynamic> _send(Future<Response<dynamic>> Function() run, String path) async {
    try {
      final r = await run();
      return r.data;
    } on DioException catch (e) {
      _fail(e, path);
    }
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) => _send(() => _dio.get(path, queryParameters: query), path);
  Future<dynamic> post(String path, [dynamic body]) => _send(() => _dio.post(path, data: body ?? {}), path);
  Future<dynamic> patch(String path, [dynamic body]) => _send(() => _dio.patch(path, data: body ?? {}), path);
  Future<dynamic> delete(String path) => _send(() => _dio.delete(path), path);

  Future<dynamic> uploadMultipart(String path, {required String fileField, required String filePath, String? filename, Map<String, dynamic>? fields}) async {
    final map = <String, dynamic>{fileField: await MultipartFile.fromFile(filePath, filename: filename)};
    fields?.forEach((k, v) {
      if (v != null) map[k] = v.toString();
    });
    final form = FormData.fromMap(map);
    return _send(
      () => _dio.post(path, data: form, options: Options(sendTimeout: const Duration(seconds: 120), receiveTimeout: const Duration(seconds: 120))),
      path,
    );
  }

  // ---------------- SSE ----------------
  Stream<SseEvent> _sse(Future<Response<ResponseBody>> Function() run) {
    late StreamController<SseEvent> ctrl;
    StreamSubscription<List<int>>? sub;
    ctrl = StreamController<SseEvent>(
      onListen: () async {
        try {
          final resp = await run();
          final body = resp.data;
          if (body == null) {
            if (!ctrl.isClosed) await ctrl.close();
            return;
          }
          final parser = SseParser((ev) {
            if (!ctrl.isClosed) ctrl.add(ev);
          });
          sub = body.stream.listen(
            (chunk) => parser.addBytes(chunk),
            onError: (Object e) {
              if (!ctrl.isClosed) ctrl.addError(e);
            },
            onDone: () {
              parser.close();
              if (!ctrl.isClosed) ctrl.close();
            },
            cancelOnError: true,
          );
        } catch (e) {
          if (!ctrl.isClosed) {
            ctrl.addError(e is ApiException ? e : ApiException(0, e.toString()));
            await ctrl.close();
          }
        }
      },
      onCancel: () async {
        await sub?.cancel();
      },
    );
    return ctrl.stream;
  }

  Stream<SseEvent> chatStream(Map<String, dynamic> body) => _sse(() => _dio.post<ResponseBody>(
        '/api/chat',
        data: body,
        options: Options(responseType: ResponseType.stream, receiveTimeout: const Duration(hours: 12), headers: {'Accept': 'text/event-stream'}),
      ));

  Stream<SseEvent> eventsStream() => _sse(() => _dio.get<ResponseBody>(
        '/api/events',
        options: Options(responseType: ResponseType.stream, receiveTimeout: const Duration(hours: 12), headers: {'Accept': 'text/event-stream'}),
      ));

  // ---------------- 鉴权 / 实例 ----------------
  Future<Map<String, dynamic>> authMe() async => asMap(await get('/api/auth/me'));
  Future<void> authLogout() async {
    await post('/api/auth/logout', {});
  }

  Future<Map<String, dynamic>> loginWeb(String password) async => asMap(await post('/api/auth/login-web', {'password': password}));
  Future<List<DeviceItem>> devices() async {
    final r = await get('/api/auth/devices');
    return asMapList(asMap(r)['items']).map(DeviceItem.fromJson).toList();
  }

  Future<void> revokeDevice(String did) async {
    await post('/api/auth/devices/$did/revoke', {});
  }

  Future<Map<String, dynamic>> patchDevice(String did, {String? name, String? role}) async {
    final b = <String, dynamic>{};
    if (name != null) b['name'] = name;
    if (role != null) b['role'] = role;
    return asMap(await patch('/api/auth/devices/$did', b));
  }

  Future<Map<String, dynamic>> pushRegister({required String pushToken, required String channel}) async =>
      asMap(await post('/api/mobile/push/register', {'push_token': pushToken, 'channel': channel}));

  // ---------------- 移动端聚合 ----------------
  Future<BootstrapData> bootstrap() async => BootstrapData.fromJson(asMap(await get('/api/mobile/bootstrap')));
  Future<Map<String, dynamic>> projectSummary(String pid) async => asMap(await get('/api/mobile/project-summary/$pid'));
  Future<Map<String, dynamic>> reviewQueue({String projectId = '', int limit = 50, int offset = 0}) async =>
      asMap(await get('/api/mobile/review-queue', query: {'project_id': projectId, 'limit': limit, 'offset': offset}));

  // ---------------- 项目 ----------------
  Future<List<ProjectItem>> projects() async {
    final r = await get('/api/projects');
    return asMapList(r).map(ProjectItem.fromJson).toList();
  }

  Future<Map<String, dynamic>> createProject({required String name, String description = '', String cover = ''}) async =>
      asMap(await post('/api/projects', {'name': name, 'description': description, 'cover': cover}));
  Future<Map<String, dynamic>> updateProject(String pid, Map<String, dynamic> body) async => asMap(await patch('/api/projects/$pid', body));
  Future<void> deleteProject(String pid) async {
    await delete('/api/projects/$pid');
  }

  Future<Map<String, dynamic>> wizardOutline(Map<String, dynamic> body) async => asMap(await post('/api/wizard/outline', body));
  Future<Map<String, dynamic>> wizardScript(Map<String, dynamic> body) async => asMap(await post('/api/wizard/script', body));
  Future<Map<String, dynamic>> wizardCreate(Map<String, dynamic> body) async => asMap(await post('/api/wizard/create', body));
  Future<Map<String, dynamic>> uploadScriptFile(String filePath) async =>
      asMap(await uploadMultipart('/api/uploads/script', fileField: 'file', filePath: filePath));

  /// 上传剧本文档（系统选择器返回字节，兼容 Android content URI 无真实路径的情况）
  Future<Map<String, dynamic>> uploadScriptBytes(Uint8List bytes, String filename) async {
    final form = FormData.fromMap({'file': MultipartFile.fromBytes(bytes, filename: filename)});
    return asMap(await _send(
      () => _dio.post('/api/uploads/script', data: form, options: Options(sendTimeout: const Duration(seconds: 120), receiveTimeout: const Duration(seconds: 120))),
      '/api/uploads/script',
    ));
  }

  // ---------------- 剧本 / 分段 ----------------
  Future<List<ScriptItem>> scripts(String pid) async {
    final r = await get('/api/projects/$pid/scripts');
    return asMapList(r).map(ScriptItem.fromJson).toList();
  }

  Future<ScriptItem> script(String sid) async => ScriptItem.fromJson(asMap(await get('/api/scripts/$sid')));
  Future<ScriptItem> createScript(String pid, {required String title, required String content}) async =>
      ScriptItem.fromJson(asMap(await post('/api/projects/$pid/scripts', {'title': title, 'content': content})));
  Future<ScriptItem> patchScript(String sid, {String? title, String? content}) async {
    final b = <String, dynamic>{};
    if (title != null) b['title'] = title;
    if (content != null) b['content'] = content;
    return ScriptItem.fromJson(asMap(await patch('/api/scripts/$sid', b)));
  }

  Future<void> deleteScript(String sid) async {
    await delete('/api/scripts/$sid');
  }

  Future<Map<String, dynamic>> checkScript(String pid, {String scriptId = '', required String content}) async =>
      asMap(await post('/api/projects/$pid/scripts/check', {'script_id': scriptId, 'content': content}));
  Future<List<Map<String, dynamic>>> scriptHistory(String pid, {String scriptId = ''}) async {
    final r = await get('/api/projects/$pid/script-history', query: scriptId.isEmpty ? null : {'script_id': scriptId});
    return asMapList(r);
  }

  Future<Map<String, dynamic>> scriptDiff(String sid) async => asMap(await get('/api/scripts/$sid/diff'));
  Future<Map<String, dynamic>> generateSegments(String sid) async => asMap(await post('/api/scripts/$sid/segments/generate', {}));
  Future<List<SegmentItem>> segments(String pid) async {
    final r = await get('/api/projects/$pid/segments');
    return asMapList(r).map(SegmentItem.fromJson).toList();
  }

  Future<SegmentItem> createSegment(String sid, {required String content, String title = '', int duration = 0, String afterId = ''}) async =>
      SegmentItem.fromJson(asMap(await post('/api/scripts/$sid/segments', {'content': content, 'title': title, 'duration': duration, 'after_id': afterId})));
  Future<SegmentItem> patchSegment(String gid, {String? title, String? content, int? duration, String? status, int? idx}) async {
    final b = <String, dynamic>{};
    if (title != null) b['title'] = title;
    if (content != null) b['content'] = content;
    if (duration != null) b['duration'] = duration;
    if (status != null) b['status'] = status;
    if (idx != null) b['idx'] = idx;
    return SegmentItem.fromJson(asMap(await patch('/api/segments/$gid', b)));
  }

  Future<void> deleteSegment(String gid) async {
    await delete('/api/segments/$gid');
  }

  Future<Map<String, dynamic>> splitSegment(String gid, {required int offset}) async => asMap(await post('/api/segments/$gid/split', {'offset': offset}));
  Future<Map<String, dynamic>> mergeNextSegment(String gid) async => asMap(await post('/api/segments/$gid/merge-next', {}));
  Future<Map<String, dynamic>> moveSegment(String gid, {required int dir}) async => asMap(await post('/api/segments/$gid/move', {'dir': dir}));
  Future<Map<String, dynamic>> duplicateSegment(String gid) async => asMap(await post('/api/segments/$gid/duplicate', {}));
  Future<List<Map<String, dynamic>>> segmentArchives(String pid) async => asMapList(await get('/api/projects/$pid/segment-archives'));
  Future<Map<String, dynamic>> createSegmentArchive(String sid, {String note = ''}) async => asMap(await post('/api/scripts/$sid/segment-archives', {'note': note}));
  Future<Map<String, dynamic>> restoreSegmentArchive(String aid) async => asMap(await post('/api/segment-archives/$aid/restore', {}));
  Future<void> deleteSegmentArchive(String aid) async {
    await delete('/api/segment-archives/$aid');
  }

  // ---------------- 分镜 / 提示词 ----------------
  Future<List<ShotItem>> shots(String pid, {String scriptId = ''}) async {
    final r = await get('/api/projects/$pid/shots', query: scriptId.isEmpty ? null : {'script_id': scriptId});
    return asMapList(r).map(ShotItem.fromJson).toList();
  }

  Future<ShotItem> shot(String sid) async => ShotItem.fromJson(asMap(await get('/api/shots/$sid/director')));
  Future<Map<String, dynamic>> directorGet(String sid) async => asMap(await get('/api/shots/$sid/director'));
  Future<Map<String, dynamic>> directorPatch(String sid, Map<String, dynamic> body) async => asMap(await patch('/api/shots/$sid/director', body));
  Future<Map<String, dynamic>> patchShot(String sid, {String? prompt, Map<String, dynamic>? slots}) async {
    final b = <String, dynamic>{};
    if (prompt != null) b['prompt'] = prompt;
    if (slots != null) b['slots'] = slots;
    return asMap(await patch('/api/shots/$sid', b));
  }

  Future<Map<String, dynamic>> promptGenerate(String sid, {String instruction = ''}) async =>
      asMap(await post('/api/shots/$sid/prompt/generate', {'instruction': instruction}));
  Future<Map<String, dynamic>> promptCheck(String sid) async => asMap(await post('/api/shots/$sid/prompt/check', {}));
  Future<Map<String, dynamic>> promptFix(String sid) async => asMap(await post('/api/shots/$sid/prompt/fix', {}));
  Future<Map<String, dynamic>> promptTranslate(String sid) async => asMap(await post('/api/shots/$sid/prompt/translate', {}));
  Future<Map<String, dynamic>> promptBasis(String sid) async => asMap(await get('/api/shots/$sid/prompt/basis'));
  Future<List<PromptVersion>> promptVersions(String sid) async {
    final r = await get('/api/shots/$sid/prompt/versions');
    return asMapList(r).map(PromptVersion.fromJson).toList();
  }

  Future<Map<String, dynamic>> promptRestore(String sid, String versionId) async => asMap(await post('/api/shots/$sid/prompt/restore', {'version_id': versionId}));

  // ---------------- 批量 / 转场 / 预算 ----------------
  Future<Map<String, dynamic>> batchPromptGenerate(String sid, List<String> shotIds, {String scope = 'need'}) async =>
      asMap(await post('/api/scripts/$sid/batch/prompt-generate', {'shot_ids': shotIds, 'scope': scope}));
  Future<dynamic> transitions(String pid) async => get('/api/projects/$pid/transitions');
  Future<Map<String, dynamic>> budgetSummary() async => asMap(await get('/api/budget/summary'));
  Future<Map<String, dynamic>> budgetSettings() async => asMap(await get('/api/budget/settings'));

  // ---------------- Takes / 关键帧 / 局部重拍 ----------------
  Future<Map<String, dynamic>> takes(String sid) async => asMap(await get('/api/shots/$sid/takes'));
  Future<Map<String, dynamic>> takesGenerate(String sid, Map<String, dynamic> body) async => asMap(await post('/api/shots/$sid/takes/generate', body));
  Future<Map<String, dynamic>> adoptTake(String sid, String tid) async => asMap(await post('/api/shots/$sid/takes/$tid/adopt', {}));
  Future<Map<String, dynamic>> starTake(String sid, String tid) async => asMap(await post('/api/shots/$sid/takes/$tid/star', {}));
  Future<Map<String, dynamic>> shelveTake(String sid, String tid) async => asMap(await post('/api/shots/$sid/takes/$tid/shelve', {}));
  Future<Map<String, dynamic>> partialReshoot(String sid, Map<String, dynamic> body) async => asMap(await post('/api/shots/$sid/partial-reshoot', body));
  Future<Map<String, dynamic>> startFrame(String sid, String takeId, {double t = 0.1}) async =>
      asMap(await post('/api/shots/$sid/start-frame', {'take_id': takeId, 't': t}));
  Future<Map<String, dynamic>> tailFrame(String sid, String takeId, {double t = 0}) async =>
      asMap(await post('/api/shots/$sid/tail-frame', {'take_id': takeId, 't': t}));
  Future<Map<String, dynamic>> keyframes(String sid) async => asMap(await get('/api/shots/$sid/keyframes'));
  Future<Map<String, dynamic>> addKeyframe(String sid, String takeId, {double t = 0.1, bool activate = true}) async =>
      asMap(await post('/api/shots/$sid/keyframes', {'take_id': takeId, 't': t, 'activate': activate}));
  Future<Map<String, dynamic>> activateKeyframe(String sid, String kid) async => asMap(await post('/api/shots/$sid/keyframes/$kid/activate', {}));
  Future<void> deleteKeyframe(String sid, String kid) async {
    await delete('/api/shots/$sid/keyframes/$kid');
  }

  // ---------------- 审片 / 对白 ----------------
  Future<ReviewInfo> review(String sid) async => ReviewInfo.fromJson(asMap(await get('/api/shots/$sid/review')));
  Future<ReviewInfo> reviewDecision(String sid, String decision, {String reason = ''}) async =>
      ReviewInfo.fromJson(asMap(await post('/api/shots/$sid/review/decision', {'decision': decision, 'reason': reason})));
  Future<Map<String, dynamic>> reviewAddNote(String sid, {required String text, double at = 0, String kind = 'visual'}) async =>
      asMap(await post('/api/shots/$sid/review/notes', {'action': 'add', 'text': text, 'at': at, 'kind': kind}));
  Future<Map<String, dynamic>> reviewDeleteNote(String sid, String noteId) async => asMap(await post('/api/shots/$sid/review/notes', {'action': 'delete', 'id': noteId}));
  Future<Map<String, dynamic>> reviewSeen(String sid) async => asMap(await post('/api/shots/$sid/review/seen', {}));
  Future<DialogueView> dialogue(String sid) async => DialogueView.fromJson(asMap(await get('/api/shots/$sid/dialogue')));
  Future<DialogueView> saveDialogue(String sid, Map<String, dynamic> meta) async => DialogueView.fromJson(asMap(await post('/api/shots/$sid/dialogue', {'meta': meta})));

  // ---------------- 工作流 / 任务 / 调度 ----------------
  Future<List<WorkflowItem>> workflows() async {
    final r = await get('/api/workflows');
    return asMapList(r).map(WorkflowItem.fromJson).toList();
  }

  Future<List<TaskItem>> tasks({String projectId = ''}) async {
    final r = await get('/api/tasks', query: projectId.isEmpty ? null : {'project_id': projectId});
    final list = r is List ? r : asMap(r)['items'];
    return asMapList(list).map(TaskItem.fromJson).toList();
  }

  Future<Map<String, dynamic>> cancelTask(String tid) async => asMap(await post('/api/tasks/${Uri.encodeComponent(tid)}/cancel', {}));
  Future<void> deleteTask(String tid) async {
    await delete('/api/tasks/${Uri.encodeComponent(tid)}');
  }

  Future<Map<String, dynamic>> clearTasks() async => asMap(await post('/api/tasks/clear', {'status': 'finished'}));
  Future<Map<String, dynamic>> dispatchState() async => asMap(await get('/api/dispatch/state'));
  Future<Map<String, dynamic>> pauseDispatch({required bool paused, String note = ''}) async =>
      asMap(await post('/api/dispatch/pause', {'paused': paused, 'note': note}));
  Future<Map<String, dynamic>> chatTask(Map<String, dynamic> body) async => asMap(await post('/api/chat/task', body));

  // ---------------- P2：图片 / 视频工坊 / 工作流 / 素材库 / MV / AI 工具 ----------------
  Future<List<int>> getBytes(String path) async {
    try {
      final r = await _dio.get<List<int>>(path, options: Options(responseType: ResponseType.bytes));
      return r.data ?? const [];
    } on DioException catch (e) {
      _fail(e, path);
    }
  }

  Future<dynamic> uploadMultipartBytes(
    String path, {
    required String fileField,
    required Uint8List bytes,
    String? filename,
    Map<String, dynamic>? fields,
    Duration timeout = const Duration(seconds: 120),
  }) async {
    final map = <String, dynamic>{fileField: MultipartFile.fromBytes(bytes, filename: filename)};
    fields?.forEach((k, v) {
      if (v != null) map[k] = v.toString();
    });
    final form = FormData.fromMap(map);
    return _send(
      () => _dio.post(path, data: form, options: Options(sendTimeout: timeout, receiveTimeout: timeout)),
      path,
    );
  }

  Future<ImageModelsCatalog> imageModels() async => ImageModelsCatalog.fromJson(asMap(await get('/api/images/models')));
  Future<Map<String, dynamic>> imageGenerate(Map<String, dynamic> body) async => asMap(await post('/api/images/generate', body));
  Future<Map<String, dynamic>> uploadImageDataUrl(String dataUrl, {String name = 'ref.jpg'}) async =>
      asMap(await post('/api/uploads/image', {'data': dataUrl, 'name': name}));

  Future<VideoStudioCatalog> videoStudioCatalog() async => VideoStudioCatalog.fromJson(asMap(await get('/api/video-studio/catalog')));
  Future<Map<String, dynamic>> videoStudioUpload(Uint8List bytes, String filename, {String kind = 'image'}) async => asMap(await uploadMultipartBytes(
        '/api/video-studio/upload',
        fileField: 'file',
        bytes: bytes,
        filename: filename,
        fields: {'kind': kind},
        timeout: const Duration(seconds: 180),
      ));
  Future<Map<String, dynamic>> videoStudioPromptCheck(Map<String, dynamic> body) async => asMap(await post('/api/video-studio/prompt/check', body));
  Future<Map<String, dynamic>> videoStudioPromptFix(Map<String, dynamic> body) async => asMap(await post('/api/video-studio/prompt/fix', body));
  Future<Map<String, dynamic>> videoStudioPromptTranslate(Map<String, dynamic> body) async => asMap(await post('/api/video-studio/prompt/translate', body));

  Future<VideoModelsCatalog> videoModels() async => VideoModelsCatalog.fromJson(asMap(await get('/api/videos/models')));
  Future<Map<String, dynamic>> videosGenerate(Map<String, dynamic> body) async => asMap(await post('/api/videos/generate', body));
  Future<Map<String, dynamic>> runWorkflow(String wid, Map<String, dynamic> body) async =>
      asMap(await post('/api/workflows/${Uri.encodeComponent(wid)}/run', body));

  Future<List<AssetItem>> assetsList({String projectId = '', String kind = ''}) async {
    final q = <String, dynamic>{};
    if (projectId.isNotEmpty) q['project_id'] = projectId;
    if (kind.isNotEmpty) q['kind'] = kind;
    final r = await get('/api/assets', query: q.isEmpty ? null : q);
    return asMapList(r).map(AssetItem.fromJson).toList();
  }

  Future<Map<String, dynamic>> assetUploadBytes(Uint8List bytes, String filename, {String kind = 'IMG', String projectId = '', String name = ''}) async =>
      asMap(await uploadMultipartBytes(
        '/api/assets/upload',
        fileField: 'file',
        bytes: bytes,
        filename: filename,
        fields: {'kind': kind, 'project_id': projectId, 'name': name.trim().isEmpty ? filename : name.trim()},
        timeout: const Duration(seconds: 180),
      ));
  Future<Map<String, dynamic>> assetPatch(String aid, Map<String, dynamic> body) async => asMap(await patch('/api/assets/$aid', body));
  Future<void> assetDelete(String aid) async {
    await delete('/api/assets/$aid');
  }

  Future<Map<String, dynamic>> assetQuote(List<String> ids, String projectId) async =>
      asMap(await post('/api/assets/quote', {'ids': ids, 'project_id': projectId}));
  Future<Map<String, dynamic>> assetInsight(String aid) async => asMap(await get('/api/assets/$aid/insight'));
  Future<Map<String, dynamic>> assetUsage(String aid) async => asMap(await get('/api/assets/$aid/usage'));
  Future<Map<String, dynamic>> assetEvidence(String aid) async => asMap(await post('/api/assets/$aid/evidence', {}));
  Future<Map<String, dynamic>> assetAdopt(String aid) async => asMap(await post('/api/assets/$aid/adopt', {}));
  Future<Map<String, dynamic>> assetVariant(String aid) async => asMap(await post('/api/assets/$aid/variant', {}));
  Future<Map<String, dynamic>> assetLinkVariant(String aid, String masterId) async =>
      asMap(await post('/api/assets/$aid/link-variant', {'master_id': masterId}));
  Future<Map<String, dynamic>> assetSwitchVersion(String aid, String path) async =>
      asMap(await post('/api/assets/$aid/switch-version', {'path': path}));
  Future<Map<String, dynamic>> assetReplaceFile(String aid, Uint8List bytes, String filename) async => asMap(await uploadMultipartBytes(
        '/api/assets/$aid/replace-file',
        fileField: 'file',
        bytes: bytes,
        filename: filename,
        timeout: const Duration(seconds: 180),
      ));
  Future<Map<String, dynamic>> assetClearImage(String aid) async => asMap(await post('/api/assets/$aid/clear-image', {}));
  Future<Map<String, dynamic>> projectAssetsExtract(String pid, String scriptId) async =>
      asMap(await post('/api/projects/$pid/assets/extract', {'script_id': scriptId}));
  Future<Map<String, dynamic>> projectAssetsOptimize(String pid, {List<String> ids = const [], String scriptId = ''}) async => asMap(await post(
        '/api/projects/$pid/assets/optimize',
        {'ids': ids, if (scriptId.isNotEmpty) 'script_id': scriptId},
      ));
  Future<Map<String, dynamic>> projectAssetGenerate(String pid, String aid, {String aspect = ''}) async =>
      asMap(await post('/api/projects/$pid/assets/$aid/generate', aspect.isEmpty ? {} : {'aspect': aspect}));

  Future<MvAnalysis> mvAnalyze(String assetId) async => MvAnalysis.fromJson(asMap(await post('/api/mv/analyze', buildMvAnalyzeBody(assetId))));
  Future<Map<String, dynamic>> mvCreate(Map<String, dynamic> body) async => asMap(await post('/api/mv/projects', body));
  Future<Map<String, dynamic>> mvGet(String pid) async => asMap(await get('/api/mv/projects/$pid'));
  Future<Map<String, dynamic>> mvPrompt(String pid, {String scriptId = ''}) async =>
      asMap(await post('/api/mv/prompt', {'project_id': pid, if (scriptId.isNotEmpty) 'script_id': scriptId}));

  Future<Map<String, dynamic>> uploadAudioBytes(Uint8List bytes, String filename) async => asMap(await uploadMultipartBytes(
        '/api/uploads/audio',
        fileField: 'file',
        bytes: bytes,
        filename: filename,
        timeout: const Duration(seconds: 180),
      ));

  Future<Map<String, dynamic>> skillsPolish(String text, {String name = '', String kind = 'skill_desc'}) async =>
      asMap(await post('/api/skills/polish', {'text': text, 'name': name, 'kind': kind}));
  Future<Map<String, dynamic>> webSearch(String query, {int? count}) async =>
      asMap(await post('/api/web-search', {'query': query, if (count != null) 'count': count}));
  Future<Map<String, dynamic>> webSearchFetch(String url) async => asMap(await post('/api/web-search/fetch', {'url': url}));
}

/// 用实例地址 + 配对码/短码换取设备 Token（token 为空，不携带旧 Token）。
Future<Map<String, dynamic>> pairWithInstance({
  required String origin,
  String? pairCode,
  String? shortCode,
  required String deviceName,
  required String platform,
  String appVersion = '1.0.0',
}) async {
  final c = ApiClient(origin: origin, token: '');
  final body = <String, dynamic>{
    'device_name': deviceName,
    'platform': platform,
    'app_version': appVersion,
  };
  if (pairCode != null && pairCode.isNotEmpty) body['pair_code'] = pairCode;
  if (shortCode != null && shortCode.isNotEmpty) body['short_code'] = shortCode;
  return asMap(await c.post('/api/auth/pair', body));
}
