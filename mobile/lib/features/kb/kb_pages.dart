import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_markdown/flutter_markdown.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:share_plus/share_plus.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';
import '../studio/media_pick.dart';

String _fmtSize(int n) {
  if (n >= 1048576) return '${(n / 1048576).toStringAsFixed(1)} MB';
  if (n >= 1024) return '${(n / 1024).toStringAsFixed(1)} KB';
  return '$n B';
}

class KbListPage extends ConsumerStatefulWidget {
  const KbListPage({super.key});

  @override
  ConsumerState<KbListPage> createState() => _KbListPageState();
}

class _KbListPageState extends ConsumerState<KbListPage> {
  List<KbBase> _list = [];
  bool _loading = true;
  String _err = '';
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final raw = await api.kbList();
      if (!mounted) return;
      setState(() {
        _list = raw.map(KbBase.fromJson).toList();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _create() async {
    if (_busy.isNotEmpty) return;
    final nameCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final ok = await showAppSheet<bool>(
      context,
      title: '新建知识库 / 项目库',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(controller: nameCtrl, maxLength: 80, decoration: const InputDecoration(labelText: '名称', hintText: '例如：雨夜重逢 · 项目库')),
          TextField(controller: descCtrl, maxLength: 300, decoration: const InputDecoration(labelText: '简介（可选）')),
          const SizedBox(height: 8),
          FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('创建')),
        ],
      ),
    );
    final name = nameCtrl.text.trim();
    final desc = descCtrl.text.trim();
    nameCtrl.dispose();
    descCtrl.dispose();
    if (ok != true || !mounted) return;
    if (name.isEmpty) {
      _toast('请填写知识库名称');
      return;
    }
    setState(() => _busy = 'create');
    try {
      await ref.read(apiProvider)!.kbCreate(name, description: desc);
      _toast('知识库已创建');
      await _load();
    } catch (e) {
      _toast('创建失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _bind(KbBase kb) async {
    final api = ref.read(apiProvider)!;
    try {
      final projects = await api.projects();
      if (!mounted) return;
      final pid = await showAppSheet<String>(
        context,
        title: '绑定到项目（一个项目只允许一个关联项目库）',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: projects
              .map((p) => ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.folder_rounded, color: AppColors.accent),
                    title: Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                    onTap: () => Navigator.of(context).pop(p.id),
                  ))
              .toList(),
        ),
      );
      if (pid == null || !mounted) return;
      setState(() => _busy = 'bind');
      final r = await api.kbBind(kb.id, pid, sync: true);
      _toast('已绑定到项目：${asStr(r['project_name'])}${r['synced'] == null ? '' : '（已同步项目内容）'}');
      await _load();
    } catch (e) {
      _toast('绑定失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _menu(KbBase kb) async {
    final act = await showAppSheet<String>(
      context,
      title: kb.name,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.folder_open_rounded, color: AppColors.accent), title: const Text('打开浏览文档'), onTap: () => Navigator.pop(context, 'open')),
          ListTile(leading: const Icon(Icons.link_rounded, color: AppColors.accent), title: Text(kb.projectId.isEmpty ? '绑定到项目' : '重新绑定项目'), onTap: () => Navigator.pop(context, 'bind')),
          if (kb.projectId.isNotEmpty) ListTile(leading: const Icon(Icons.link_off_rounded, color: AppColors.warn), title: const Text('解除项目绑定'), onTap: () => Navigator.pop(context, 'unbind')),
          ListTile(leading: const Icon(Icons.drive_file_rename_outline_rounded, color: AppColors.accent), title: const Text('重命名 / 改简介'), onTap: () => Navigator.pop(context, 'rename')),
          ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除知识库', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      if (act == 'open') {
        await context.push('/studio/kb/${kb.id}', extra: kb);
        _load();
      } else if (act == 'bind') {
        await _bind(kb);
      } else if (act == 'unbind') {
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('解除绑定'),
            content: Text('解除「${kb.name}」与项目的绑定？知识库文档保留。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('解绑')),
            ],
          ),
        );
        if (sure == true) {
          await api.kbUnbind(kb.id);
          _toast('已解除绑定');
          _load();
        }
      } else if (act == 'rename') {
        final nCtrl = TextEditingController(text: kb.name);
        final dCtrl = TextEditingController(text: kb.description);
        final ok = await showAppSheet<bool>(
          context,
          title: '编辑知识库',
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            TextField(controller: nCtrl, maxLength: 80, decoration: const InputDecoration(labelText: '名称')),
            TextField(controller: dCtrl, maxLength: 300, decoration: const InputDecoration(labelText: '简介')),
            const SizedBox(height: 8),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('保存')),
          ]),
        );
        final n = nCtrl.text.trim();
        final d = dCtrl.text.trim();
        nCtrl.dispose();
        dCtrl.dispose();
        if (ok == true && n.isNotEmpty) {
          await api.kbPatch(kb.id, {'name': n, 'description': d});
          _toast('已保存');
          _load();
        }
      } else if (act == 'delete') {
        final nameCtrl = TextEditingController();
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('删除知识库'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('将删除「${kb.name}」及其中全部文件夹 / 文档 / 会话。${kb.projectId.isNotEmpty ? '\n\n⚠ 该知识库已绑定项目：删除会级联删除对应项目及其全部数据！' : ''}\n\n请输入完整知识库名称以确认：', style: const TextStyle(fontSize: 13, height: 1.5)),
                const SizedBox(height: 8),
                TextField(controller: nameCtrl, decoration: const InputDecoration(hintText: '输入完整名称', isDense: true)),
              ],
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
                onPressed: () => Navigator.pop(ctx, nameCtrl.text.trim() == kb.name.trim()),
                child: const Text('删除'),
              ),
            ],
          ),
        );
        final typed = nameCtrl.text.trim();
        nameCtrl.dispose();
        if (sure == true) {
          try {
            await api.kbDelete(kb.id, confirmName: typed);
            _toast('知识库已删除');
            _load();
          } catch (e) {
            _toast('删除失败：${e is ApiException ? e.message : e}');
          }
        }
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('知识库'),
        actions: [
          if (perms.canWrite) IconButton(tooltip: '新建知识库', onPressed: _busy.isEmpty ? _create : null, icon: const Icon(Icons.add_rounded)),
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 80, radius: 16), SizedBox(height: 10), SkeletonBox(height: 80, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : RefreshIndicator(
                  onRefresh: _load,
                  child: _list.isEmpty
                      ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
                          const SizedBox(height: 80),
                          EmptyState(
                            icon: Icons.library_books_outlined,
                            title: '还没有知识库',
                            desc: '新建项目库后可上传剧本 / 设定 / 参考资料，并在助手对话里「挂载知识库」让 AI 参考。',
                            actionLabel: perms.canWrite ? '新建知识库' : null,
                            onAction: perms.canWrite ? _create : null,
                          ),
                        ])
                      : ListView.separated(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(14, 10, 14, 30),
                          itemCount: _list.length,
                          separatorBuilder: (_, __) => const SizedBox(height: 8),
                          itemBuilder: (context, i) {
                            final k = _list[i];
                            return Material(
                              color: Colors.transparent,
                              child: InkWell(
                                borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                                onTap: () async {
                                  await context.push('/studio/kb/${k.id}', extra: k);
                                  _load();
                                },
                                child: Container(
                                  padding: const EdgeInsets.all(13),
                                  decoration: cardDecoration(),
                                  child: Row(children: [
                                    Container(
                                      width: 42,
                                      height: 42,
                                      decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(12)),
                                      child: const Icon(Icons.library_books_rounded, color: AppColors.accent, size: 22),
                                    ),
                                    const SizedBox(width: 11),
                                    Expanded(
                                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                        Text(k.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700)),
                                        const SizedBox(height: 2),
                                        Text('${k.docs} 篇文档${k.projectId.isNotEmpty ? ' · 已绑定项目' : ' · 未绑定项目'}${k.description.isNotEmpty ? ' · ${k.description}' : ''}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4)),
                                      ]),
                                    ),
                                    IconButton(tooltip: '更多', onPressed: () => _menu(k), icon: const Icon(Icons.more_horiz_rounded, color: AppColors.muted)),
                                  ]),
                                ),
                              ),
                            );
                          },
                        ),
                ),
    );
  }
}

