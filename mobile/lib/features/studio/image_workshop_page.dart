import 'dart:async';
import 'dart:io';
  // ignore: unnecessary_import
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/request_builders.dart';
import '../shared/widgets.dart';
import 'media_pick.dart';
import 'studio_state.dart';

class _Ref {
  final Uint8List? bytes;
  final String? assetId;
  final String name;
  _Ref({this.bytes, this.assetId, required this.name});
}

class ImageWorkshopPage extends ConsumerStatefulWidget {
  const ImageWorkshopPage({super.key});

  @override
  ConsumerState<ImageWorkshopPage> createState() => _ImageWorkshopPageState();
}

class _ImageWorkshopPageState extends ConsumerState<ImageWorkshopPage> {
  static const _aspects = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'];
  static const _samples = ['电影感雨夜街头，霓虹倒影，35mm 胶片质感', '国风工笔人物特写，淡青色调，细腻发丝', '赛博朋克城市俯瞰，蓝紫霓虹，高对比'];

  final _promptCtrl = TextEditingController();
  final _negCtrl = TextEditingController();
  ImageModelsCatalog? _models;
  ImageModelOption? _sel;
  String _aspect = '1:1';
  final List<_Ref> _refs = [];
  bool _negOpen = false;
  bool _advOpen = false;
  int _steps = 30;
  double _cfg = 3.0;
  bool _loading = true;
  String _err = '';
  bool _busy = false;
  bool _polishing = false;
  final List<TaskItem> _myTasks = [];
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _prefill());
    _loadModels();
  }

  @override
  void dispose() {
    _poll?.cancel();
    _promptCtrl.dispose();
    _negCtrl.dispose();
    super.dispose();
  }

  void _prefill() {
    final prefs = ref.read(studioPrefsProvider.notifier);
    final seed = prefs.takePromptSeed();
    if (seed.isNotEmpty && _promptCtrl.text.trim().isEmpty) {
      _promptCtrl.text = seed;
    }
    final quoted = prefs.takeQuoted();
    if (quoted.isNotEmpty && _refs.isEmpty) {
      for (final a in quoted.where((e) => e.isImage).take(4)) {
        _refs.add(_Ref(assetId: a.id, name: a.name.isEmpty ? '素材图' : a.name));
      }
    }
    if (mounted) setState(() {});
  }

  Future<void> _loadModels() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final m = await api.imageModels();
      if (!mounted) return;
      setState(() {
        _models = m;
        _sel = m.defaultOption();
        _steps = m.comfySteps > 0 ? m.comfySteps : 30;
        _cfg = m.comfyCfg > 0 ? m.comfyCfg : 3.0;
        _loading = false;
        _err = '';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  void _toast(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _pickModel() async {
    final m = _models;
    if (m == null || m.options.isEmpty) {
      _toast('没有可用模型');
      return;
    }
    final picked = await showAppSheet<ImageModelOption>(
      context,
      title: '选择图片模型',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Padding(padding: EdgeInsets.only(bottom: 6), child: Text('本机 ComfyUI', style: TextStyle(fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w700))),
          ...m.localOptions.map((o) => ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Icon(_sel?.key == o.key ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
                title: Text(o.label, style: const TextStyle(fontSize: 13.5)),
                subtitle: o.sub.isEmpty ? null : Text(o.sub, style: const TextStyle(fontSize: 11, color: AppColors.muted), maxLines: 1, overflow: TextOverflow.ellipsis),
                onTap: () => Navigator.of(context).pop(o),
              )),
          if (m.apiOptions.isNotEmpty) ...[
            const Padding(padding: EdgeInsets.only(top: 8, bottom: 6), child: Text('云端 API（可能计费）', style: TextStyle(fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w700))),
            ...m.apiOptions.map((o) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(_sel?.key == o.key ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
                  title: Text(o.label, style: const TextStyle(fontSize: 13.5)),
                  subtitle: Text(o.sub, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                  onTap: () => Navigator.of(context).pop(o),
                )),
          ],
        ],
      ),
    );
    if (picked != null && mounted) setState(() => _sel = picked);
  }

  Future<void> _addRefs() async {
    if (_refs.length >= 4) {
      _toast('参考图最多 4 张');
      return;
    }
    final act = await showAppSheet<String>(
      context,
      title: '添加参考图（${_refs.length}/4）',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.photo_camera_outlined, color: AppColors.accent), title: const Text('拍照'), onTap: () => Navigator.pop(context, 'camera')),
          ListTile(leading: const Icon(Icons.photo_library_outlined, color: AppColors.accent), title: const Text('相册多选（自动压缩到 ≤2048px）'), onTap: () => Navigator.pop(context, 'gallery')),
          ListTile(leading: const Icon(Icons.collections_bookmark_outlined, color: AppColors.accent), title: const Text('从素材库选图'), onTap: () => Navigator.pop(context, 'assets')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    try {
      if (act == 'camera') {
        final p = await pickImageCamera();
        if (p != null && mounted) setState(() => _refs.add(_Ref(bytes: p.bytes, name: p.name)));
      } else if (act == 'gallery') {
        final list = await pickImagesFromGallery(limit: 4 - _refs.length);
        if (mounted) setState(() => _refs.addAll(list.map((p) => _Ref(bytes: p.bytes, name: p.name))));
      } else if (act == 'assets') {
        final api = ref.read(apiProvider)!;
        final pid = ref.read(studioPrefsProvider).projectId;
        final assets = (await api.assetsList(projectId: pid)).where((a) => a.isImage && a.mediaPath.isNotEmpty).toList();
        if (!mounted) return;
        final a = await showAppSheet<AssetItem>(
          context,
          title: '从素材库选图',
          child: assets.isEmpty
              ? const Text('素材库暂无图片素材', style: TextStyle(color: AppColors.muted))
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  children: assets.take(80).map((it) => ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: Icon(it.kind == 'CHR' || it.kind == 'SCN' || it.kind == 'PRP' ? Icons.style_rounded : Icons.image_rounded, color: AppColors.accent),
                        title: Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text(it.summary, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                        onTap: () => Navigator.of(context).pop(it),
                      )).toList(),
                ),
        );
        if (a != null && mounted) setState(() => _refs.add(_Ref(assetId: a.id, name: a.name.isEmpty ? '素材图' : a.name)));
      }
    } catch (e) {
      _toast('选择失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _polish() async {
    if (_polishing) return;
    final text = _promptCtrl.text.trim();
    if (text.isEmpty) {
      _toast('请先输入提示词');
      return;
    }
    setState(() => _polishing = true);
    try {
      final r = await ref.read(apiProvider)!.skillsPolish(text, name: '图片提示词');
      final out = asStr(r['text']);
      if (!mounted) return;
      if (out.isEmpty) {
        _toast('润色结果为空');
        return;
      }
      final use = await showAppSheet<bool>(
        context,
        title: 'AI 润色结果',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(padding: const EdgeInsets.all(10), decoration: cardDecoration(), child: SelectableText(out, style: const TextStyle(fontSize: 12.5, height: 1.55))),
            const SizedBox(height: 12),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('应用到提示词')),
          ],
        ),
      );
      if (use == true && mounted) setState(() => _promptCtrl.text = out);
    } catch (e) {
      _toast('润色失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _polishing = false);
    }
  }

  Future<String?> _refDataUrl(_Ref r, ApiClient api) async {
    if (r.bytes != null) return toDataUrl(PickedMedia(r.bytes!, r.name));
    if (r.assetId != null) {
      final bytes = await api.getBytes('/api/media/asset/${r.assetId}');
      if (bytes.isEmpty) return null;
      return dataUrlFromBytes(bytes, r.name);
    }
    return null;
  }

  Future<void> _generate() async {
    if (_busy) return;
    final api = ref.read(apiProvider);
    if (api == null) return;
    final prompt = _promptCtrl.text.trim();
    if (prompt.isEmpty) {
      _toast('请输入提示词');
      return;
    }
    final sel = _sel;
    if (sel == null) {
      _toast('请先选择模型');
      return;
    }
    setState(() => _busy = true);
    try {
      final imgs = <String>[];
      for (final r in _refs) {
        final d = await _refDataUrl(r, api);
        if (d != null) imgs.add(d);
      }
      final body = buildImageGenerateBody(
        prompt: prompt,
        negative: _negCtrl.text,
        mode: sel.mode,
        localModel: sel.localModel,
        providerId: sel.providerId,
        model: sel.model,
        aspect: _aspect,
        images: imgs,
        steps: _steps.round(),
        cfg: _cfg,
        projectId: ref.read(studioPrefsProvider).projectId,
      );
      final r = await api.imageGenerate(body);
      final tid = asStr(r['task_id']);
      _toast('已提交图片生成任务');
      if (!mounted) return;
      await _refreshTasks();
      _ensurePoll();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text('任务已提交：$tid'),
          action: SnackBarAction(label: '查看任务', onPressed: () => context.push('/tasks')),
        ));
      }
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (e is ApiException && e.isPaymentRequired) {
        // 全局 402 面板由 main.dart 监听处理，这里只提示不重复弹
      } else {
        _toast('提交失败：$msg');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _ensurePoll() {
    _poll?.cancel();
    _poll = Timer.periodic(const Duration(seconds: 2), (_) async {
      final api = ref.read(apiProvider);
      if (api == null) return;
      await _refreshTasks();
      if (_myTasks.every((t) => !t.isRunning)) {
        _poll?.cancel();
        _poll = null;
      }
    });
  }

  Future<void> _refreshTasks() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final list = await api.tasks(projectId: ref.read(studioPrefsProvider).projectId);
      final mine = list.where((t) => t.type == 'image').take(8).toList();
      if (!mounted) return;
      setState(() {
        _myTasks
          ..clear()
          ..addAll(mine);
      });
      if (_myTasks.any((t) => t.isRunning)) _ensurePoll();
    } catch (_) {}
  }

  Future<void> _shareAsset(String assetId, String name) async {
    final api = ref.read(apiProvider)!;
    try {
      final bytes = await api.getBytes('/api/media/asset/$assetId');
      if (bytes.isEmpty) {
        _toast('图片下载失败');
        return;
      }
      final safe = name.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_');
      final fp = '${Directory.systemTemp.path}/miseva_${DateTime.now().millisecondsSinceEpoch}_$safe.png';
      await File(fp).writeAsBytes(bytes);
      await SharePlus.instance.share(ShareParams(files: [XFile(fp)], text: name));
    } catch (e) {
      _toast('分享失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final media = ref.watch(mediaProvider);
    final prefs = ref.watch(studioPrefsProvider);
    final sel = _sel;
    return Scaffold(
      appBar: AppBar(
        title: const Text('图片工坊'),
        actions: [
          IconButton(tooltip: '刷新模型', onPressed: _loadModels, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      bottomNavigationBar: BottomPrimaryBar(
        label: sel == null ? '请选择模型' : (sel.mode == 'api' ? '立即生成（云端 API）' : '立即生成（本机 ComfyUI）'),
        loading: _busy,
        onPressed: _loading ? null : _generate,
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 52, radius: 12), SizedBox(height: 10), SkeletonBox(height: 140, radius: 16), SizedBox(height: 10), SkeletonBox(height: 120, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _loadModels)
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
                  children: [
                    Material(
                      color: Colors.transparent,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(12),
                        onTap: _pickModel,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                          decoration: cardDecoration(radius: 12),
                          child: Row(children: [
                            Icon(sel?.mode == 'api' ? Icons.cloud_outlined : Icons.memory_rounded, size: 19, color: AppColors.accent),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text(sel?.label ?? '选择模型', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis),
                                Text('${sel?.mode == 'api' ? '云端 API' : '本机 ComfyUI'}${(sel?.sub ?? '').isNotEmpty ? ' · ${sel!.sub}' : ''}${prefs.projectId.isNotEmpty ? ' · 归属项目' : ''}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                              ]),
                            ),
                            const Icon(Icons.expand_more_rounded, color: AppColors.muted),
                          ]),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: cardDecoration(),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(children: [
                            const Text('提示词 *', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                            const Spacer(),
                            TextButton.icon(
                              onPressed: _polishing ? null : _polish,
                              icon: _polishing ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_fix_high_rounded, size: 16),
                              label: const Text('润色', style: TextStyle(fontSize: 12.5)),
                            ),
                          ]),
                          TextField(
                            controller: _promptCtrl,
                            minLines: 3,
                            maxLines: 6,
                            decoration: const InputDecoration(hintText: '描述你想要的画面（主体、场景、光线、风格…）'),
                          ),
                          const SizedBox(height: 8),
                          Wrap(spacing: 6, runSpacing: 6, children: [
                            for (final s in _samples)
                              ActionChip(
                                label: Text(s, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11)),
                                onPressed: () => setState(() => _promptCtrl.text = s),
                              ),
                          ]),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: cardDecoration(),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(children: [
                            const Text('参考图（可选）', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                            const SizedBox(width: 6),
                            Text('${_refs.length}/4', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                            const Spacer(),
                            TextButton.icon(onPressed: _addRefs, icon: const Icon(Icons.add_photo_alternate_outlined, size: 17), label: const Text('添加')),
                          ]),
                          if (_refs.isEmpty)
                            const Text('未添加参考图（纯文生图）。可拍照 / 相册多选 / 从素材库选图；本地图片会自动压缩。', style: TextStyle(fontSize: 12, color: AppColors.muted, height: 1.5))
                          else
                            SizedBox(
                              height: 84,
                              child: ListView.separated(
                                scrollDirection: Axis.horizontal,
                                itemCount: _refs.length,
                                separatorBuilder: (_, __) => const SizedBox(width: 8),
                                itemBuilder: (context, i) {
                                  final r = _refs[i];
                                  return Stack(
                                    children: [
                                      ClipRRect(
                                        borderRadius: BorderRadius.circular(10),
                                        child: SizedBox(
                                          width: 84,
                                          height: 84,
                                          child: r.bytes != null
                                              ? Image.memory(r.bytes!, fit: BoxFit.cover)
                                              : AuthImage(url: media?.asset(r.assetId ?? '') ?? '', headers: media?.headers ?? const {}),
                                        ),
                                      ),
                                      Positioned(
                                        right: 0,
                                        top: 0,
                                        child: GestureDetector(
                                          onTap: () => setState(() => _refs.removeAt(i)),
                                          child: Container(
                                            padding: const EdgeInsets.all(2),
                                            decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle),
                                            child: const Icon(Icons.close_rounded, size: 14, color: Colors.white),
                                          ),
                                        ),
                                      ),
                                    ],
                                  );
                                },
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: cardDecoration(),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('画面比例', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: _aspects.map((a) {
                              final parts = a.split(':');
                              final ar = (double.tryParse(parts[0]) ?? 1) / (double.tryParse(parts[1]) ?? 1);
                              final on = _aspect == a;
                              return GestureDetector(
                                onTap: () => setState(() => _aspect = a),
                                child: Container(
                                  width: 58,
                                  padding: const EdgeInsets.symmetric(vertical: 8),
                                  decoration: BoxDecoration(
                                    color: on ? AppColors.primary.withValues(alpha: 0.22) : AppColors.cardAlt,
                                    borderRadius: BorderRadius.circular(10),
                                    border: Border.all(color: on ? AppColors.accent : AppColors.border, width: on ? 1.5 : 1),
                                  ),
                                  child: Column(children: [
                                    Container(
                                      width: ar >= 1 ? 26 : 26 * ar,
                                      height: ar >= 1 ? 26 / ar : 26,
                                      decoration: BoxDecoration(color: on ? AppColors.accent : AppColors.muted, borderRadius: BorderRadius.circular(3)),
                                    ),
                                    const SizedBox(height: 5),
                                    Text(a, style: TextStyle(fontSize: 10.5, color: on ? Colors.white : AppColors.muted)),
                                  ]),
                                ),
                              );
                            }).toList(),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    Container(
                      decoration: cardDecoration(),
                      child: Column(
                        children: [
                          ListTile(
                            dense: true,
                            leading: const Icon(Icons.tune_rounded, size: 18, color: AppColors.accent),
                            title: Text('高级参数${sel?.mode == 'api' ? '（仅本机模型生效）' : ''}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                            trailing: Icon(_advOpen ? Icons.expand_less_rounded : Icons.expand_more_rounded, color: AppColors.muted),
                            onTap: () => setState(() => _advOpen = !_advOpen),
                          ),
                          if (_advOpen)
                            Padding(
                              padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                              child: Column(
                                children: [
                                  Row(children: [
                                    const SizedBox(width: 64, child: Text('步数', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                                    Expanded(child: Slider(value: _steps.toDouble().clamp(4, 60), min: 4, max: 60, divisions: 28, label: '$_steps', onChanged: (v) => setState(() => _steps = v.round()))),
                                    SizedBox(width: 30, child: Text('$_steps', textAlign: TextAlign.right, style: const TextStyle(fontSize: 12.5))),
                                  ]),
                                  Row(children: [
                                    const SizedBox(width: 64, child: Text('引导强度', style: TextStyle(fontSize: 12, color: AppColors.muted))),
                                    Expanded(child: Slider(value: _cfg.clamp(1, 12).toDouble(), min: 1, max: 12, divisions: 22, label: _cfg.toStringAsFixed(1), onChanged: (v) => setState(() => _cfg = double.parse(v.toStringAsFixed(1))))),
                                    SizedBox(width: 30, child: Text(_cfg.toStringAsFixed(1), textAlign: TextAlign.right, style: const TextStyle(fontSize: 12.5))),
                                  ]),
                                ],
                              ),
                            ),
                          ListTile(
                            dense: true,
                            leading: const Icon(Icons.block_rounded, size: 18, color: AppColors.muted),
                            title: const Text('负面提示词', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                            trailing: Icon(_negOpen ? Icons.expand_less_rounded : Icons.expand_more_rounded, color: AppColors.muted),
                            onTap: () => setState(() => _negOpen = !_negOpen),
                          ),
                          if (_negOpen)
                            Padding(
                              padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                              child: TextField(controller: _negCtrl, minLines: 2, maxLines: 4, decoration: const InputDecoration(hintText: '不希望出现的元素（低质量、模糊、畸形手指…）')),
                            ),
                        ],
                      ),
                    ),
                    if (_myTasks.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                        const Text('本次提交任务与最近图片', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                        TextButton(onPressed: _refreshTasks, child: const Text('刷新')),
                      ]),
                      ..._myTasks.map((t) => _taskCard(t, media)),
                    ],
                  ],
                ),
    );
  }

  Widget _taskCard(TaskItem t, dynamic media) {
    final color = t.isDone ? AppColors.ok : (t.isFailed ? AppColors.danger : AppColors.accent);
    final assetId = asStr(t.result['asset_id']);
    final headers = media?.headers as Map<String, String>? ?? const <String, String>{};
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: cardDecoration(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            Icon(t.isDone ? Icons.check_circle_outline_rounded : (t.isFailed ? Icons.error_outline_rounded : Icons.hourglass_top_rounded), size: 18, color: color),
            const SizedBox(width: 8),
            Expanded(child: Text(t.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700))),
            Text(t.isDone ? '已完成' : (t.isFailed ? '失败' : '生成中 ${t.progress}%'), style: TextStyle(fontSize: 11, color: color)),
          ]),
          if (t.isRunning) ...[
            const SizedBox(height: 8),
            ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: t.progress <= 0 ? null : (t.progress / 100).clamp(0.0, 1.0), minHeight: 4, backgroundColor: AppColors.cardAlt, valueColor: AlwaysStoppedAnimation<Color>(color))),
          ],
          if (t.isFailed && t.error.isNotEmpty) Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: Text(t.error, style: const TextStyle(fontSize: 12, color: AppColors.danger, height: 1.45))),
              InkWell(
                onTap: () async {
                  await Clipboard.setData(ClipboardData(text: t.error));
                  _toast('报错已复制');
                },
                child: const Padding(padding: EdgeInsets.all(4), child: Icon(Icons.copy_rounded, size: 15, color: AppColors.danger)),
              ),
            ]),
          ),
          if (t.isDone && assetId.isNotEmpty) ...[
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: AspectRatio(
                aspectRatio: 16 / 9,
                child: AuthImage(url: media?.asset(assetId) ?? '', headers: headers, fit: BoxFit.cover),
              ),
            ),
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 8, children: [
              OutlinedButton.icon(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => MediaGalleryPage(items: [(url: media?.asset(assetId) ?? '', isVideo: false)], headers: headers))),
                icon: const Icon(Icons.zoom_in_rounded, size: 17),
                label: const Text('查看大图'),
              ),
              OutlinedButton.icon(onPressed: () => _shareAsset(assetId, t.title), icon: const Icon(Icons.ios_share_rounded, size: 17), label: const Text('分享 / 保存')),
              OutlinedButton.icon(
                onPressed: () => setState(() => _refs.add(_Ref(assetId: assetId, name: '生成图'))),
                icon: const Icon(Icons.add_photo_alternate_outlined, size: 17),
                label: const Text('设为参考图'),
              ),
              OutlinedButton.icon(
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: _promptCtrl.text));
                  _toast('提示词已复制');
                },
                icon: const Icon(Icons.copy_rounded, size: 17),
                label: const Text('复制提示词'),
              ),
            ]),
            const Padding(padding: EdgeInsets.only(top: 6), child: Text('生成结果已自动登记到素材库（归属当前项目）', style: TextStyle(fontSize: 11, color: AppColors.muted))),
          ],
        ],
      ),
    );
  }
}
