import 'dart:convert';

int asInt(dynamic v, [int d = 0]) {
  if (v is int) return v;
  if (v is num) return v.toInt();
  if (v is String) return int.tryParse(v.trim()) ?? double.tryParse(v.trim())?.toInt() ?? d;
  return d;
}

double asDouble(dynamic v, [double d = 0]) {
  if (v is num) return v.toDouble();
  if (v is String) return double.tryParse(v.trim()) ?? d;
  return d;
}

String asStr(dynamic v, [String d = '']) {
  if (v == null) return d;
  if (v is String) return v;
  return v.toString();
}

bool asBool(dynamic v, [bool d = false]) {
  if (v is bool) return v;
  if (v is num) return v != 0;
  if (v is String) {
    final s = v.trim().toLowerCase();
    if (s == 'true' || s == '1' || s == 'yes') return true;
    if (s == 'false' || s == '0' || s == 'no' || s == '') return false;
  }
  return d;
}

Map<String, dynamic> asMap(dynamic v) {
  if (v is Map) {
    return v.map((k, val) => MapEntry(k.toString(), val));
  }
  if (v is String && v.trim().isNotEmpty) {
    try {
      final j = jsonDecode(v);
      if (j is Map) return j.map((k, val) => MapEntry(k.toString(), val));
    } catch (_) {}
  }
  return <String, dynamic>{};
}

List<Map<String, dynamic>> asMapList(dynamic v) {
  if (v is List) {
    return v.whereType<Map>().map((e) => e.map((k, val) => MapEntry(k.toString(), val))).toList();
  }
  return <Map<String, dynamic>>[];
}

/// 本机已保存的实例会话（Token 只存安全存储，不放 SharedPreferences）。
class AppSession {
  final String origin;
  final String instanceId;
  final String instanceName;
  final String token;
  final String deviceId;
  final String role;
  final String deviceName;
  final Map<String, dynamic> scopes;
  final String platform;
  final String discoveryOssUrl;
  final String discoveryVerifyKey;

  const AppSession({
    required this.origin,
    this.instanceId = '',
    this.instanceName = '觅映',
    required this.token,
    this.deviceId = '',
    this.role = 'operator',
    this.deviceName = '',
    this.scopes = const {},
    this.platform = '',
    this.discoveryOssUrl = '',
    this.discoveryVerifyKey = '',
  });

  factory AppSession.fromJson(Map<String, dynamic> j) {
    final disc = asMap(j['discovery']);
    return AppSession(
      origin: asStr(j['origin']),
      instanceId: asStr(j['instance_id']),
      instanceName: asStr(j['instance_name'], '觅映'),
      token: asStr(j['token'] ?? j['device_token']),
      deviceId: asStr(j['device_id']),
      role: asStr(j['role'], 'operator'),
      deviceName: asStr(j['device_name'] ?? j['name']),
      scopes: asMap(j['scopes']),
      platform: asStr(j['platform']),
      discoveryOssUrl: asStr(j['discovery_oss_url'] ?? disc['oss_json_url']),
      discoveryVerifyKey: asStr(j['discovery_verify_key'] ?? disc['verify_key']),
    );
  }

  Map<String, dynamic> toJson() => {
        'origin': origin,
        'instance_id': instanceId,
        'instance_name': instanceName,
        'token': token,
        'device_id': deviceId,
        'role': role,
        'device_name': deviceName,
        'scopes': scopes,
        'platform': platform,
        'discovery_oss_url': discoveryOssUrl,
        'discovery_verify_key': discoveryVerifyKey,
      };

  AppSession copyWith({
    String? origin,
    String? instanceId,
    String? instanceName,
    String? token,
    String? deviceId,
    String? role,
    String? deviceName,
    Map<String, dynamic>? scopes,
    String? platform,
    String? discoveryOssUrl,
    String? discoveryVerifyKey,
  }) =>
      AppSession(
        origin: origin ?? this.origin,
        instanceId: instanceId ?? this.instanceId,
        instanceName: instanceName ?? this.instanceName,
        token: token ?? this.token,
        deviceId: deviceId ?? this.deviceId,
        role: role ?? this.role,
        deviceName: deviceName ?? this.deviceName,
        scopes: scopes ?? this.scopes,
        platform: platform ?? this.platform,
        discoveryOssUrl: discoveryOssUrl ?? this.discoveryOssUrl,
        discoveryVerifyKey: discoveryVerifyKey ?? this.discoveryVerifyKey,
      );
}

class AssetBrief {
  final String id;
  final String projectId;
  final String kind; // image / video
  final String name;
  final String url;
  final int createdAt;

  const AssetBrief({
    required this.id,
    this.projectId = '',
    this.kind = 'image',
    this.name = '',
    this.url = '',
    this.createdAt = 0,
  });

  factory AssetBrief.fromJson(Map<String, dynamic> j) => AssetBrief(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        kind: asStr(j['kind'], 'image'),
        name: asStr(j['name']),
        url: asStr(j['url']),
        createdAt: asInt(j['created_at']),
      );

  bool get isVideo => kind == 'video';
}