class KbBrowsePage extends ConsumerStatefulWidget {
  final String kid;
  final KbBase? kb;
  const KbBrowsePage({super.key, required this.kid, this.kb});

  @override
  ConsumerState<KbBrowsePage> createState() => _KbBrowsePageState();
}

class _KbBrowsePageState extends ConsumerState<KbBrowsePage> {
  final List<({String id, String name})> _path = [];
  List<KbFolder> _folders = [];
  List<KbDoc> _docs = [];
  bool _loading = true;
  String _err = '';
  String _busy = '';

  String get _folderId => _path.isEmpty ? '' : _path.last.id;

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final r = await api.kbItems(widget.kid, folderId: _folderId);
      if (!mounted) return;
      setState(() {
        _folders = asMapList(r['folders']).map(KbFolder.fromJson).toList();
        _docs = asMapList(r['docs']).map(KbDoc.fromJson).toList();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _add() async {
    if (_busy.isNotEmpty) return;
    final act = await showAppSheet<String>(
      context,
      title: '新建 / 上传',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.note_add_outlined, color: AppColors.accent), title: const Text('新建文本文档（Markdown）'), onTap: () => Navigator.pop(context, 'doc')),
          ListTile(leading: const Icon(Icons.upload_file_rounded, color: AppColors.accent), title: const Text('上传文件（txt / md / docx / pptx / xlsx 等）'), onTap: () => Navigator.pop(context, 'upload')),
          ListTile(leading: const Icon(Icons.create_new_folder_outlined, color: AppColors.accent), title: const Text('新建文件夹'), onTap: () => Navigator.pop(context, 'folder')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      if (act == 'doc') {
        final ctrl = TextEditingController();
        final ok = await showAppSheet<bool>(
          context,
          title: '新建文档',
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            TextField(controller: ctrl, decoration: const InputDecoration(labelText: '文档名称（自动加 .md）', hintText: '例如 世界观设定')),
            const SizedBox(height: 8),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('创建')),
          ]),
        );
        final name = ctrl.text.trim();
        ctrl.dispose();
        if (ok != true || !mounted) return;
        if (name.isEmpty) {
          _toast('请填写文档名称');
          return;
        }
        setState(() => _busy = 'doc');
        final d = await api.kbDocCreate(widget.kid, name: name, content: '# $name\n\n', folderId: _folderId);
        await _load();
        if (mounted) {
          setState(() => _busy = '');
          await context.push('/studio/kb/${widget.kid}/doc/${asStr(d['id'])}', extra: KbDoc.fromJson(d));
          _load();
        }
      } else if (act == 'folder') {
        final ctrl = TextEditingController();
        final ok = await showAppSheet<bool>(
          context,
          title: '新建文件夹',
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            TextField(controller: ctrl, maxLength: 60, decoration: const InputDecoration(labelText: '文件夹名称')),
            const SizedBox(height: 8),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('创建')),
          ]),
        );
        final name = ctrl.text.trim();
        ctrl.dispose();
        if (ok == true && name.isNotEmpty) {
          setState(() => _busy = 'folder');
          await api.kbFolderCreate(widget.kid, name: name, parentId: _folderId);
          _toast('文件夹已创建');
          await _load();
        }
      } else if (act == 'upload') {
        final p = await pickAnyFile(exts: ['md', 'markdown', 'txt', 'rst', 'html', 'htm', 'json', 'yaml', 'yml', 'csv', 'tsv', 'xml', 'log', 'docx', 'pptx', 'xlsx', 'xlsm']);
        if (p == null || !mounted) return;
        setState(() => _busy = 'upload');
        final dataUrl = 'data:application/octet-stream;base64,${base64Encode(p.bytes)}';
        await api.kbDocUpload(widget.kid, name: p.name, data: dataUrl, folderId: _folderId);
        _toast('已上传并解析：${p.name}');
        await _load();
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<void> _folderMenu(KbFolder f) async {
    final act = await showAppSheet<String>(
      context,
      title: f.name,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.drive_file_rename_outline_rounded, color: AppColors.accent), title: const Text('重命名'), onTap: () => Navigator.pop(context, 'rename')),
        ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除文件夹（含内部文档）', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
      ]),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      if (act == 'rename') {
        final ctrl = TextEditingController(text: f.name);
        final ok = await showAppSheet<bool>(
          context,
          title: '重命名文件夹',
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            TextField(controller: ctrl, maxLength: 60, decoration: const InputDecoration(labelText: '文件夹名称')),
            const SizedBox(height: 8),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('保存')),
          ]),
        );
        final name = ctrl.text.trim();
        ctrl.dispose();
        if (ok == true && name.isNotEmpty) {
          await api.kbFolderPatch(f.id, name: name);
          _load();
        }
      } else {
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('删除文件夹'),
            content: Text('删除文件夹「${f.name}」及其中全部文档？不可恢复。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
            ],
          ),
        );
        if (sure == true) {
          await api.kbFolderDelete(f.id);
          _toast('文件夹已删除');
          _load();
        }
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _docMenu(KbDoc d) async {
    final act = await showAppSheet<String>(
      context,
      title: d.name,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.menu_book_rounded, color: AppColors.accent), title: const Text('打开阅读 / 编辑'), onTap: () => Navigator.pop(context, 'open')),
        ListTile(leading: const Icon(Icons.download_rounded, color: AppColors.accent), title: const Text('下载并分享'), onTap: () => Navigator.pop(context, 'download')),
        ListTile(leading: const Icon(Icons.drive_file_rename_outline_rounded, color: AppColors.accent), title: const Text('重命名'), onTap: () => Navigator.pop(context, 'rename')),
        ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除文档', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
      ]),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      if (act == 'open') {
        await context.push('/studio/kb/${widget.kid}/doc/${d.id}', extra: d);
        _load();
      } else if (act == 'download') {
        final text = await api.kbDocDownloadText(d.id);
        final fp = '${Directory.systemTemp.path}/kb_${DateTime.now().millisecondsSinceEpoch}_${d.name.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_')}';
        await File(fp).writeAsString(text);
        _toast('已下载并打开系统分享：${d.name}（PDF / Office 可用系统对应应用查看）');
        await SharePlus.instance.share(ShareParams(files: [XFile(fp)], text: d.name));
      } else if (act == 'rename') {
        final ctrl = TextEditingController(text: d.name);
        final ok = await showAppSheet<bool>(
          context,
          title: '重命名文档',
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            TextField(controller: ctrl, maxLength: 120, decoration: const InputDecoration(labelText: '文档名称')),
            const SizedBox(height: 8),
            FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('保存')),
          ]),
        );
        final name = ctrl.text.trim();
        ctrl.dispose();
        if (ok == true && name.isNotEmpty) {
          await api.kbDocPatch(d.id, name: name);
          _load();
        }
      } else if (act == 'delete') {
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('删除文档'),
            content: Text('删除「${d.name}」？文档历史版本也会一并清理。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
            ],
          ),
        );
        if (sure == true) {
          await api.kbDocDelete(d.id);
          _toast('文档已删除');
          _load();
        }
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final title = widget.kb?.name ?? '知识库';
    return Scaffold(
      appBar: AppBar(
        title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          if (perms.canWrite)
            IconButton(
              tooltip: '新建 / 上传',
              onPressed: _busy.isEmpty ? _add : null,
              icon: _busy.isNotEmpty && _busy != 'doc' ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.add_rounded),
            ),
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: Column(
        children: [
          SizedBox(
            height: 44,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              children: [
                ActionChip(
                  avatar: const Icon(Icons.home_rounded, size: 15),
                  label: const Text('根目录', style: TextStyle(fontSize: 11.5)),
                  onPressed: () {
                    if (_path.isNotEmpty) {
                      setState(() => _path.clear());
                      _load();
                    }
                  },
                ),
                for (var i = 0; i < _path.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(left: 6),
                    child: ActionChip(
                      label: Text(_path[i].name, style: const TextStyle(fontSize: 11.5)),
                      onPressed: () {
                        setState(() => _path.removeRange(i + 1, _path.length));
                        _load();
                      },
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 52, radius: 12), SizedBox(height: 8), SkeletonBox(height: 52, radius: 12), SizedBox(height: 8), SkeletonBox(height: 52, radius: 12)])
                : _err.isNotEmpty
                    ? ErrorRetry(message: _err, onRetry: _load)
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: _folders.isEmpty && _docs.isEmpty
                            ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
                                const SizedBox(height: 70),
                                EmptyState(
                                  icon: Icons.folder_open_rounded,
                                  title: '这个目录还是空的',
                                  desc: '点右上「+」新建文档 / 新建文件夹 / 上传文件。支持 txt、md、docx、pptx、xlsx 等；PDF 仅登记不解析正文，请先转文本。',
                                  actionLabel: perms.canWrite ? '新建 / 上传' : null,
                                  onAction: perms.canWrite ? _add : null,
                                ),
                              ])
                            : ListView(
                                physics: const AlwaysScrollableScrollPhysics(),
                                padding: const EdgeInsets.fromLTRB(14, 4, 14, 30),
                                children: [
                                  ..._folders.map((f) => Padding(
                                        padding: const EdgeInsets.only(bottom: 6),
                                        child: Material(
                                          color: Colors.transparent,
                                          child: InkWell(
                                            borderRadius: BorderRadius.circular(12),
                                            onTap: () {
                                              setState(() => _path.add((id: f.id, name: f.name)));
                                              _load();
                                            },
                                            onLongPress: () => _folderMenu(f),
                                            child: Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                                              decoration: cardDecoration(radius: 12),
                                              child: Row(children: [
                                                const Icon(Icons.folder_rounded, color: AppColors.warn, size: 22),
                                                const SizedBox(width: 9),
                                                Expanded(child: Text(f.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600))),
                                                IconButton(visualDensity: VisualDensity.compact, onPressed: () => _folderMenu(f), icon: const Icon(Icons.more_horiz_rounded, color: AppColors.muted, size: 20)),
                                              ]),
                                            ),
                                          ),
                                        ),
                                      )),
                                  ..._docs.map((d) => Padding(
                                        padding: const EdgeInsets.only(bottom: 6),
                                        child: Material(
                                          color: Colors.transparent,
                                          child: InkWell(
                                            borderRadius: BorderRadius.circular(12),
                                            onTap: () async {
                                              await context.push('/studio/kb/${widget.kid}/doc/${d.id}', extra: d);
                                              _load();
                                            },
                                            onLongPress: () => _docMenu(d),
                                            child: Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                                              decoration: cardDecoration(radius: 12),
                                              child: Row(children: [
                                                Container(
                                                  width: 34,
                                                  height: 34,
                                                  alignment: Alignment.center,
                                                  decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(9)),
                                                  child: Text((d.ext.isEmpty ? 'md' : d.ext).toUpperCase(), style: const TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, color: AppColors.accent)),
                                                ),
                                                const SizedBox(width: 9),
                                                Expanded(
                                                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                                    Text(d.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                                                    const SizedBox(height: 1),
                                                    Text('${_fmtSize(d.size)} · ${d.chunks} 段 · ${d.status}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                                                  ]),
                                                ),
                                                IconButton(visualDensity: VisualDensity.compact, onPressed: () => _docMenu(d), icon: const Icon(Icons.more_horiz_rounded, color: AppColors.muted, size: 20)),
                                              ]),
                                            ),
                                          ),
                                        ),
                                      )),
                                ],
                              ),
                      ),
          ),
        ],
      ),
    );
  }
}

