import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/core/models/models.dart';
import 'package:miseva_mobile/core/network/request_builders.dart';

WorkflowItem _wf({int min = 0, int max = 0, int ri = 0, int ra = 0, int rv = 0}) =>
    WorkflowItem(id: 'w', name: 'w', use: 'video', durationMin: min, durationMax: max, requiredImages: ri, requiredAudios: ra, requiredVideos: rv);

void main() {
  group('视频时长 5–15 交集纯函数', () {
    test('[5,15] 原样；[8,12] 交集 8–12；[16,30] 无交集并提示换工作流', () {
      final a = videoDurationRange(_wf(min: 5, max: 15));
      expect(a.empty, isFalse);
      expect(a.min, 5);
      expect(a.max, 15);

      final b = videoDurationRange(_wf(min: 8, max: 12));
      expect(b.empty, isFalse);
      expect(b.min, 8);
      expect(b.max, 12);

      final c = videoDurationRange(_wf(min: 16, max: 30));
      expect(c.empty, isTrue);
      expect(c.emptyHint, contains('请更换工作流'));

      // 未声明区间时仍锁在 5–15，不允许超 15 秒
      final d = videoDurationRange(_wf());
      expect(d.min, 5);
      expect(d.max, 15);
      expect(d.clampValue(30), 15);
      expect(d.clampValue(1), 5);
    });
  });

  group('请求体构造', () {
    test('buildImageGenerateBody：必带 prompt 与正确 mode', () {
      final local = buildImageGenerateBody(
        prompt: ' 雨夜街头 ',
        mode: 'local',
        localModel: 'qwen',
        aspect: '16:9',
        steps: 30,
        cfg: 3.0,
        images: ['data:image/png;base64,AAA'],
        negative: ' blurry ',
        projectId: 'p1',
      );
      expect(local['prompt'], '雨夜街头');
      expect(local['mode'], 'local');
      expect(local['local_model'], 'qwen');
      expect(local['aspect'], '16:9');
      expect(local['steps'], 30);
      expect(local['cfg'], 3.0);
      expect(local['negative'], 'blurry');
      expect(local['project_id'], 'p1');
      expect(local['images'], ['data:image/png;base64,AAA']);
      expect(local.containsKey('provider_id'), false);

      final api = buildImageGenerateBody(prompt: 'x', mode: 'api', providerId: 'pv', model: 'm1', localModel: 'qwen', steps: 30);
      expect(api['mode'], 'api');
      expect(api['provider_id'], 'pv');
      expect(api['model'], 'm1');
      expect(api.containsKey('local_model'), false);
      expect(api.containsKey('steps'), false);

      // 空 prompt 仍是必带键（由调用方校验拦截）
      final empty = buildImageGenerateBody(prompt: '');
      expect(empty.containsKey('prompt'), true);
      expect(empty['mode'], 'local');
    });

    test('buildVideoStudioRunBody：studio 块带 ratio/resolution/duration(5–15)/seed，与桌面一致', () {
      final b = buildVideoStudioRunBody(
        workflowId: 'cinecore-v24',
        prompt: '镜头推进',
        duration: 8,
        ratio: '9:16',
        resolution: '720p',
        seed: 123,
        images: ['/media/video_studio/a.png'],
        audios: ['/media/video_studio/a.mp3'],
        videos: ['/media/video_studio/a.mp4'],
      );
      expect(b['prompt'], '镜头推进');
      expect(b['images'], ['/media/video_studio/a.png']);
      expect(b['audios'], ['/media/video_studio/a.mp3']);
      expect(b['videos'], ['/media/video_studio/a.mp4']);
      final st = b['studio'] as Map<String, dynamic>;
      expect(st['workflowId'], 'cinecore-v24');
      expect(st['ratio'], '9:16');
      expect(st['resolution'], '720p');
      expect(st['duration'], 8);
      expect(st['seed'], 123);

      // 超界时长被夹到 5–15
      final over = buildVideoStudioRunBody(workflowId: 'w', prompt: 'p', duration: 40, ratio: '16:9');
      expect((over['studio'] as Map)['duration'], 15);
      final under = buildVideoStudioRunBody(workflowId: 'w', prompt: 'p', duration: 1, ratio: '16:9');
      expect((under['studio'] as Map)['duration'], 5);
    });

    test('buildVideosGenerateBody（云端 API）：duration 5–15、task_type/audio/watermark/首尾帧/参考图', () {
      final b = buildVideosGenerateBody(
        prompt: '海边日落',
        providerId: 'pv',
        model: 'seedance-2.5',
        duration: 99,
        ratio: '9:16',
        resolution: '1080p',
        taskType: 'reference',
        audio: false,
        watermark: true,
        images: ['/media/uploads/u_1.jpg'],
        firstFrame: '/media/uploads/first.jpg',
        lastFrame: '/media/uploads/last.jpg',
        projectId: 'p1',
      );
      expect(b['prompt'], '海边日落');
      expect(b['provider_id'], 'pv');
      expect(b['model'], 'seedance-2.5');
      expect(b['duration'], 15);
      expect(b['ratio'], '9:16');
      expect(b['resolution'], '1080p');
      expect(b['task_type'], 'reference');
      expect(b['audio'], false);
      expect(b['watermark'], true);
      expect(b['first_frame'], '/media/uploads/first.jpg');
      expect(b['last_frame'], '/media/uploads/last.jpg');
      expect(b['images'], ['/media/uploads/u_1.jpg']);
      expect(b['project_id'], 'p1');
      expect(buildVideosGenerateBody(prompt: 'x', providerId: 'p', model: 'm', duration: 2)['duration'], 5);
    });

    test('MV：analyze 只传 {asset_id}；create segments 只保留 start/end', () {
      expect(buildMvAnalyzeBody(' a1 '), {'asset_id': 'a1'});
      expect(buildMvAnalyzeBody('a1').keys.toList(), ['asset_id']);

      final segs = [MvSegment(idx: 1, start: 0, end: 4.5, note: '开场'), MvSegment(idx: 2, start: 4.5, end: 9, note: '高潮')];
      final b = buildMvCreateBody(assetId: 'a1', segments: segs, name: '雨夜', concept: '释怀', style: '冷青', projectId: 'p1');
      expect(b['asset_id'], 'a1');
      expect(b['name'], '雨夜');
      expect(b['concept'], '释怀');
      expect(b['style'], '冷青');
      expect(b['project_id'], 'p1');
      final list = b['segments'] as List;
      expect(list.length, 2);
      expect(list.first, {'start': 0.0, 'end': 4.5});
      expect(list.last, {'start': 4.5, 'end': 9.0});
    });

    test('工作流必填参考素材校验：未满足禁止提交并提示差多少', () {
      final wf = _wf(ri: 2, ra: 1, rv: 0);
      final c1 = checkWorkflowRequirements(wf, images: 1, audios: 1, videos: 0, hasPrompt: true);
      expect(c1.ok, isFalse);
      expect(c1.message, contains('还差 1 张'));
      final c2 = checkWorkflowRequirements(wf, images: 2, audios: 0, videos: 0, hasPrompt: true);
      expect(c2.ok, isFalse);
      expect(c2.message, contains('参考音频'));
      final c3 = checkWorkflowRequirements(wf, images: 2, audios: 1, videos: 0, hasPrompt: false);
      expect(c3.ok, isTrue);
      // 无必填素材时：空提示词且无素材禁止提交
      final c4 = checkWorkflowRequirements(_wf(), images: 0, audios: 0, videos: 0, hasPrompt: false);
      expect(c4.ok, isFalse);
      final c5 = checkWorkflowRequirements(_wf(), images: 0, audios: 0, videos: 0, hasPrompt: true);
      expect(c5.ok, isTrue);
    });
  });
}