class ProjectItem {
  final String id;
  final String name;
  final String description;
  final String cover;
  final String kind; // drama / mv
  final String type;
  final int shotCount;
  final int segmentCount;
  final int adoptedCount;
  final int updatedAt;
  final int createdAt;

  const ProjectItem({
    required this.id,
    this.name = '',
    this.description = '',
    this.cover = '',
    this.kind = 'drama',
    this.type = '短剧',
    this.shotCount = 0,
    this.segmentCount = 0,
    this.adoptedCount = 0,
    this.updatedAt = 0,
    this.createdAt = 0,
  });

  factory ProjectItem.fromJson(Map<String, dynamic> j) => ProjectItem(
        id: asStr(j['id']),
        name: asStr(j['name'], '未命名项目'),
        description: asStr(j['description']),
        cover: asStr(j['cover']),
        kind: asStr(j['kind'], asStr(j['description']).trim().toUpperCase().startsWith('MV') ? 'mv' : 'drama'),
        type: asStr(j['type'], asStr(j['description']).trim().toUpperCase().startsWith('MV') ? 'MV' : '短剧'),
        shotCount: asInt(j['shot_count']),
        segmentCount: asInt(j['segment_count']),
        adoptedCount: asInt(j['adopted_count']),
        updatedAt: asInt(j['updated_at']),
        createdAt: asInt(j['created_at']),
      );
}

class ScriptItem {
  final String id;
  final String projectId;
  final String title;
  final String content;
  final int updatedAt;

  const ScriptItem({required this.id, this.projectId = '', this.title = '', this.content = '', this.updatedAt = 0});

  factory ScriptItem.fromJson(Map<String, dynamic> j) => ScriptItem(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        title: asStr(j['title'], '未命名剧本'),
        content: asStr(j['content']),
        updatedAt: asInt(j['updated_at']),
      );
}

class SegmentItem {
  final String id;
  final String projectId;
  final String scriptId;
  final int idx;
  final String title;
  final int duration;
  final String content;
  final String status;

  const SegmentItem({
    required this.id,
    this.projectId = '',
    this.scriptId = '',
    this.idx = 0,
    this.title = '',
    this.duration = 0,
    this.content = '',
    this.status = '待制作',
  });

  factory SegmentItem.fromJson(Map<String, dynamic> j) => SegmentItem(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        scriptId: asStr(j['script_id']),
        idx: asInt(j['idx']),
        title: asStr(j['title']),
        duration: asInt(j['duration']),
        content: asStr(j['content']),
        status: asStr(j['status'], '待制作'),
      );
}

class ShotItem {
  final String id;
  final String projectId;
  final String scriptId;
  final String segmentId;
  final int idx;
  final String title;
  final String scene;
  final String shotSize;
  final String duration;
  final String description;
  final String dialogue;
  final String camera;
  final String prompt;
  final String status;
  final String assetId;
  final Map<String, dynamic> params;
  final Map<String, dynamic> slots;
  final String promptCn;
  final bool promptLocked;
  final int createdAt;

  const ShotItem({
    required this.id,
    this.projectId = '',
    this.scriptId = '',
    this.segmentId = '',
    this.idx = 0,
    this.title = '',
    this.scene = '',
    this.shotSize = '',
    this.duration = '',
    this.description = '',
    this.dialogue = '',
    this.camera = '',
    this.prompt = '',
    this.status = 'idle',
    this.assetId = '',
    this.params = const {},
    this.slots = const {},
    this.promptCn = '',
    this.promptLocked = false,
    this.createdAt = 0,
  });

  factory ShotItem.fromJson(Map<String, dynamic> j) => ShotItem(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        scriptId: asStr(j['script_id']),
        segmentId: asStr(j['segment_id']),
        idx: asInt(j['idx']),
        title: asStr(j['title']),
        scene: asStr(j['scene']),
        shotSize: asStr(j['shot_size']),
        duration: asStr(j['duration']),
        description: asStr(j['description']),
        dialogue: asStr(j['dialogue']),
        camera: asStr(j['camera']),
        prompt: asStr(j['prompt']),
        status: asStr(j['status'], 'idle'),
        assetId: asStr(j['asset_id']),
        params: asMap(j['params']),
        slots: asMap(j['slots']),
        promptCn: asStr(j['prompt_cn']),
        promptLocked: asBool(j['prompt_locked']),
        createdAt: asInt(j['created_at']),
      );

  String get chosenTakeId => asStr(params['chosenTakeId']);
  String get reviewState => asStr(params['review'], 'pending');
  String get workflowId => asStr(params['workflowId'] ?? params['workflow']);
  String get ratio => asStr(params['ratio'], '16:9');
  String get resolution => asStr(params['resolution'], '480p');
  String get durationParam => asStr(params['duration'], '');
  bool get hasPrompt => prompt.trim().isNotEmpty;
}

class TakeItem {
  final String id;
  final String shotId;
  final int number;
  final String assetId;
  final String file;
  final String url;
  final String source;
  final double duration;
  final String status;
  final bool chosen;
  final bool starred;
  final bool shelved;
  final String prompt;
  final int seed;
  final String error;
  final String taskId;
  final Map<String, dynamic> params;
  final int createdAt;
  final int updatedAt;