class KbDocPage extends ConsumerStatefulWidget {
  final String kid;
  final String did;
  final KbDoc? doc;
  const KbDocPage({super.key, required this.kid, required this.did, this.doc});

  @override
  ConsumerState<KbDocPage> createState() => _KbDocPageState();
}

class _KbDocPageState extends ConsumerState<KbDocPage> {
  final _nameCtrl = TextEditingController();
  final _contentCtrl = TextEditingController();
  KbDoc? _doc;
  bool _loading = true;
  bool _preview = false;
  bool _dirty = false;
  String _err = '';
  String _busy = '';

  @override
  void initState() {
    super.initState();
    _doc = widget.doc;
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _contentCtrl.dispose();
    super.dispose();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final r = await api.kbDocGet(widget.did);
      if (!mounted) return;
      setState(() {
        _doc = KbDoc.fromJson(r);
        _nameCtrl.text = asStr(r['name']);
        _contentCtrl.text = asStr(r['content']);
        _dirty = false;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _save() async {
    if (_busy.isNotEmpty) return;
    if (_contentCtrl.text.trim().isEmpty) {
      _toast('文档内容为空，不能保存');
      return;
    }
    setState(() => _busy = 'save');
    try {
      await ref.read(apiProvider)!.kbDocPatch(widget.did, name: _nameCtrl.text.trim(), content: _contentCtrl.text);
      setState(() => _dirty = false);
      _toast('已保存（旧版本已存入历史）');
      await _load();
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<bool> _confirmDiscard() async {
    if (!_dirty) return true;
    final act = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('有未保存修改'),
        content: const Text('文档内容已修改但尚未保存。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, 'cancel'), child: const Text('继续编辑')),
          TextButton(onPressed: () => Navigator.pop(ctx, 'discard'), child: const Text('放弃修改', style: TextStyle(color: AppColors.danger))),
          FilledButton(onPressed: () => Navigator.pop(ctx, 'save'), child: const Text('保存并返回')),
        ],
      ),
    );
    if (act == 'discard') return true;
    if (act == 'save') {
      await _save();
      return !_dirty;
    }
    return false;
  }

  Future<void> _versions() async {
    try {
      final list = await ref.read(apiProvider)!.kbDocVersions(widget.did);
      if (!mounted) return;
      await showAppSheet<void>(
        context,
        title: '文档历史版本（${list.length}）',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (list.isEmpty) const Text('暂无历史版本：修改并保存文档后会自动存档旧版。', style: TextStyle(color: AppColors.muted)),
            ...list.map((v) {
              final t = asInt(v['created_at']);
              return ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.history_rounded, color: AppColors.accent, size: 19),
                title: Text(asStr(v['name'], '历史版本'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                subtitle: Text('${asStr(v['source'], 'edit')} · ${t > 0 ? DateTime.fromMillisecondsSinceEpoch(t < 100000000000 ? t * 1000 : t).toString().substring(0, 16) : ''}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                trailing: TextButton(onPressed: () => _viewVersion(asStr(v['id'])), child: const Text('查看')),
              );
            }),
          ],
        ),
      );
    } catch (e) {
      _toast('读取版本失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _viewVersion(String vid) async {
    try {
      final v = await ref.read(apiProvider)!.kbDocVersion(widget.did, vid);
      if (!mounted) return;
      final content = asStr(v['content']);
      await showAppSheet<void>(
        context,
        title: '历史版本预览',
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: cardDecoration(),
              constraints: const BoxConstraints(maxHeight: 280),
              child: SingleChildScrollView(child: SelectableText(content.isEmpty ? '（空）' : content, style: const TextStyle(fontSize: 11.5, height: 1.5, fontFamily: 'monospace'))),
            ),
            const SizedBox(height: 10),
            FilledButton(
              onPressed: () async {
                final sure = await showDialog<bool>(
                  context: context,
                  builder: (ctx) => AlertDialog(
                    backgroundColor: AppColors.card,
                    title: const Text('回滚到该版本'),
                    content: const Text('回滚会用该历史版本覆盖当前正文（当前正文会先存入历史）。确定？'),
                    actions: [
                      TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
                      FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('回滚')),
                    ],
                  ),
                );
                if (sure != true || !mounted) return;
                try {
                  await ref.read(apiProvider)!.kbDocRollback(widget.did, vid);
                  if (mounted) Navigator.of(context).pop();
                  _toast('已回滚到该版本');
                  _load();
                } catch (e) {
                  _toast('回滚失败：${e is ApiException ? e.message : e}');
                }
              },
              child: const Text('回滚到该版本'),
            ),
          ],
        ),
      );
    } catch (e) {
      _toast('读取版本失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _download() async {
    try {
      final text = await ref.read(apiProvider)!.kbDocDownloadText(widget.did);
      final name = _nameCtrl.text.trim().isEmpty ? (_doc?.name ?? 'doc.txt') : _nameCtrl.text.trim();
      final fp = '${Directory.systemTemp.path}/kb_${DateTime.now().millisecondsSinceEpoch}_${name.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_')}';
      await File(fp).writeAsString(text);
      _toast('已下载文档，正在打开系统分享');
      await SharePlus.instance.share(ShareParams(files: [XFile(fp)], text: name));
    } catch (e) {
      _toast('下载失败：$e');
    }
  }

