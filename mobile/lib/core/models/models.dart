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
  });

  factory AppSession.fromJson(Map<String, dynamic> j) => AppSession(
        origin: asStr(j['origin']),
        instanceId: asStr(j['instance_id']),
        instanceName: asStr(j['instance_name'], '觅映'),
        token: asStr(j['token'] ?? j['device_token']),
        deviceId: asStr(j['device_id']),
        role: asStr(j['role'], 'operator'),
        deviceName: asStr(j['device_name'] ?? j['name']),
        scopes: asMap(j['scopes']),
        platform: asStr(j['platform']),
      );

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

class WorkflowItem {
  final String id;
  final String name;
  final String use;
  final String category;
  final int durationMin;
  final int durationMax;
  final int defaultSeconds;
  final bool runnable;
  final List<String> aspects;
  final List<String> missingNodes;
  final List<String> missingModels;

  const WorkflowItem({
    required this.id,
    this.name = '',
    this.use = '',
    this.category = '',
    this.durationMin = 0,
    this.durationMax = 0,
    this.defaultSeconds = 0,
    this.runnable = true,
    this.aspects = const [],
    this.missingNodes = const [],
    this.missingModels = const [],
  });

  factory WorkflowItem.fromJson(Map<String, dynamic> j) => WorkflowItem(
        id: asStr(j['id']),
        name: asStr(j['name']),
        use: asStr(j['use']),
        category: asStr(j['category']),
        durationMin: asInt(j['durationMin']),
        durationMax: asInt(j['durationMax']),
        defaultSeconds: asInt(j['defaultSeconds']),
        runnable: asBool(j['runnable'], true),
        aspects: (j['aspects'] is List) ? (j['aspects'] as List).map((e) => e.toString()).toList() : ((j['aspects'] is Map) ? (j['aspects'] as Map).keys.map((e) => e.toString()).toList() : const []),
        missingNodes: (j['missingNodes'] is List) ? (j['missingNodes'] as List).map((e) => e.toString()).toList() : const [],
        missingModels: (j['missingModels'] is List) ? (j['missingModels'] as List).map((e) => e.toString()).toList() : const [],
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