  const TakeItem({
    required this.id,
    this.shotId = '',
    this.number = 0,
    this.assetId = '',
    this.file = '',
    this.url = '',
    this.source = '',
    this.duration = 0,
    this.status = 'pending',
    this.chosen = false,
    this.starred = false,
    this.shelved = false,
    this.prompt = '',
    this.seed = 0,
    this.error = '',
    this.taskId = '',
    this.params = const {},
    this.createdAt = 0,
    this.updatedAt = 0,
  });

  factory TakeItem.fromJson(Map<String, dynamic> j) => TakeItem(
        id: asStr(j['id']),
        shotId: asStr(j['shot_id']),
        number: asInt(j['number']),
        assetId: asStr(j['asset_id']),
        file: asStr(j['file']),
        url: asStr(j['url']),
        source: asStr(j['source']),
        duration: asDouble(j['duration']),
        status: asStr(j['status'], 'pending'),
        chosen: asBool(j['chosen']),
        starred: asBool(j['starred']),
        shelved: asBool(j['shelved']),
        prompt: asStr(j['prompt']),
        seed: asInt(j['seed']),
        error: asStr(j['error']),
        taskId: asStr(j['task_id']),
        params: asMap(j['params']),
        createdAt: asInt(j['created_at']),
        updatedAt: asInt(j['updated_at']),
      );

  bool get isReady => status == 'done' && (url.isNotEmpty || file.isNotEmpty || assetId.isNotEmpty);
}

class ReviewNote {
  final String id;
  final double at;
  final String kind;
  final String text;
  final int createdAt;

  const ReviewNote({required this.id, this.at = 0, this.kind = 'visual', this.text = '', this.createdAt = 0});

  factory ReviewNote.fromJson(Map<String, dynamic> j) => ReviewNote(
        id: asStr(j['id']),
        at: asDouble(j['at']),
        kind: asStr(j['kind'], 'visual'),
        text: asStr(j['text']),
        createdAt: asInt(j['createdAt'] ?? j['created_at']),
      );
}

class ReviewInfo {
  final String shotId;
  final String state; // pending / accepted / rework
  final String reworkReason;
  final String chosenId;
  final bool newVersionPending;
  final List<ReviewNote> notes;

  const ReviewInfo({
    required this.shotId,
    this.state = 'pending',
    this.reworkReason = '',
    this.chosenId = '',
    this.newVersionPending = false,
    this.notes = const [],
  });

  factory ReviewInfo.fromJson(Map<String, dynamic> j) => ReviewInfo(
        shotId: asStr(j['shot_id']),
        state: asStr(j['state'], 'pending'),
        reworkReason: asStr(j['rework_reason']),
        chosenId: asStr(j['chosen_id']),
        newVersionPending: asBool(j['new_version_pending']),
        notes: asMapList(j['notes']).map(ReviewNote.fromJson).toList(),
      );
}

class DialogueLine {
  final int idx;
  final String raw;
  final String speaker;
  final String tone;
  final String text;
  final String kind;
  final bool speak;
  final double est;
  final bool overflow;

  const DialogueLine({
    required this.idx,
    this.raw = '',
    this.speaker = '',
    this.tone = '',
    this.text = '',
    this.kind = 'on',
    this.speak = true,
    this.est = 0,
    this.overflow = false,
  });

  factory DialogueLine.fromJson(Map<String, dynamic> j) => DialogueLine(
        idx: asInt(j['idx']),
        raw: asStr(j['raw']),
        speaker: asStr(j['speaker']),
        tone: asStr(j['tone']),
        text: asStr(j['text']),
        kind: asStr(j['kind'], 'on'),
        speak: asBool(j['speak'], true),
        est: asDouble(j['est']),
        overflow: asBool(j['overflow']),
      );
}

class DialogueView {
  final List<DialogueLine> lines;
  final double duration;
  final double totalEst;
  final bool overflow;
  final Map<String, dynamic> meta;

  const DialogueView({this.lines = const [], this.duration = 0, this.totalEst = 0, this.overflow = false, this.meta = const {}});

  factory DialogueView.fromJson(Map<String, dynamic> j) => DialogueView(
        lines: asMapList(j['lines']).map(DialogueLine.fromJson).toList(),
        duration: asDouble(j['duration']),
        totalEst: asDouble(j['total_est']),
        overflow: asBool(j['overflow']),
        meta: asMap(j['meta']),
      );
}

class TaskItem {
  final String id;
  final String projectId;
  final String type;
  final String status;
  final int progress;
  final Map<String, dynamic> payload;
  final Map<String, dynamic> result;
  final String error;
  final int createdAt;
  final int updatedAt;

  const TaskItem({
    required this.id,
    this.projectId = '',
    this.type = '',
    this.status = 'pending',
    this.progress = 0,
    this.payload = const {},
    this.result = const {},
    this.error = '',
    this.createdAt = 0,
    this.updatedAt = 0,
  });

