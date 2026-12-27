import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';

/// AI 创意向导（灵感→大纲→剧本→创建）与 上传剧本文件新建
class ProjectWizardPage extends ConsumerStatefulWidget {
  final String initialMode; // ai / upload
  const ProjectWizardPage({super.key, this.initialMode = 'ai'});

  @override
  ConsumerState<ProjectWizardPage> createState() => _ProjectWizardPageState();
}

class _ProjectWizardPageState extends ConsumerState<ProjectWizardPage> {
  late String _mode;
  final _idea = TextEditingController();
  final _genre = TextEditingController(text: '都市情感');
  final _style = TextEditingController(text: '电影感写实');
  final _eps = TextEditingController(text: '10');
  final _dur = TextEditingController(text: '90');
  final _name = TextEditingController();
  final _script = TextEditingController();
  final _outlineText = TextEditingController();
  Map<String, dynamic>? _outlineMap;
  String _status = '';
  String _err = '';
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _mode = widget.initialMode == 'upload' ? 'upload' : 'ai';
  }

  @override
  void dispose() {
    _idea.dispose();
    _genre.dispose();
    _style.dispose();
    _eps.dispose();
    _dur.dispose();
    _name.dispose();
    _script.dispose();
    _outlineText.dispose();
    super.dispose();
  }

  String _pickText(Map<String, dynamic> r, List<String> keys) {
    for (final k in keys) {
      final v = r[k];
      if (v is String && v.trim().isNotEmpty) return v.trim();
    }
    return '';
  }

  Future<void> _genOutline() async {
    if (_busy) return;
    if (_idea.text.trim().length < 2) {
      setState(() => _err = '请先写下故事梗概或想法（至少 2 个字）');
      return;
    }
    setState(() {
      _busy = true;
      _status = 'AI 正在生成大纲…';
      _err = '';
    });
    try {
      final r = await ref.read(apiProvider)!.wizardOutline({
        'idea': _idea.text.trim(),
        'genre': _genre.text.trim(),
        'style': _style.text.trim(),
        'episodes': int.tryParse(_eps.text.trim()) ?? 10,
        'episode_duration': int.tryParse(_dur.text.trim()) ?? 90,
      });
      _outlineMap = r;
      if (mounted) {
        setState(() {
          _outlineText.text = const JsonEncoder.withIndent('  ').convert(r);
          if (_name.text.trim().isEmpty) _name.text = _pickText(r, ['title', 'name']);
          _status = '大纲已生成，可编辑后继续生成本集剧本';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _err = e is ApiException ? e.message : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _genScript() async {
    if (_busy) return;
    if (_outlineMap == null) {
      setState(() => _err = '请先生成大纲');
      return;
    }
    setState(() {
      _busy = true;
      _status = 'AI 正在写第 1 集剧本…';
      _err = '';
    });
    try {
      final r = await ref.read(apiProvider)!.wizardScript({
        'idea': _idea.text.trim(),
        'outline': _outlineMap,
        'episode_index': 1,
        'genre': _genre.text.trim(),
        'style': _style.text.trim(),
        'scope': 'episode',
      });
      final txt = _pickText(r, ['script', 'content', 'text', 'episode', 'result']);
      if (mounted) {
        setState(() {
          if (txt.isNotEmpty) _script.text = txt;
          _status = txt.isEmpty ? '已返回结果，请检查下方内容后创建项目' : '第 1 集剧本已生成，可继续编辑后创建项目';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _err = e is ApiException ? e.message : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _createAiProject() async {
    if (_busy) return;
    if (_name.text.trim().isEmpty) {
      setState(() => _err = '请填写项目名称');
      return;
    }
    if (_script.text.trim().isEmpty) {
      setState(() => _err = '请先生成或填写剧本内容');
      return;
    }
    setState(() {
      _busy = true;
      _status = '正在创建项目并解析分段…';
      _err = '';
    });
    try {
      final api = ref.read(apiProvider)!;
      final r = await api.wizardCreate({
        'name': _name.text.trim(),
        'description': 'AI 创意向导创建',
        'mode': 'ai',
        'script': {'title': _name.text.trim(), 'content': _script.text.trim()},
        'plan': <String, dynamic>{},
        'outline': _outlineMap ?? <String, dynamic>{},
        'parse': true,
      });
      String pid = _pickText(r, ['project_id', 'pid', 'id']);
      if (pid.isEmpty && r['project'] is Map) pid = asStr((r['project'] as Map)['id']);
      if (pid.isEmpty) {
        final list = await api.projects();
        if (list.isNotEmpty) pid = list.first.id;
      }
      if (!mounted) return;
      if (pid.isEmpty) {
        setState(() => _err = '创建成功但未取到项目 ID，请返回项目列表查看');
        return;
      }
      context.pushReplacement('/p/$pid');
    } catch (e) {
      if (mounted) setState(() => _err = e is ApiException ? e.message : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickUpload() async {
    if (_busy) return;
    try {
      final f = await FilePicker.pickFile(type: FileType.custom, allowedExtensions: ['txt', 'md', 'docx']);
      if (f == null) return;
      setState(() {
        _busy = true;
        _status = '正在上传并提取剧本正文…';
        _err = '';
      });
      final bytes = await f.readAsBytes();
      final r = await ref.read(apiProvider)!.uploadScriptBytes(bytes, f.name);
      final txt = _pickText(r, ['text', 'content', 'data']);
      final title = _pickText(r, ['title', 'name', 'filename']);
      if (mounted) {
        setState(() {
          _script.text = txt;
          if (_name.text.trim().isEmpty) _name.text = title.isNotEmpty ? title : f.name.replaceAll(RegExp(r'\.[^.]+$'), '');
          _status = txt.isEmpty ? '已上传，但未提取到正文，请手动粘贴内容' : '正文已提取（${txt.length} 字），可编辑后创建项目';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _err = e is ApiException ? e.message : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _createUploadProject() async {
    if (_busy) return;
    if (_name.text.trim().isEmpty) {
      setState(() => _err = '请填写项目名称');
      return;
    }
    if (_script.text.trim().isEmpty) {
      setState(() => _err = '剧本内容为空，请先上传或粘贴正文');
      return;
    }
    setState(() {
      _busy = true;
      _status = '正在创建项目与剧本…';
      _err = '';
    });
    try {
      final api = ref.read(apiProvider)!;
      final p = await api.createProject(name: _name.text.trim(), description: '上传剧本创建');
      final pid = asStr(p['id'] ?? p['project_id'] ?? p['pid']);
      if (pid.isEmpty) throw const ApiException(400, '创建项目未返回 ID');
      await api.createScript(pid, title: _name.text.trim(), content: _script.text.trim());
      if (!mounted) return;
      context.pushReplacement('/p/$pid');
    } catch (e) {
      if (mounted) setState(() => _err = e is ApiException ? e.message : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('新建项目'),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(48),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'ai', label: Text('AI 创意向导'), icon: Icon(Icons.auto_awesome_rounded, size: 16)),
                      ButtonSegment(value: 'upload', label: Text('上传剧本'), icon: Icon(Icons.upload_file_rounded, size: 16)),
                    ],
                    selected: {_mode},
                    onSelectionChanged: _busy ? null : (s) => setState(() => _mode = s.first),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 30),
        children: [
          if (_mode == 'ai') ...[
            const _Label('故事梗概 / 灵感 *'),
            TextField(controller: _idea, maxLines: 4, minLines: 2, decoration: const InputDecoration(hintText: '例如：雨夜重逢——落魄摄影师与前女友在旧城区重逢，却卷入一场失踪案…')),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const _Label('题材'),
                TextField(controller: _genre),
              ])),
              const SizedBox(width: 10),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const _Label('画风'),
                TextField(controller: _style),
              ])),
            ]),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const _Label('目标集数'),
                TextField(controller: _eps, keyboardType: TextInputType.number),
              ])),
              const SizedBox(width: 10),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const _Label('每集时长（秒）'),
                TextField(controller: _dur, keyboardType: TextInputType.number),
              ])),
            ]),
            const SizedBox(height: 14),
            FilledButton.icon(
              onPressed: _busy ? null : _genOutline,
              icon: const Icon(Icons.auto_awesome_rounded),
              label: const Text('① 生成大纲'),
            ),
            if (_outlineMap != null) ...[
              const SizedBox(height: 14),
              const _Label('大纲（只读预览）'),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: cardDecoration(),
                child: Text(_outlineText.text, style: const TextStyle(fontSize: 11.5, height: 1.5, fontFamily: 'monospace')),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _busy ? null : _genScript,
                icon: const Icon(Icons.edit_note_rounded),
                label: const Text('② 生成第 1 集剧本'),
              ),
            ],
            const SizedBox(height: 16),
            const _Label('项目名称 *'),
            TextField(controller: _name, decoration: const InputDecoration(hintText: '例如：雨夜重逢')),
            const SizedBox(height: 12),
            const _Label('剧本正文（可编辑）'),
            TextField(controller: _script, maxLines: 10, minLines: 5, decoration: const InputDecoration(hintText: '生成后可在这里继续修改…')),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: _busy ? null : _createAiProject,
              icon: const Icon(Icons.check_circle_outline_rounded),
              label: const Text('③ 创建项目'),
            ),
          ] else ...[
            Container(
              padding: const EdgeInsets.all(14),
              decoration: cardDecoration(),
              child: const Text('上传剧本文档（.txt / .md / .docx），系统会提取正文；创建项目后到「剧本大纲」里解析分段并开始分镜制作。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.6)),
            ),
            const SizedBox(height: 14),
            FilledButton.icon(
              onPressed: _busy ? null : _pickUpload,
              icon: const Icon(Icons.upload_file_rounded),
              label: const Text('选择剧本文件'),
            ),
            const SizedBox(height: 16),
            const _Label('项目名称 *'),
            TextField(controller: _name, decoration: const InputDecoration(hintText: '例如：雨夜重逢')),
            const SizedBox(height: 12),
            const _Label('剧本正文（可编辑）'),
            TextField(controller: _script, maxLines: 12, minLines: 6, decoration: const InputDecoration(hintText: '上传后正文显示在这里，可直接修改…')),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: _busy ? null : _createUploadProject,
              icon: const Icon(Icons.check_circle_outline_rounded),
              label: const Text('创建项目'),
            ),
          ],
          if (_status.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 14), child: Text(_status, style: const TextStyle(fontSize: 12.5, color: AppColors.accent, height: 1.5))),
          if (_err.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_err, style: const TextStyle(fontSize: 12.5, color: AppColors.danger, height: 1.5))),
        ],
      ),
    );
  }
}

class _Label extends StatelessWidget {
  final String text;
  const _Label(this.text);
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(text, style: const TextStyle(fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w600)),
      );
}