  Future<void> _more() async {
    final act = await showAppSheet<String>(
      context,
      title: '文档操作',
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.history_rounded, color: AppColors.accent), title: const Text('历史版本 / 回滚'), onTap: () => Navigator.pop(context, 'versions')),
        ListTile(leading: const Icon(Icons.settings_backup_restore_rounded, color: AppColors.accent), title: const Text('重建索引'), onTap: () => Navigator.pop(context, 'reindex')),
        ListTile(leading: const Icon(Icons.download_rounded, color: AppColors.accent), title: const Text('下载并分享'), onTap: () => Navigator.pop(context, 'download')),
        ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除文档', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
      ]),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      if (act == 'versions') {
        await _versions();
      } else if (act == 'reindex') {
        final r = await api.kbDocReindex(widget.did);
        _toast('已重建索引（${asInt(r['chunks'])} 段）');
        _load();
      } else if (act == 'download') {
        await _download();
      } else if (act == 'delete') {
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('删除文档'),
            content: Text('删除「${_nameCtrl.text}」及历史版本？不可恢复。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
            ],
          ),
        );
        if (sure == true) {
          _dirty = false;
          await api.kbDocDelete(widget.did);
          _toast('文档已删除');
          if (mounted) Navigator.of(context).pop(true);
        }
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (didPop, result) async {
        if (didPop) return;
        final ok = await _confirmDiscard();
        if (ok && context.mounted) Navigator.of(context).pop();
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(_doc?.name ?? '文档', maxLines: 1, overflow: TextOverflow.ellipsis),
          actions: [
            IconButton(tooltip: _preview ? '编辑' : '预览', onPressed: () => setState(() => _preview = !_preview), icon: Icon(_preview ? Icons.edit_outlined : Icons.visibility_outlined)),
            IconButton(tooltip: '更多', onPressed: _more, icon: const Icon(Icons.more_horiz_rounded)),
          ],
        ),
        bottomNavigationBar: BottomPrimaryBar(
          label: perms.canWrite ? '保存文档' : '只读角色（不可保存）',
          loading: _busy == 'save',
          onPressed: !perms.canWrite || _loading ? null : _save,
        ),
        body: _loading
            ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 48, radius: 12), SizedBox(height: 10), SkeletonBox(height: 260, radius: 16)])
            : _err.isNotEmpty
                ? ErrorRetry(message: _err, onRetry: _load)
                : ListView(
                    padding: const EdgeInsets.fromLTRB(14, 8, 14, 30),
                    children: [
                      if (_dirty)
                        Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                          decoration: BoxDecoration(color: AppColors.warn.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(9), border: Border.all(color: AppColors.warn.withValues(alpha: 0.35))),
                          child: const Row(children: [
                            Icon(Icons.edit_note_rounded, size: 15, color: AppColors.warn),
                            SizedBox(width: 6),
                            Text('有未保存修改（返回时会提醒）', style: TextStyle(fontSize: 11.5, color: AppColors.warn)),
                          ]),
                        ),
                      if (!_preview) ...[
                        TextField(controller: _nameCtrl, enabled: perms.canWrite, onChanged: (_) => setState(() => _dirty = true), decoration: const InputDecoration(labelText: '文档名称', isDense: true)),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _contentCtrl,
                          enabled: perms.canWrite,
                          onChanged: (_) => setState(() => _dirty = true),
                          minLines: 14,
                          maxLines: 40,
                          style: const TextStyle(fontSize: 13, height: 1.55, fontFamily: 'monospace'),
                          decoration: const InputDecoration(hintText: '支持 Markdown 语法…', alignLabelWithHint: true),
                        ),
                      ] else
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: cardDecoration(),
                          child: MarkdownBody(
                            data: _contentCtrl.text,
                            selectable: true,
                            styleSheet: MarkdownStyleSheet(
                              p: const TextStyle(fontSize: 13.5, height: 1.6, color: AppColors.text),
                              h1: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.text),
                              h2: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.text),
                              code: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: AppColors.accent),
                              codeblockDecoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(8)),
                              listBullet: const TextStyle(fontSize: 13.5, height: 1.55, color: AppColors.text),
                            ),
                          ),
                        ),
                      const SizedBox(height: 8),
                      Text('大小 ${_fmtSize(_contentCtrl.text.length)} · ${(_doc?.chunks ?? 0)} 段 · ${_doc?.status ?? '就绪'}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                    ],
                  ),
      ),
    );
  }
}