  factory TaskItem.fromJson(Map<String, dynamic> j) => TaskItem(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        type: asStr(j['type']),
        status: asStr(j['status'], 'pending'),
        progress: asInt(j['progress']),
        payload: asMap(j['payload']),
        result: asMap(j['result']),
        error: asStr(j['error']),
        createdAt: asInt(j['created_at']),
        updatedAt: asInt(j['updated_at']),
      );

  bool get isComfy => id.startsWith('comfy:');
  bool get isRunning => status == 'running' || status == 'pending';
  bool get isFailed => status == 'failed';
  bool get isDone => status == 'done';
  String get title {
    final p = payload;
    final t = asStr(p['name']).trim();
    if (t.isNotEmpty) return t;
    final wf = asStr(p['workflow'] ?? p['title']).trim();
    if (wf.isNotEmpty) return wf;
    final pr = asStr(p['prompt']).trim();
    if (pr.isNotEmpty) return pr.length > 40 ? pr.substring(0, 40) : pr;
    return type.isEmpty ? '任务' : type;
  }
}

class DeviceItem {
  final String id;
  final String name;
  final String platform;
  final String role;
  final int lastSeenAt;
  final int revokedAt;
  final bool isCurrent;

  const DeviceItem({
    required this.id,
    this.name = '',
    this.platform = '',
    this.role = 'operator',
    this.lastSeenAt = 0,
    this.revokedAt = 0,
    this.isCurrent = false,
  });

  factory DeviceItem.fromJson(Map<String, dynamic> j) => DeviceItem(
        id: asStr(j['id']),
        name: asStr(j['name']),
        platform: asStr(j['platform']),
        role: asStr(j['role'], 'operator'),
        lastSeenAt: asInt(j['last_seen_at']),
        revokedAt: asInt(j['revoked_at']),
        isCurrent: asBool(j['is_current']),
      );
}

class BootstrapData {
  final String instanceName;
  final String instanceId;
  final String version;
  final String gpuName;
  final int vramUsedMb;
  final int vramTotalMb;
  final double cpuPercent;
  final double memPercent;
  final double diskFreeGb;
  final bool comfyOnline;
  final int running;
  final int pending;
  final bool dispatchPaused;
  final int tasksRunning;
  final int tasksPending;
  final int tasksFailedRecent;
  final int tasksDoneToday;
  final int reviewPending;
  final List<ProjectItem> recentProjects;
  final List<AssetBrief> recentAssets;
  final bool pushConfigured;

  const BootstrapData({
    this.instanceName = '觅映',
    this.instanceId = '',
    this.version = '',
    this.gpuName = '',
    this.vramUsedMb = 0,
    this.vramTotalMb = 0,
    this.cpuPercent = 0,
    this.memPercent = 0,
    this.diskFreeGb = 0,
    this.comfyOnline = false,
    this.running = 0,
    this.pending = 0,
    this.dispatchPaused = false,
    this.tasksRunning = 0,
    this.tasksPending = 0,
    this.tasksFailedRecent = 0,
    this.tasksDoneToday = 0,
    this.reviewPending = 0,
    this.recentProjects = const [],
    this.recentAssets = const [],
    this.pushConfigured = false,
  });

  factory BootstrapData.fromJson(Map<String, dynamic> j) {
    final inst = asMap(j['instance']);
    final sys = asMap(j['system']);
    final comfy = asMap(j['comfy']);
    final disp = asMap(j['dispatch']);
    final ts = asMap(j['tasks_summary']);
    return BootstrapData(
      instanceName: asStr(inst['name'], '觅映'),
      instanceId: asStr(inst['instance_id']),
      version: asStr(inst['version']),
      gpuName: asStr(sys['gpu_name']),
      vramUsedMb: asInt(sys['vram_used_mb']),
      vramTotalMb: asInt(sys['vram_total_mb']),
      cpuPercent: asDouble(sys['cpu_percent']),
      memPercent: asDouble(sys['mem_percent']),
      diskFreeGb: asDouble(sys['disk_free_gb']),
      comfyOnline: asBool(comfy['online']),
      running: asInt(comfy['running']),
      pending: asInt(comfy['pending']),
      dispatchPaused: asBool(disp['paused']),
      tasksRunning: asInt(ts['running']),
      tasksPending: asInt(ts['pending']),
      tasksFailedRecent: asInt(ts['failed_recent']),
      tasksDoneToday: asInt(ts['done_today']),
      reviewPending: asInt(j['review_pending']),
      recentProjects: asMapList(j['recent_projects']).map(ProjectItem.fromJson).toList(),
      recentAssets: asMapList(j['recent_assets']).map(AssetBrief.fromJson).toList(),
      pushConfigured: asBool(j['push_configured']),
    );
  }
}

/// 视频时长约束：全局 5～15 秒，并与所选工作流支持区间取非空交集。
class DurationRange {
  final int min;
  final int max;
  final bool empty;
  final int workflowMin;
  final int workflowMax;

  const DurationRange({required this.min, required this.max, this.empty = false, this.workflowMin = 0, this.workflowMax = 0});

  static const int globalMin = 5;
  static const int globalMax = 15;

