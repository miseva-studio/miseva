import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';

class ScriptsTab extends ConsumerStatefulWidget {
  final String pid;
  final List<ScriptItem> scripts;
  final Future<void> Function()? onChanged;
  const ScriptsTab({super.key, required this.pid, required this.scripts, this.onChanged});

  @override
  ConsumerState<ScriptsTab> createState() => _ScriptsTabState();
}

class _ScriptsTabState extends ConsumerState<ScriptsTab> {
  final _titleCtrl = TextEditingController();
  final _contentCtrl = TextEditingController();
  ScriptItem? _cur;
  bool _dirty = false;
  String _busy = '';
  List<SegmentItem> _segments = [];
  List<Map<String, dynamic>> _archives = [];
  bool _segLoading = false;

  @override
  void initState() {
    super.initState();
    if (widget.scripts.isNotEmpty) _selectScript(widget.scripts.first, force: true);
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _contentCtrl.dispose();
    super.dispose();
  }

  Future<void> _selectScript(ScriptItem s, {bool force = false}) async {
    if (!force && _dirty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('当前剧本有未保存修改，请先保存后再切换')));
      return;
    }
    setState(() {
      _cur = s;
      _titleCtrl.text = s.title;
      _contentCtrl.text = s.content;
      _dirty = false;
    });
    await _loadSegments();
    await _loadArchives();
  }

  Future<void> _loadSegments() async {
    final sid = _cur?.id;
    if (sid == null) return;
    setState(() => _segLoading = true);
    try {
      final all = await ref.read(apiProvider)!.segments(widget.pid);
      if (!mounted) return;
      setState(() {
        _segments = all.where((e) => e.scriptId == sid).toList()..sort((a, b) => a.idx.compareTo(b.idx));
        _segLoading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _segLoading = false);
    }
  }

  Future<void> _loadArchives() async {
    try {
      final list = await ref.read(apiProvider)!.segmentArchives(widget.pid);
      if (mounted) setState(() => _archives = list);
    } catch (_) {}
  }

  void _toast(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  int get _wordCount => _contentCtrl.text.replaceAll(RegExp(r'\s+'), '').length;

  Future<void> _save() async {
    final cur = _cur;
    if (cur == null || _busy.isNotEmpty) return;
    if (_contentCtrl.text.trim().isEmpty) {
      _toast('内容为空，不能保存');
      return;
    }
    setState(() => _busy = 'save');
    try {
      final r = await ref.read(apiProvider)!.patchScript(cur.id, title: _titleCtrl.text.trim(), content: _contentCtrl.text);
      setState(() {
        _cur = r;
        _dirty = false;
      });
      _toast('已保存（旧稿已自动存为历史版本）');
      await widget.onChanged?.call();
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _newScript() async {
    final res = await _formSheet(context, title: '新建剧本', fields: const [
      _FieldSpec('title', '剧本标题', hint: '例如：第 1 集', initial: '第 1 集'),
      _FieldSpec('content', '剧本正文', multiline: true, hint: '粘贴或输入剧本正文…'),
    ]);
    if (res == null) return;
    if ((res['content'] ?? '').trim().isEmpty) {
      _toast('内容为空，不能保存');
      return;
    }
    setState(() => _busy = 'new');
    try {
      await ref.read(apiProvider)!.createScript(widget.pid, title: (res['title'] ?? '').trim(), content: res['content']!.trim());
      _toast('剧本已创建');
      await widget.onChanged?.call();
    } catch (e) {
      _toast('创建失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _check() async {
    final cur = _cur;
    if (cur == null || _busy.isNotEmpty) return;
    setState(() => _busy = 'check');
    try {
      final r = await ref.read(apiProvider)!.checkScript(widget.pid, scriptId: cur.id, content: _contentCtrl.text);
      if (!mounted) return;
      await showAppSheet<void>(context, title: '剧本检查结果', child: _kvView(r));
    } catch (e) {
      _toast('检查失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _history() async {
    final cur = _cur;
    if (cur == null) return;
    try {
      final list = await ref.read(apiProvider)!.scriptHistory(widget.pid, scriptId: cur.id);
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '历史版本（${list.length}）',
        child: list.isEmpty
            ? const Text('暂无历史版本：修改并保存剧本后会自动存档旧稿。', style: TextStyle(color: AppColors.muted))
            : Column(
                children: list.map((h) {
                  final t = asInt(h['created_at']);
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(asStr(h['title'], '未命名'), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                    subtitle: Text(_fmtTime(t) + ' · ${asStr(h['content']).length} 字', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                    onTap: () {
                      showDialog<void>(
                        context: context,
                        builder: (ctx) => AlertDialog(
                          backgroundColor: AppColors.card,
                          title: Text(asStr(h['title'], '历史版本')),
                          content: SizedBox(width: double.maxFinite, child: SingleChildScrollView(child: Text(asStr(h['content']), style: const TextStyle(fontSize: 12.5, height: 1.6)))),
                          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('关闭'))],
                        ),
                      );
                    },
                  );
                }).toList(),
              ),
      );
    } catch (e) {
      _toast('读取历史失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _diff() async {
    final cur = _cur;
    if (cur == null) return;
    try {
      final r = await ref.read(apiProvider)!.scriptDiff(cur.id);
      if (!mounted) return;
      final blocks = asMapList(r['blocks']);
      final stat = asMap(r['stat']);
      await showAppSheet<void>(
        context,
        title: '版本对比 · +${asInt(stat['added'])} / -${asInt(stat['removed'])}',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (asBool(r['same'])) const Padding(padding: EdgeInsets.only(bottom: 8), child: Text('当前正文与上一历史版本内容一致。', style: TextStyle(color: AppColors.muted, fontSize: 12.5))),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: cardDecoration(),
              child: blocks.isEmpty
                  ? const Text('无差异内容', style: TextStyle(color: AppColors.muted, fontSize: 12))
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: blocks.take(200).map((b) {
                        final op = asStr(b['op'] ?? b['type'] ?? b['tag'] ?? '').toLowerCase();
                        final txt = asStr(b['text'] ?? b['line'] ?? b['value'] ?? b['new'] ?? b['old'] ?? b['content'] ?? b.toString());
                        final add = op.contains('add') || op.contains('ins') || op == '+';
                        final del = op.contains('del') || op.contains('rem') || op == '-';
                        return Container(
                          width: double.infinity,
                          margin: const EdgeInsets.only(bottom: 3),
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                          decoration: BoxDecoration(
                            color: add ? AppColors.ok.withValues(alpha: 0.15) : (del ? AppColors.danger.withValues(alpha: 0.15) : Colors.transparent),
                            borderRadius: BorderRadius.circular(4),
                          ),
                          child: Text('${add ? '+' : del ? '-' : ' '} $txt', style: const TextStyle(fontSize: 12, height: 1.5, fontFamily: 'monospace')),
                        );
                      }).toList(),
                    ),
            ),
          ],
        ),
      );
    } catch (e) {
      _toast(e is ApiException ? e.message : '对比失败');
    }
  }

  Future<void> _parseSegments() async {
    final cur = _cur;
    if (cur == null || _busy.isNotEmpty) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('解析分段'),
        content: const Text('将按剧本正文自动解析分段。\n\n注意：后端会先自动存档当前分段，然后删除旧分段并按规则重新生成；已绑定到旧分段的分镜与成片版本也会一并重建。\n\n确定继续？'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('存档并解析')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = 'parse');
    try {
      await ref.read(apiProvider)!.generateSegments(cur.id);
      _toast('分段已生成');
      await _loadSegments();
      await _loadArchives();
      await widget.onChanged?.call();
    } catch (e) {
      _toast('解析失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _segmentAction(SegmentItem seg, String action) async {
    final api = ref.read(apiProvider)!;
    try {
      if (action == 'edit') {
        final res = await _formSheet(context, title: '编辑分段', fields: [
          _FieldSpec('title', '分段标题', initial: seg.title),
          _FieldSpec('content', '本段内容', multiline: true, initial: seg.content),
          _FieldSpec('duration', '建议时长（秒）', initial: '${seg.duration}', number: true),
        ]);
        if (res == null) return;
        await api.patchSegment(seg.id, title: (res['title'] ?? '').trim(), content: res['content'], duration: int.tryParse((res['duration'] ?? '').trim()));
        _toast('分段已保存');
      } else if (action == 'split') {
        final res = await _formSheet(context, title: '拆分分段', hint: '在第 N 个字符后切开：前半保留在本段，后半新建为「本段（续）」。', fields: [
          _FieldSpec('offset', '字符位置（1–${seg.content.length}）', initial: '${(seg.content.length / 2).floor()}', number: true),
        ]);
        if (res == null) return;
        final off = int.tryParse((res['offset'] ?? '').trim()) ?? 0;
        await api.splitSegment(seg.id, offset: off);
        _toast('已拆分');
      } else if (action == 'merge') {
        final ok = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('合并下一段'),
            content: const Text('把本段与下一段合并（正文、时长相加），下一段及其分镜 / 成片版本会被删除（合并前自动存档）。确定？'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('合并')),
            ],
          ),
        );
        if (ok != true) return;
        await api.mergeNextSegment(seg.id);
        _toast('已合并');
      } else if (action == 'up') {
        await api.moveSegment(seg.id, dir: -1);
        _toast('已上移');
      } else if (action == 'down') {
        await api.moveSegment(seg.id, dir: 1);
        _toast('已下移');
      } else if (action == 'dup') {
        await api.duplicateSegment(seg.id);
        _toast('已复制');
      } else if (action == 'delete') {
        final ok = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('删除分段'),
            content: Text('确定删除「${seg.title}」？\n删除前会自动存档到「分段存档」，可在存档里恢复。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
            ],
          ),
        );
        if (ok != true) return;
        await api.deleteSegment(seg.id);
        _toast('已删除（已自动存档）');
      }
      await _loadSegments();
      await _loadArchives();
      await widget.onChanged?.call();
    } catch (e) {
      _toast(e is ApiException ? e.message : '操作失败：$e');
    }
  }

  Future<void> _addSegment() async {
    final cur = _cur;
    if (cur == null) return;
    final res = await _formSheet(context, title: '新建分段', fields: const [
      _FieldSpec('title', '分段标题', hint: '留空自动命名'),
      _FieldSpec('content', '本段内容', multiline: true, hint: '输入本段正文…'),
    ]);
    if (res == null) return;
    if ((res['content'] ?? '').trim().isEmpty) {
      _toast('请填写片段内容');
      return;
    }
    try {
      final api = ref.read(apiProvider)!;
      final after = _segments.isNotEmpty ? _segments.last.id : '';
      await api.createSegment(cur.id, content: res['content']!.trim(), title: (res['title'] ?? '').trim(), afterId: after);
      _toast('分段已创建');
      await _loadSegments();
      await widget.onChanged?.call();
    } catch (e) {
      _toast(e is ApiException ? e.message : '创建失败：$e');
    }
  }

  Future<void> _openActions(SegmentItem seg) async {
    final a = await showAppSheet<String>(
      context,
      title: '${seg.idx}. ${seg.title}',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.edit_outlined), title: const Text('编辑标题 / 内容 / 时长'), onTap: () => Navigator.pop(context, 'edit')),
          ListTile(leading: const Icon(Icons.content_cut_rounded), title: const Text('拆分本段'), onTap: () => Navigator.pop(context, 'split')),
          ListTile(leading: const Icon(Icons.merge_rounded), title: const Text('与下一段合并'), onTap: () => Navigator.pop(context, 'merge')),
          ListTile(leading: const Icon(Icons.arrow_upward_rounded), title: const Text('上移'), onTap: () => Navigator.pop(context, 'up')),
          ListTile(leading: const Icon(Icons.arrow_downward_rounded), title: const Text('下移'), onTap: () => Navigator.pop(context, 'down')),
          ListTile(leading: const Icon(Icons.copy_rounded), title: const Text('复制本段'), onTap: () => Navigator.pop(context, 'dup')),
          ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除本段（自动存档）', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
        ],
      ),
    );
    if (a != null) await _segmentAction(seg, a);
  }

  Future<void> _openArchives() async {
    await _loadArchives();
    if (!mounted) return;
    await showAppSheet<void>(
      context,
      title: '分段存档（${_archives.length}）',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          FilledButton.tonalIcon(
            onPressed: () async {
              final cur = _cur;
              if (cur == null) return;
              try {
                await ref.read(apiProvider)!.createSegmentArchive(cur.id, note: '手动存档');
                _toast('已存档当前分段');
                await _loadArchives();
              } catch (e) {
                _toast(e is ApiException ? e.message : '存档失败');
              }
            },
            icon: const Icon(Icons.save_rounded, size: 18),
            label: const Text('立即存档当前分段'),
          ),
          const SizedBox(height: 10),
          if (_archives.isEmpty) const Text('暂无分段存档', style: TextStyle(color: AppColors.muted, fontSize: 12.5)),
          ..._archives.map((a) {
            return ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(asStr(a['reason'] ?? a['note'] ?? '存档'), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
              subtitle: Text('${_fmtTime(asInt(a['created_at']))} · ${asInt(a['count'] ?? (a['segments'] is List ? (a['segments'] as List).length : 0))} 段', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
              trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                TextButton(
                  onPressed: () async {
                    final ok = await showDialog<bool>(
                      context: context,
                      builder: (ctx) => AlertDialog(
                        backgroundColor: AppColors.card,
                        title: const Text('恢复分段存档'),
                        content: const Text('恢复会用该存档覆盖当前分段列表，当前分段请先确认是否需要存档。确定恢复？'),
                        actions: [
                          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
                          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('恢复')),
                        ],
                      ),
                    );
                    if (ok != true) return;
                    try {
                      await ref.read(apiProvider)!.restoreSegmentArchive(asStr(a['id']));
                      _toast('已恢复存档');
                      await _loadSegments();
                      await widget.onChanged?.call();
                    } catch (e) {
                      _toast(e is ApiException ? e.message : '恢复失败');
                    }
                  },
                  child: const Text('恢复'),
                ),
                IconButton(
                  icon: const Icon(Icons.delete_outline_rounded, size: 18, color: AppColors.muted),
                  onPressed: () async {
                    try {
                      await ref.read(apiProvider)!.deleteSegmentArchive(asStr(a['id']));
                      await _loadArchives();
                      if (mounted) setState(() {});
                    } catch (_) {}
                  },
                ),
              ]),
            );
          }),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (widget.scripts.isEmpty) {
      return EmptyState(
        icon: Icons.description_outlined,
        title: '还没有剧本',
        desc: '新建一份剧本，或到项目新建页用 AI 向导生成。',
        actionLabel: _busy.isNotEmpty ? null : '新建剧本',
        onAction: _newScript,
      );
    }
    final cur = _cur;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 40),
      children: [
        SizedBox(
          height: 40,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: widget.scripts.length,
            separatorBuilder: (_, __) => const SizedBox(width: 8),
            itemBuilder: (context, i) {
              final s = widget.scripts[i];
              final on = cur?.id == s.id;
              return ChoiceChip(
                label: Text('第 ${i + 1} 集 · ${s.title}', overflow: TextOverflow.ellipsis),
                selected: on,
                onSelected: (_) => _selectScript(s),
                selectedColor: AppColors.primary.withValues(alpha: 0.35),
              );
            },
          ),
        ),
        const SizedBox(height: 10),
        if (cur == null)
          const SizedBox(height: 40)
        else ...[
          TextField(
            controller: _titleCtrl,
            onChanged: (_) => setState(() => _dirty = true),
            decoration: const InputDecoration(labelText: '剧本标题', hintText: '标题'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _contentCtrl,
            onChanged: (_) => setState(() => _dirty = true),
            minLines: 10,
            maxLines: 20,
            decoration: const InputDecoration(hintText: '剧本正文…', alignLabelWithHint: true),
          ),
          const SizedBox(height: 6),
          Row(children: [
            Text('$_wordCount 字', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
            const SizedBox(width: 10),
            if (_dirty)
              Container(padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2), decoration: BoxDecoration(color: AppColors.warn.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(6)), child: const Text('有未保存修改', style: TextStyle(fontSize: 10.5, color: AppColors.warn)))
            else
              const Text('已保存', style: TextStyle(fontSize: 11.5, color: AppColors.ok)),
          ]),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            FilledButton.icon(onPressed: _busy.isEmpty ? _save : null, icon: _busy == 'save' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.save_rounded, size: 18), label: const Text('保存')),
            OutlinedButton.icon(onPressed: _busy.isEmpty ? _check : null, icon: const Icon(Icons.fact_check_outlined, size: 18), label: const Text('剧本检查')),
            OutlinedButton.icon(onPressed: _history, icon: const Icon(Icons.history_rounded, size: 18), label: const Text('历史版本')),
            OutlinedButton.icon(onPressed: _diff, icon: const Icon(Icons.compare_arrows_rounded, size: 18), label: const Text('对比 diff')),
            OutlinedButton.icon(
              onPressed: _busy.isEmpty ? _parseSegments : null,
              style: OutlinedButton.styleFrom(foregroundColor: AppColors.accent, side: const BorderSide(color: AppColors.accent)),
              icon: _busy == 'parse' ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.auto_fix_high_rounded, size: 18),
              label: const Text('解析分段'),
            ),
          ]),
          const SizedBox(height: 16),
          Row(
            children: [
              Text('分段（${_segments.length}）', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              const Spacer(),
              TextButton.icon(onPressed: _addSegment, icon: const Icon(Icons.add_rounded, size: 18), label: const Text('新建分段')),
              TextButton.icon(onPressed: _openArchives, icon: const Icon(Icons.inventory_2_outlined, size: 18), label: Text('存档 ${_archives.length}')),
            ],
          ),
          if (_segLoading)
            const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator()))
          else if (_segments.isEmpty)
            Container(
              padding: const EdgeInsets.all(16),
              decoration: cardDecoration(),
              child: const Text('还没有分段。点上方「解析分段」按正文自动切分，或手动「新建分段」。', style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
            )
          else
            ..._segments.map((seg) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Material(
                    color: Colors.transparent,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                      onTap: () => _openActions(seg),
                      child: Container(
                        padding: const EdgeInsets.all(13),
                        decoration: cardDecoration(),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              Container(
                                width: 26,
                                height: 26,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(8)),
                                child: Text('${seg.idx}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.accent)),
                              ),
                              const SizedBox(width: 8),
                              Expanded(child: Text(seg.title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis)),
                              Text('${seg.duration}s · ${seg.status}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                              const SizedBox(width: 4),
                              const Icon(Icons.more_horiz_rounded, color: AppColors.muted, size: 20),
                            ]),
                            const SizedBox(height: 8),
                            Text(seg.content, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5)),
                          ],
                        ),
                      ),
                    ),
                  ),
                )),
        ],
      ],
    );
  }
}

