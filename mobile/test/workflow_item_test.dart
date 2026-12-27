import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/core/models/models.dart';

void main() {
  test('WorkflowItem 扩展解析：required 对象、aspects List/Map 都正确', () {
    final wf = WorkflowItem.fromJson({
      'id': 'w1',
      'name': '测试视频',
      'use': 'video',
      'category': '短剧',
      'description': '一段描述',
      'source': '内置',
      'durationMin': 8,
      'durationMax': 12,
      'defaultSeconds': 10,
      'runnable': false,
      'missingNodes': ['FooNode'],
      'missingModels': ['bar.safetensors'],
      'required': {'images': 2, 'audios': 1, 'videos': 0},
      'nodeCount': 18,
      'aspects': {'16:9': 'wide', '9:16': 'tall'},
    });
    expect(wf.id, 'w1');
    expect(wf.description, '一段描述');
    expect(wf.requiredImages, 2);
    expect(wf.requiredAudios, 1);
    expect(wf.requiredVideos, 0);
    expect(wf.requiredTotal, 3);
    expect(wf.nodeCount, 18);
    expect(wf.runnable, false);
    expect(wf.missingNodes, ['FooNode']);
    expect(wf.missingModels, ['bar.safetensors']);
    expect(wf.aspects, ['16:9', '9:16']);
    expect(wf.hasDurationRange, true);
    expect(wf.isVideo, true);

    final wf2 = WorkflowItem.fromJson({'id': 'w2', 'aspects': ['1:1', '4:3']});
    expect(wf2.aspects, ['1:1', '4:3']);
    expect(wf2.requiredImages, 0);
    expect(wf2.runnable, true);
    expect(wf2.hasDurationRange, false);
    // 缺 required / aspects 字段不崩
    final wf3 = WorkflowItem.fromJson({'id': 'w3'});
    expect(wf3.aspects, isEmpty);
    expect(wf3.requiredTotal, 0);
  });

  test('旧构造调用兼容（P1 的测试/页面写法仍可编译）', () {
    const wf = WorkflowItem(id: 'legacy', name: '旧构造', use: 'video', durationMin: 0, durationMax: 0, defaultSeconds: 0);
    expect(wf.id, 'legacy');
    expect(wf.requiredImages, 0);
    expect(wf.description, '');
  });

  test('AssetItem 宽容解析 + 中文类型标签', () {
    final a = AssetItem.fromJson({
      'id': 'a1',
      'project_id': 'p1',
      'kind': 'CHR',
      'name': '女主',
      'path': 'p1/chars/hero.png',
      'prompt': '黑发女主',
      'meta': {'width': 1024, 'height': 1024},
      'category': 'image',
      'url': '/media/p1/chars/hero.png',
      'created_at': 100,
      'exists': true,
    });
    expect(a.kindLabel, '角色');
    expect(a.isImage, true);
    expect(a.mediaPath, '/media/p1/chars/hero.png');
    expect(a.summary, '角色 · 1024×1024');
    expect(assetKindLabel('AUD'), '音频');
    expect(assetKindLabel('VID'), '视频');
    expect(assetKindLabel('image'), '图片');
    final lower = AssetItem.fromJson({'id': 'a2', 'kind': 'video', 'path': 'p2/v.mp4'});
    expect(lower.isVideo, true);
    expect(lower.kindLabel, '视频');
  });

  test('VideoStudioItem / ImageModelsCatalog / VideoModelsCatalog 解析', () {
    final vs = VideoStudioItem.fromJson({
      'id': 'cinecore-v24',
      'name': 'CineCore v24',
      'use': 'video',
      'required': {'images': 1},
      'runnable': true,
      'aspects': {'16:9': 'a', '9:16': 'b'},
      'durationMin': 5,
      'durationMax': 15,
      'slots': {'images': 2, 'audios': 1, 'videos': 0},
      'hasAspect': true,
      'hasSeed': true,
      'mode': 't2v',
      'modeLabel': '文生视频',
      'resolution': {'480p': 1, '720p': 2},
      'durationDefault': 8,
    });
    expect(vs.wf.id, 'cinecore-v24');
    expect(vs.slotImages, 2);
    expect(vs.slotAudios, 1);
    expect(vs.resolution.keys, ['480p', '720p']);
    expect(vs.durationDefault, 8);

    final im = ImageModelsCatalog.fromJson({
      'local': [
        {'id': 'qwen', 'name': 'Qwen-Image', 'desc': 'q'},
        {'id': 'ckpt:flux.safetensors', 'name': 'flux', 'desc': 'flux.safetensors'},
      ],
      'api': [
        {'provider_id': 'p1', 'provider_name': '火山', 'models': ['seedream-4']},
      ],
      'active': {'provider_id': 'p1', 'model': 'seedream-4'},
      'comfy': {'steps': 28, 'cfg': 3.5},
    });
    expect(im.localOptions.length, 2);
    expect(im.apiOptions.length, 1);
    expect(im.options.length, 3);
    expect(im.apiOptions.first.key, 'api:p1|seedream-4');
    expect(im.defaultOption()?.key, 'api:p1|seedream-4');
    expect(im.comfySteps, 28);
    expect(im.comfyCfg, 3.5);

    final vm = VideoModelsCatalog.fromJson({
      'api': [
        {'provider_id': 'p2', 'provider_name': '百炼', 'models': ['wan2.5']},
      ],
    });
    expect(vm.api.single.model, 'wan2.5');
    expect(vm.api.single.key, 'api:p2|wan2.5');
  });
}