  factory DurationRange.forWorkflow(WorkflowItem? wf) {
    final wMin = wf?.durationMin ?? 0;
    final wMax = wf?.durationMax ?? 0;
    // 工作流未声明区间时视为与全局一致
    final lo = (wMin > 0 && wMin > globalMin) ? wMin : globalMin;
    final hi = (wMax > 0 && wMax < globalMax) ? wMax : globalMax;
    if (lo > hi) {
      return DurationRange(min: 0, max: 0, empty: true, workflowMin: wMin, workflowMax: wMax);
    }
    return DurationRange(min: lo, max: hi, workflowMin: wMin, workflowMax: wMax);
  }

  int clampValue(int v) {
    if (empty) return globalMin;
    if (v < min) return min;
    if (v > max) return max;
    return v;
  }

  String get emptyHint {
    final wm = workflowMin > 0 ? '$workflowMin' : '?';
    final wx = workflowMax > 0 ? '$workflowMax' : '?';
    return '该工作流支持 $wm–$wx 秒，与 5–15 秒无交集，请更换工作流';
  }
}

/// 写提示词版本条目
class WorkflowItem {
  final String id;
  final String name;
  final String use;
  final String category;
  final String description;
  final String source;
  final int durationMin;
  final int durationMax;
  final int defaultSeconds;
  final bool runnable;
  final List<String> aspects;
  final List<String> missingNodes;
  final List<String> missingModels;
  final int requiredImages;
  final int requiredAudios;
  final int requiredVideos;
  final int nodeCount;

  const WorkflowItem({
    required this.id,
    this.name = '',
    this.use = '',
    this.category = '',
    this.description = '',
    this.source = '',
    this.durationMin = 0,
    this.durationMax = 0,
    this.defaultSeconds = 0,
    this.runnable = true,
    this.aspects = const [],
    this.missingNodes = const [],
    this.missingModels = const [],
    this.requiredImages = 0,
    this.requiredAudios = 0,
    this.requiredVideos = 0,
    this.nodeCount = 0,
  });

  factory WorkflowItem.fromJson(Map<String, dynamic> j) {
    final req = asMap(j['required']);
    final aspectsRaw = j['aspects'];
    List<String> aspects;
    if (aspectsRaw is List) {
      aspects = aspectsRaw.map((e) => e.toString()).toList();
    } else if (aspectsRaw is Map) {
      aspects = aspectsRaw.keys.map((e) => e.toString()).toList();
    } else {
      aspects = const [];
    }
    return WorkflowItem(
      id: asStr(j['id']),
      name: asStr(j['name']),
      use: asStr(j['use']),
      category: asStr(j['category']),
      description: asStr(j['description']),
      source: asStr(j['source']),
      durationMin: asInt(j['durationMin']),
      durationMax: asInt(j['durationMax']),
      defaultSeconds: asInt(j['defaultSeconds']),
      runnable: asBool(j['runnable'], true),
      aspects: aspects,
      missingNodes: (j['missingNodes'] is List) ? (j['missingNodes'] as List).map((e) => e.toString()).toList() : const [],
      missingModels: (j['missingModels'] is List) ? (j['missingModels'] as List).map((e) => e.toString()).toList() : const [],
      requiredImages: asInt(req['images']),
      requiredAudios: asInt(req['audios']),
      requiredVideos: asInt(req['videos']),
      nodeCount: asInt(j['nodeCount']),
    );
  }

  bool get hasDurationRange => durationMin > 0 || durationMax > 0;
  bool get isVideo => use == 'video';
  int get requiredTotal => requiredImages + requiredAudios + requiredVideos;
  String get useLabel {
    switch (use) {
      case 'video':
        return '视频';
      case 'image':
        return '图片';
      case 'audio':
        return '音频';
      case 'llm':
        return '文本';
      default:
        return use.isEmpty ? '工作流' : use;
    }
  }
}

String assetKindLabel(String kind) {
  switch (kind.trim().toUpperCase()) {
    case 'CHR':
      return '角色';
    case 'SCN':
      return '场景';
    case 'PRP':
      return '道具';
    case 'VFX':
      return '特效';
    case 'AUD':
      return '音频';
    case 'SND':
      return '音效';
    case 'FRAME':
      return '帧图';
    case 'IMG':
    case 'IMAGE':
      return '图片';
    case 'VID':
    case 'VIDEO':
      return '视频';
    case 'AUDIO':
      return '音频';
    default:
      return kind.isEmpty ? '素材' : kind;
  }
}

/// 素材库资产（区别于首页精简的 AssetBrief）
class AssetItem {
  final String id;
  final String projectId;
  final String kind;
  final String name;
  final String path;
  final String prompt;
  final Map<String, dynamic> meta;
  final String category; // image / video / audio / other
  final String url; // 后端原始 /media/... 路径
  final int createdAt;
  final int size;
  final bool exists;

  const AssetItem({
    required this.id,
    this.projectId = '',
    this.kind = 'IMG',
    this.name = '',
    this.path = '',
    this.prompt = '',
    this.meta = const {},
    this.category = 'image',
    this.url = '',
    this.createdAt = 0,
    this.size = 0,
    this.exists = true,
  });

