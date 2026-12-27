import '../models/models.dart';

/// 纯函数请求体构造器（无副作用，便于单元测试与复用）。

Map<String, dynamic> buildImageGenerateBody({
  required String prompt,
  String negative = '',
  String mode = 'local',
  String localModel = '',
  String providerId = '',
  String model = '',
  String aspect = '1:1',
  List<String> images = const [],
  int? steps,
  double? cfg,
  String projectId = '',
}) {
  final b = <String, dynamic>{'prompt': prompt.trim(), 'mode': mode == 'api' ? 'api' : 'local', 'aspect': aspect};
  if (projectId.trim().isNotEmpty) b['project_id'] = projectId.trim();
  if (negative.trim().isNotEmpty) b['negative'] = negative.trim();
  if (mode == 'api') {
    if (providerId.isNotEmpty) b['provider_id'] = providerId;
    if (model.isNotEmpty) b['model'] = model;
  } else {
    if (localModel.isNotEmpty) b['local_model'] = localModel;
    if (steps != null && steps > 0) b['steps'] = steps;
    if (cfg != null && cfg > 0) b['cfg'] = cfg;
  }
  if (images.isNotEmpty) b['images'] = images;
  return b;
}

Map<String, dynamic> buildWorkflowRunBody({
  required String prompt,
  List<String> images = const [],
  List<String> audios = const [],
  List<String> videos = const [],
  String negative = '',
  String aspect = '',
  int? seconds,
  int? seed,
  int? steps,
  String projectId = '',
  Map<String, dynamic>? studio,
}) {
  final b = <String, dynamic>{'prompt': prompt.trim()};
  if (projectId.trim().isNotEmpty) b['project_id'] = projectId.trim();
  if (images.isNotEmpty) b['images'] = images;
  if (audios.isNotEmpty) b['audios'] = audios;
  if (videos.isNotEmpty) b['videos'] = videos;
  if (negative.trim().isNotEmpty) b['negative'] = negative.trim();
  if (aspect.isNotEmpty) b['aspect'] = aspect;
  if (seconds != null && seconds > 0) b['seconds'] = seconds;
  if (seed != null && seed > 0) b['seed'] = seed;
  if (steps != null && steps > 0) b['steps'] = steps;
  if (studio != null && studio.isNotEmpty) b['studio'] = studio;
  return b;
}

/// 本机视频方案提交体（与桌面 VideoStudioWorkbench 一致：studio 块里带 ratio/resolution/duration/seed）
Map<String, dynamic> buildVideoStudioRunBody({
  required String workflowId,
  required String prompt,
  required int duration,
  required String ratio,
  String resolution = '480p',
  int? seed,
  List<String> images = const [],
  List<String> audios = const [],
  List<String> videos = const [],
}) {
  final dur = duration.clamp(DurationRange.globalMin, DurationRange.globalMax);
  return buildWorkflowRunBody(
    prompt: prompt,
    images: images,
    audios: audios,
    videos: videos,
    studio: {
      'workflowId': workflowId,
      'ratio': ratio,
      'resolution': resolution,
      'duration': dur,
      if (seed != null && seed > 0) 'seed': seed,
    },
  );
}

Map<String, dynamic> buildVideosGenerateBody({
  required String prompt,
  required String providerId,
  required String model,
  required int duration,
  String ratio = '16:9',
  String resolution = '720p',
  String taskType = 'auto',
  bool audio = true,
  bool watermark = false,
  List<String> images = const [],
  String firstFrame = '',
  String lastFrame = '',
  String projectId = '',
}) {
  final dur = duration.clamp(DurationRange.globalMin, DurationRange.globalMax);
  final b = <String, dynamic>{
    'prompt': prompt.trim(),
    'provider_id': providerId,
    'model': model,
    'duration': dur,
    'ratio': ratio,
    'resolution': resolution,
    'task_type': taskType,
    'audio': audio,
    'watermark': watermark,
  };
  if (projectId.trim().isNotEmpty) b['project_id'] = projectId.trim();
  if (images.isNotEmpty) b['images'] = images;
  if (firstFrame.isNotEmpty) b['first_frame'] = firstFrame;
  if (lastFrame.isNotEmpty) b['last_frame'] = lastFrame;
  return b;
}

/// MV 分析只允许传 asset_id
Map<String, dynamic> buildMvAnalyzeBody(String assetId) => {'asset_id': assetId.trim()};

Map<String, dynamic> buildMvCreateBody({
  required String assetId,
  required List<MvSegment> segments,
  String name = '',
  String concept = '',
  String style = '',
  String projectId = '',
}) {
  final b = <String, dynamic>{
    'asset_id': assetId.trim(),
    'segments': segments.map((s) => {'start': s.start, 'end': s.end}).toList(),
  };
  if (projectId.trim().isNotEmpty) b['project_id'] = projectId.trim();
  if (name.trim().isNotEmpty) b['name'] = name.trim();
  if (concept.trim().isNotEmpty) b['concept'] = concept.trim();
  if (style.trim().isNotEmpty) b['style'] = style.trim();
  return b;
}

class WorkflowRequirementCheck {
  final bool ok;
  final String message;
  const WorkflowRequirementCheck(this.ok, [this.message = '']);
}

/// 工作流参考素材 / 提示词必填校验（未满足时 UI 禁止提交并说明差多少）
WorkflowRequirementCheck checkWorkflowRequirements(
  WorkflowItem wf, {
  required int images,
  required int audios,
  required int videos,
  required bool hasPrompt,
}) {
  if (wf.requiredImages > images) {
    return WorkflowRequirementCheck(false, '此工作流至少需要 ${wf.requiredImages} 张参考图（当前 $images 张，还差 ${wf.requiredImages - images} 张）');
  }
  if (wf.requiredAudios > audios) {
    return WorkflowRequirementCheck(false, '此工作流至少需要 ${wf.requiredAudios} 个参考音频（当前 $audios 个，还差 ${wf.requiredAudios - audios} 个）');
  }
  if (wf.requiredVideos > videos) {
    return WorkflowRequirementCheck(false, '此工作流至少需要 ${wf.requiredVideos} 个参考视频（当前 $videos 个，还差 ${wf.requiredVideos - videos} 个）');
  }
  if (!hasPrompt && images == 0 && audios == 0 && videos == 0) {
    return const WorkflowRequirementCheck(false, '请输入提示词或提供参考素材');
  }
  return const WorkflowRequirementCheck(true);
}

/// 视频时长区间：全局 5–15s 与工作流区间取交集，无交集时 empty=true
DurationRange videoDurationRange(WorkflowItem? wf) => DurationRange.forWorkflow(wf);