class _FieldSpec {
  final String key;
  final String label;
  final String hint;
  final String initial;
  final bool multiline;
  final bool number;
  const _FieldSpec(this.key, this.label, {this.hint = '', this.initial = '', this.multiline = false, this.number = false});
}

Future<Map<String, String>?> _formSheet(BuildContext context, {required String title, required List<_FieldSpec> fields, String? hint}) async {
  final ctrls = {for (final f in fields) f.key: TextEditingController(text: f.initial)};
  final res = await showAppSheet<Map<String, String>>(
    context,
    title: title,
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (hint != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(hint, style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.5))),
        ...fields.map((f) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: TextField(
                controller: ctrls[f.key],
                minLines: f.multiline ? 4 : 1,
                maxLines: f.multiline ? 10 : 1,
                keyboardType: f.number ? TextInputType.number : TextInputType.multiline,
                decoration: InputDecoration(labelText: f.label, hintText: f.hint),
              ),
            )),
        const SizedBox(height: 6),
        FilledButton(
          onPressed: () => Navigator.of(context).pop({for (final f in fields) f.key: ctrls[f.key]!.text}),
          child: const Text('确定'),
        ),
      ],
    ),
  );
  for (final c in ctrls.values) {
    c.dispose();
  }
  return res;
}
String _fmtTime(int sec) {
  if (sec <= 0) return '—';
  try {
    final d = DateTime.fromMillisecondsSinceEpoch(sec < 100000000000 ? sec * 1000 : sec);
    String p(int n) => n.toString().padLeft(2, '0');
    return '${d.year}-${p(d.month)}-${p(d.day)} ${p(d.hour)}:${p(d.minute)}';
  } catch (_) {
    return '—';
  }
}

Widget _kvView(Map<String, dynamic> r) {
  return Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (r['issues'] is List && (r['issues'] as List).isNotEmpty)
        ...asMapList(r['issues']).map((it) => Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Icon(Icons.error_outline_rounded, size: 16, color: AppColors.warn),
                const SizedBox(width: 6),
                Expanded(child: Text(asStr(it['message'] ?? it['text'] ?? it['detail'] ?? it.toString()), style: const TextStyle(fontSize: 12.5, height: 1.5))),
              ]),
            )),
      Container(
        padding: const EdgeInsets.all(10),
        decoration: cardDecoration(),
        child: Text(const JsonEncoder.withIndent('  ').convert(r), style: const TextStyle(fontSize: 11.5, height: 1.5, fontFamily: 'monospace')),
      ),
    ],
  );
}