  factory AssetItem.fromJson(Map<String, dynamic> j) => AssetItem(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        kind: asStr(j['kind'], 'IMG'),
        name: asStr(j['name']),
        path: asStr(j['path']),
        prompt: asStr(j['prompt']),
        meta: asMap(j['meta']),
        category: asStr(j['category']),
        url: asStr(j['url']),
        createdAt: asInt(j['created_at']),
        size: asInt(j['size']),
        exists: asBool(j['exists'], true),
      );

  String get kindLabel => assetKindLabel(kind);

  bool get isVideo =>
      category == 'video' ||
      kind.trim().toUpperCase() == 'VID' ||
      kind.trim().toUpperCase() == 'VIDEO' ||
      path.toLowerCase().endsWith('.mp4') ||
      path.toLowerCase().endsWith('.webm') ||
      path.toLowerCase().endsWith('.mov');
  bool get isAudio =>
      category == 'audio' ||
      kind.trim().toUpperCase() == 'AUD' ||
      kind.trim().toUpperCase() == 'AUDIO' ||
      kind.trim().toUpperCase() == 'SND' ||
      path.toLowerCase().endsWith('.mp3') ||
      path.toLowerCase().endsWith('.wav') ||
      path.toLowerCase().endsWith('.m4a') ||
      path.toLowerCase().endsWith('.flac') ||
      path.toLowerCase().endsWith('.ogg');
  bool get isImage => !isVideo && !isAudio;

  /// 传给后端工作流 / 素材接口的服务器相对路径（/media/xxx）
  String get mediaPath => path.isEmpty ? '' : '/media/${path.replaceFirst(RegExp(r'^/+'), '')}';

  String get summary {
    final m = meta;
    final w = asInt(m['width']);
    final h = asInt(m['height']);
    if (w > 0 && h > 0) return '$kindLabel · $w×$h';
    return kindLabel;
  }
}

class ImageModelOption {
  final String key;
  final String label;
  final String sub;
  final String mode; // local / api
  final String localModel;
  final String providerId;
  final String model;

  const ImageModelOption({
    required this.key,
    required this.label,
    this.sub = '',
    required this.mode,
    this.localModel = '',
    this.providerId = '',
    this.model = '',
  });
}

class ImageModelsCatalog {
  final List<ImageModelOption> options;
  final List<ImageModelOption> localOptions;
  final List<ImageModelOption> apiOptions;
  final Map<String, dynamic> active;
  final int comfySteps;
  final double comfyCfg;

  const ImageModelsCatalog({
    this.options = const [],
    this.localOptions = const [],
    this.apiOptions = const [],
    this.active = const {},
    this.comfySteps = 30,
    this.comfyCfg = 3.0,
  });

  factory ImageModelsCatalog.fromJson(Map<String, dynamic> j) {
    final local = <ImageModelOption>[];
    for (final it in asMapList(j['local'])) {
      final id = asStr(it['id'], 'qwen');
      local.add(ImageModelOption(key: 'local:$id', label: asStr(it['name'], id), sub: asStr(it['desc']), mode: 'local', localModel: id));
    }
    final api = <ImageModelOption>[];
    for (final p in asMapList(j['api'])) {
      final pid = asStr(p['provider_id']);
      final pname = asStr(p['provider_name']);
      for (final m in (p['models'] is List ? (p['models'] as List) : const [])) {
        final ms = m.toString();
        api.add(ImageModelOption(key: 'api:$pid|$ms', label: ms, sub: pname, mode: 'api', providerId: pid, model: ms));
      }
    }
    final comfy = asMap(j['comfy']);
    return ImageModelsCatalog(
      localOptions: local,
      apiOptions: api,
      options: [...local, ...api],
      active: asMap(j['active']),
      comfySteps: asInt(comfy['steps'], 30),
      comfyCfg: asDouble(comfy['cfg'], 3.0),
    );
  }

  ImageModelOption? defaultOption() {
    if (options.isEmpty) return null;
    final act = asMap(active);
    final pid = asStr(act['provider_id']);
    final model = asStr(act['model']);
    if (pid.isNotEmpty && model.isNotEmpty) {
      for (final o in apiOptions) {
        if (o.providerId == pid && o.model == model) return o;
      }
    }
    return localOptions.isNotEmpty ? localOptions.first : options.first;
  }
}

class VideoApiModel {
  final String providerId;
  final String providerName;
  final String model;
  final String key;
  const VideoApiModel({required this.providerId, required this.providerName, required this.model, required this.key});
}

class VideoModelsCatalog {
  final List<Map<String, dynamic>> local;
  final List<VideoApiModel> api;
  final Map<String, dynamic> active;
  const VideoModelsCatalog({this.local = const [], this.api = const [], this.active = const {}});

  factory VideoModelsCatalog.fromJson(Map<String, dynamic> j) {
    final api = <VideoApiModel>[];
    for (final p in asMapList(j['api'])) {
      final pid = asStr(p['provider_id']);
      final pn = asStr(p['provider_name']);
      for (final m in (p['models'] is List ? (p['models'] as List) : const [])) {
        final ms = m.toString();
        api.add(VideoApiModel(providerId: pid, providerName: pn, model: ms, key: 'api:$pid|$ms'));
      }
    }
    return VideoModelsCatalog(local: asMapList(j['local']), api: api, active: asMap(j['active']));
  }
}

