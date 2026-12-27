import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../shared/widgets.dart';

class ConversationsPage extends ConsumerStatefulWidget {
  final String projectId;
  final String currentCid;
  const ConversationsPage({super.key, required this.projectId, this.currentCid = ''});

  @override
  ConsumerState<ConversationsPage> createState() => _ConversationsPageState();
}

class _ConversationsPageState extends ConsumerState<ConversationsPage> {
  List<ConversationItem> _list = [];
  bool _loading = true;
  String _err = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _loading = true;
      _err = '';
    });
    try {
      final raw = await api.conversations(widget.projectId, kbId: '');
      if (!mounted) return;
      final items = raw.map(ConversationItem.fromJson).toList();
      setState(() {
        _list = items;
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

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  String _fmtTime(int ms) {
    final n = ms == 0 ? 0 : (ms < 100000000000 ? ms * 1000 : ms);
    if (n == 0) return '';
    try {
      final d = DateTime.fromMillisecondsSinceEpoch(n);
      String p(int x) => x.toString().padLeft(2, '0');
      return '${d.month}-${p(d.day)} ${p(d.hour)}:${p(d.minute)}';
    } catch (_) {
      return '';
    }
  }

  Future<void> _menu(ConversationItem c) async {
    final act = await showAppSheet<String>(
      context,
      title: c.title,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.drive_file_rename_outline_rounded, color: AppColors.accent), title: const Text('重命名'), onTap: () => Navigator.pop(context, 'rename')),
          ListTile(leading: Icon(c.pinned ? Icons.push_pin_outlined : Icons.push_pin_rounded, color: AppColors.accent), title: Text(c.pinned ? '取消置顶' : '置顶'), onTap: () => Navigator.pop(context, 'pin')),
          ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除会话', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    final api = ref.read(apiProvider)!;
    try {
      if (act == 'rename') {
        final ctrl = TextEditingController(text: c.title);
        final ok = await showAppSheet<bool>(
          context,
          title: '重命名会话',
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            TextField(controller: ctrl, maxLength: 80, decoration: const InputDecoration(labelText: '会话标题')),
            const SizedBox(height: 8),
            FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('保存')),
          ]),
        );
        final t = ctrl.text.trim();
        ctrl.dispose();
        if (ok == true && t.isNotEmpty) {
          await api.patchConversation(c.id, title: t);
          _load();
        }
      } else if (act == 'pin') {
        await api.patchConversation(c.id, pinned: c.pinned ? 0 : 1);
        _load();
      } else if (act == 'delete') {
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('删除会话'),
            content: Text('删除会话「${c.title}」及其中全部消息？删除后不可恢复。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
            ],
          ),
        );
        if (sure == true) {
          await api.deleteConversation(c.id);
          _toast('会话已删除');
          _load();
        }
      }
    } catch (e) {
      _toast('操作失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('会话列表'), actions: [IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded))]),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 68, radius: 14), SizedBox(height: 8), SkeletonBox(height: 68, radius: 14), SizedBox(height: 8), SkeletonBox(height: 68, radius: 14)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : RefreshIndicator(
                  onRefresh: _load,
                  child: _list.isEmpty
                      ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [
                          SizedBox(height: 90),
                          EmptyState(icon: Icons.chat_bubble_outline_rounded, title: '还没有会话', desc: '点下方「新建对话」开始和 AI 助手创作。'),
                        ])
                      : ListView.separated(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(14, 10, 14, 90),
                          itemCount: _list.length,
                          separatorBuilder: (_, __) => const SizedBox(height: 8),
                          itemBuilder: (context, i) {
                            final c = _list[i];
                            final cur = c.id == widget.currentCid;
                            return Material(
                              color: Colors.transparent,
                              child: InkWell(
                                borderRadius: BorderRadius.circular(AppColors.radiusNormal),
                                onTap: () => Navigator.of(context).pop(c.id),
                                onLongPress: () => _menu(c),
                                child: Container(
                                  padding: const EdgeInsets.all(12),
                                  decoration: cardDecoration(borderColor: cur ? AppColors.accent : null),
                                  child: Row(children: [
                                    Container(
                                      width: 38,
                                      height: 38,
                                      decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(11)),
                                      child: Icon(c.pinned ? Icons.push_pin_rounded : Icons.chat_bubble_outline_rounded, color: c.pinned ? AppColors.warn : AppColors.accent, size: 19),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                        Text(c.title.isEmpty ? '新对话' : c.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                                        const SizedBox(height: 2),
                                        Text('${c.pinned ? '已置顶 · ' : ''}${_fmtTime(c.lastAt > 0 ? c.lastAt : c.createdAt * 1000)}${cur ? ' · 当前' : ''}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                                      ]),
                                    ),
                                    IconButton(
                                      tooltip: '更多',
                                      onPressed: () => _menu(c),
                                      icon: const Icon(Icons.more_horiz_rounded, color: AppColors.muted),
                                    ),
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