/// 视频工坊本机方案（/api/video-studio/catalog 的 workflows 项）
class VideoStudioItem {
  final WorkflowItem wf;
  final int slotImages;
  final int slotAudios;
  final int slotVideos;
  final bool hasAspect;
  final bool hasSeed;
  final String mode;
  final String modeLabel;
  final Map<String, dynamic> resolution;
  final int durationDefault;

  const VideoStudioItem({
    required this.wf,
    this.slotImages = 0,
    this.slotAudios = 0,
    this.slotVideos = 0,
    this.hasAspect = true,
    this.hasSeed = true,
    this.mode = '',
    this.modeLabel = '',
    this.resolution = const {},
    this.durationDefault = 0,
  });

  factory VideoStudioItem.fromJson(Map<String, dynamic> j) {
    final wf = WorkflowItem.fromJson(j);
    final slots = asMap(j['slots']);
    return VideoStudioItem(
      wf: wf,
      slotImages: asInt(slots['images']),
      slotAudios: asInt(slots['audios']),
      slotVideos: asInt(slots['videos']),
      hasAspect: asBool(j['hasAspect'], true),
      hasSeed: asBool(j['hasSeed'], true),
      mode: asStr(j['mode']),
      modeLabel: asStr(j['modeLabel']),
      resolution: asMap(j['resolution']),
      durationDefault: asInt(j['durationDefault'] ?? j['defaultSeconds']),
    );
  }
}

class VideoStudioCatalog {
  final List<VideoStudioItem> workflows;
  final bool upscaleAvailable;
  const VideoStudioCatalog({this.workflows = const [], this.upscaleAvailable = false});

  factory VideoStudioCatalog.fromJson(Map<String, dynamic> j) => VideoStudioCatalog(
        workflows: asMapList(j['workflows']).map(VideoStudioItem.fromJson).toList(),
        upscaleAvailable: asBool(asMap(j['upscale'])['available']),
      );
}

class MvSegment {
  int idx;
  double start;
  double end;
  String note;

  MvSegment({required this.idx, required this.start, required this.end, this.note = ''});

  factory MvSegment.fromJson(Map<String, dynamic> j) => MvSegment(
        idx: asInt(j['idx']),
        start: asDouble(j['start']),
        end: asDouble(j['end']),
        note: asStr(j['note'] ?? j['desc'] ?? j['text']),
      );

  double get duration => (end - start).clamp(0, 1e9);
  Map<String, dynamic> toJson() => {'start': start, 'end': end, if (note.trim().isNotEmpty) 'note': note.trim()};
}

class MvAnalysis {
  final String assetId;
  final String name;
  final double duration;
  final List<MvSegment> segments;
  final String method;

  const MvAnalysis({required this.assetId, this.name = '', this.duration = 0, this.segments = const [], this.method = ''});

  factory MvAnalysis.fromJson(Map<String, dynamic> j) => MvAnalysis(
        assetId: asStr(j['asset_id']),
        name: asStr(j['name']),
        duration: asDouble(j['duration']),
        segments: asMapList(j['segments']).map(MvSegment.fromJson).toList(),
        method: asStr(j['method']),
      );
}

class ChatMessage {
  final String id;
  final String conversationId;
  final String role; // user / assistant / task
  final String content;
  final Map<String, dynamic> meta;
  final int createdAt;

  const ChatMessage({required this.id, this.conversationId = '', this.role = 'assistant', this.content = '', this.meta = const {}, this.createdAt = 0});

  factory ChatMessage.fromJson(Map<String, dynamic> j) => ChatMessage(
        id: asStr(j['id']),
        conversationId: asStr(j['conversation_id']),
        role: asStr(j['role'], 'assistant'),
        content: asStr(j['content']),
        meta: asMap(j['meta']),
        createdAt: asInt(j['created_at']),
      );

  bool get isUser => role == 'user';
  bool get isTask => role == 'task';
}

class ConversationItem {
  final String id;
  final String projectId;
  final String title;
  final String kbId;
  final bool pinned;
  final int createdAt;
  final int lastAt;
  final String origin;
  final String scriptId;

  const ConversationItem({
    required this.id,
    this.projectId = '',
    this.title = '新对话',
    this.kbId = '',
    this.pinned = false,
    this.createdAt = 0,
    this.lastAt = 0,
    this.origin = '',
    this.scriptId = '',
  });

  factory ConversationItem.fromJson(Map<String, dynamic> j) => ConversationItem(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        title: asStr(j['title'], '新对话'),
        kbId: asStr(j['kb_id']),
        pinned: asBool(j['pinned']),
        createdAt: asInt(j['created_at']),
        lastAt: asInt(j['last_at']),
        origin: asStr(j['origin']),
        scriptId: asStr(j['script_id']),
      );
}

class ExpertItem {
  final String id;
  final String name;
  final String avatar;
  final String descr;
  final int skills;
  const ExpertItem({required this.id, this.name = '', this.avatar = '', this.descr = '', this.skills = 0});

  factory ExpertItem.fromJson(Map<String, dynamic> j) => ExpertItem(
        id: asStr(j['id']),
        name: asStr(j['name']),
        avatar: asStr(j['avatar']),
        descr: asStr(j['descr']),
        skills: asInt(j['skills']),
      );
}

class KbBase {
  final String id;
  final String name;
  final String description;
  final String projectId;
  final int docs;
  final bool enabled;
  final int updatedAt;
  const KbBase({required this.id, this.name = '', this.description = '', this.projectId = '', this.docs = 0, this.enabled = true, this.updatedAt = 0});

  factory KbBase.fromJson(Map<String, dynamic> j) => KbBase(
        id: asStr(j['id']),
        name: asStr(j['name'], '未命名项目库'),
        description: asStr(j['description']),
        projectId: asStr(j['project_id']),
        docs: asInt(j['docs']),
        enabled: asBool(j['enabled'], true),
        updatedAt: asInt(j['updated_at']),
      );
}

class KbFolder {
  final String id;
  final String kbId;
  final String parentId;
  final String name;
  const KbFolder({required this.id, this.kbId = '', this.parentId = '', this.name = ''});

  factory KbFolder.fromJson(Map<String, dynamic> j) => KbFolder(id: asStr(j['id']), kbId: asStr(j['kb_id']), parentId: asStr(j['parent_id']), name: asStr(j['name']));
}

class KbDoc {
  final String id;
  final String kbId;
  final String folderId;
  final String name;
  final String ext;
  final int size;
  final int chunks;
  final String status;
  final String kind;
  final String source;
  final int updatedAt;
  const KbDoc({required this.id, this.kbId = '', this.folderId = '', this.name = '', this.ext = '', this.size = 0, this.chunks = 0, this.status = '就绪', this.kind = '', this.source = '', this.updatedAt = 0});

  factory KbDoc.fromJson(Map<String, dynamic> j) => KbDoc(
        id: asStr(j['id']),
        kbId: asStr(j['kb_id']),
        folderId: asStr(j['folder_id']),
        name: asStr(j['name']),
        ext: asStr(j['ext']),
        size: asInt(j['size']),
        chunks: asInt(j['chunks']),
        status: asStr(j['status'], '就绪'),
        kind: asStr(j['kind']),
        source: asStr(j['source']),
        updatedAt: asInt(j['updated_at']),
      );
}

class TeamTask {
  final String id;
  final String projectId;
  final String scriptId;
  final String title;
  final String category;
  final String categoryLabel;
  final String scope;
  final String assignee;
  final String requirement;
  final String status;
  final String statusLabel;
  final int itemCount;
  final int submittedCount;
  final Map<String, dynamic> package;
  final Map<String, dynamic> submission;
  final Map<String, dynamic> review;
  final List<dynamic> files;
  final int createdAt;
  final int updatedAt;

  const TeamTask({
    required this.id,
    this.projectId = '',
    this.scriptId = '',
    this.title = '',
    this.category = '',
    this.categoryLabel = '',
    this.scope = 'episode',
    this.assignee = '',
    this.requirement = '',
    this.status = 'dispatched',
    this.statusLabel = '',
    this.itemCount = 0,
    this.submittedCount = 0,
    this.package = const {},
    this.submission = const {},
    this.review = const {},
    this.files = const [],
    this.createdAt = 0,
    this.updatedAt = 0,
  });

  factory TeamTask.fromJson(Map<String, dynamic> j) => TeamTask(
        id: asStr(j['id']),
        projectId: asStr(j['project_id']),
        scriptId: asStr(j['script_id']),
        title: asStr(j['title']),
        category: asStr(j['category']),
        categoryLabel: asStr(j['category_label']),
        scope: asStr(j['scope'], 'episode'),
        assignee: asStr(j['assignee']),
        requirement: asStr(j['requirement']),
        status: asStr(j['status'], 'dispatched'),
        statusLabel: asStr(j['status_label']),
        itemCount: asInt(j['item_count']),
        submittedCount: asInt(j['submitted_count']),
        package: asMap(j['package']),
        submission: asMap(j['submission']),
        review: asMap(j['review']),
        files: j['files'] is List ? (j['files'] as List) : const [],
        createdAt: asInt(j['created_at']),
        updatedAt: asInt(j['updated_at']),
      );

  String get label {
    if (statusLabel.isNotEmpty) return statusLabel;
    const m = {'dispatched': '已派单', 'submitted': '待验收', 'accepted': '已验收', 'rework': '需返修', 'cancelled': '已取消'};
    return m[status] ?? status;
  }
}

class PromptVersion {
  final String id;
  final String prompt;
  final String source;
  final int createdAt;

  const PromptVersion({required this.id, this.prompt = '', this.source = '', this.createdAt = 0});

  factory PromptVersion.fromJson(Map<String, dynamic> j) => PromptVersion(
        id: asStr(j['id']),
        prompt: asStr(j['prompt']),
        source: asStr(j['source']),
        createdAt: asInt(j['created_at']),
      );
}
