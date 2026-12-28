import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/events_channel.dart';
import '../shared/widgets.dart';

class TasksPage extends ConsumerStatefulWidget {
  final int initialTab;
  const TasksPage({super.key, this.initialTab = 0});

  @override
  ConsumerState<TasksPage> createState() => _TasksPageState();
}

class _TasksPageState extends ConsumerState<TasksPage> with SingleTickerProviderStateMixin {
  late TabController _tc;
  List<TaskItem> _tasks = [];
  bool _tLoading = true;
  String _tErr = '';
  String _filter = 'all';
  String _busy = '';
  StreamSubscription<dynamic>? _sse;
  EventsChannel? _ch;
  Timer? _timer;
  Timer? _debounce;
  Timer? _reconnect;

  // 审片队列
  List<Map<String, dynamic>> _rq = [];
  bool _rqLoading = true;
  bool _rqMore = false;
  String _rqErr = '';
  int _rqTotal = 0;
  bool _rqHasMore = false;

  @override
  void initState() {
    super.initState();
    _tc = TabController(length: 2, vsync: this, initialIndex: widget.initialTab == 1 ? 1 : 0);
    _tc.addListener(() {
      if (_tc.index == 1 && _rq.isEmpty) _loadReview();
    });
    _loadTasks();
    _connectSse();
    _timer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (!mounted) return;
      if (_tc.index == 0) _loadTasks(silent: true);
    });
  }

  @override
  void dispose() {
    _tc.dispose();
    _sse?.cancel();
    _ch?.release();
    _ch = null;
    _timer?.cancel();
    _debounce?.cancel();
    _reconnect?.cancel();
    super.dispose();
  }

  void _connectSse() {
    if (!mounted) return;
    final ch = ref.read(eventsChannelProvider);
    if (ch == null) return;
    _reconnect?.cancel();
    try {
      _sse?.cancel();
    } catch (_) {}
    _ch?.release();
    _ch = ch;
    _sse = ch.subscribe().listen((ev) {
      final e = ev as dynamic;
      if (e.event == 'state') {
        _debounce?.cancel();
        _debounce = Timer(const Duration(milliseconds: 300), () {
          if (!mounted) return;
          _loadTasks(silent: true);
        });
      }
    }, onError: (_) {
      _scheduleSseReconnect();
    }, onDone: () {
      _scheduleSseReconnect();
    });
  }

  void _scheduleSseReconnect() {
    if (!mounted) return;
    _reconnect?.cancel();
    _reconnect = Timer(const Duration(seconds: 8), () {
      if (mounted) _connectSse();
    });
  }

  Future<void> _loadTasks({bool silent = false}) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    if (!silent) setState(() => _tLoading = true);
    try {
      final list = await api.tasks();
      if (!mounted) return;
      setState(() {
        _tasks = list;
        _tErr = '';
        _tLoading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _tLoading = false;
        _tErr = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _loadReview({bool more = false}) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _rqLoading = !more;
      _rqMore = more;
      _rqErr = '';
    });
    try {
      final offset = more ? _rq.length : 0;
      final r = await api.reviewQueue(limit: 30, offset: offset);
      if (!mounted) return;
      final items = asMapList(r['items']);
      setState(() {
        _rq = more ? [..._rq, ...items] : items;
        _rqTotal = asInt(r['total']);
        _rqHasMore = asBool(r['has_more']);
        _rqLoading = false;
        _rqMore = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _rqLoading = false;
        _rqMore = false;
        _rqErr = e is ApiException ? e.message : e.toString();
      });
    }
  }

  void _toast(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  List<TaskItem> get _filtered {
    switch (_filter) {
      case 'running':
        return _tasks.where((t) => t.isRunning).toList();
      case 'done':
        return _tasks.where((t) => t.isDone).toList();
      case 'failed':
        return _tasks.where((t) => t.isFailed).toList();
      default:
        return _tasks;
    }
  }

  Future<void> _cancel(TaskItem t) async {
    if (_busy.isNotEmpty) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('停止任务'),
        content: Text('确定停止「${t.title}」？${t.isComfy ? '\n这是 ComfyUI 实时队列任务，取消会尝试中断对应执行。' : ''}'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('再想想')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('停止')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = 'cancel-${t.id}');
    try {
      await ref.read(apiProvider)!.cancelTask(t.id);
      _toast('已提交停止请求');
      await _loadTasks(silent: true);
    } catch (e) {
      _toast('取消失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  Future<bool> _confirmDelete(TaskItem t) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('删除任务记录'),
        content: Text('删除「${t.title}」的任务记录？只删记录，不影响已生成的成片 / 素材。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
        ],
      ),
    );
    return ok == true;
  }

  Future<void> _delete(TaskItem t) async {
    try {
      await ref.read(apiProvider)!.deleteTask(t.id);
      if (!mounted) return;
      setState(() => _tasks.removeWhere((x) => x.id == t.id));
    } catch (e) {
      _toast('删除失败：${e is ApiException ? e.message : e}');
      _loadTasks(silent: true);
    }
  }

  Future<void> _clearFinished() async {
    if (_busy.isNotEmpty) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.card,
        title: const Text('清理已结束任务'),
        content: const Text('清理所有已完成 / 失败 / 已取消的任务记录（仅机主可操作）。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('清理')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = 'clear');
    try {
      final r = await ref.read(apiProvider)!.clearTasks();
      _toast('已清理 ${asInt(r['removed'] ?? r['deleted'] ?? r['count'])} 条任务记录');
      await _loadTasks(silent: true);
    } catch (e) {
      _toast('清理失败：${e is ApiException ? e.message : e}');
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('任务中心'),
        actions: [
          if (perms.canClearTasks) TextButton(onPressed: _busy.isEmpty ? _clearFinished : null, child: const Text('清理已结束')),
          IconButton(tooltip: '刷新', onPressed: () => _tc.index == 0 ? _loadTasks() : _loadReview(), icon: const Icon(Icons.refresh_rounded)),
        ],
        bottom: TabBar(
          controller: _tc,
          tabs: [
            const Tab(text: '生成任务'),
            Tab(text: '审片队列${_rqTotal > 0 ? '（$_rqTotal）' : ''}'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tc,
        children: [
          _buildTasks(perms),
          _buildReview(),
        ],
      ),
    );
  }

  Widget _buildTasks(perms) {
    final visible = _filtered;
    return Column(
      children: [
        SizedBox(
          height: 46,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
            children: [
              for (final f in const [('all', '全部'), ('running', '进行中'), ('done', '已完成'), ('failed', '失败')])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(f.$2),
                    selected: _filter == f.$1,
                    onSelected: (_) => setState(() => _filter = f.$1),
                    visualDensity: VisualDensity.compact,
                  ),
                ),
            ],
          ),
        ),
        Expanded(
          child: _tLoading
              ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 74, radius: 14), SizedBox(height: 8), SkeletonBox(height: 74, radius: 14), SizedBox(height: 8), SkeletonBox(height: 74, radius: 14)])
              : _tErr.isNotEmpty
                  ? ErrorRetry(message: _tErr, onRetry: _loadTasks)
                  : RefreshIndicator(
                      onRefresh: _loadTasks,
                      child: visible.isEmpty
                          ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [
                              SizedBox(height: 90),
                              EmptyState(icon: Icons.task_alt_rounded, title: '暂无任务', desc: '提交图片 / 视频 / 工作流 / 提示词任务后，这里会实时显示进度。'),
                            ])
                          : ListView.separated(
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: const EdgeInsets.fromLTRB(14, 8, 14, 30),
                              itemCount: visible.length,
                              separatorBuilder: (_, __) => const SizedBox(height: 8),
                              itemBuilder: (context, i) => _taskCard(visible[i], perms),
                            ),
                    ),
        ),
      ],
    );
  }

  Widget _taskCard(TaskItem t, perms) {
    final media = ref.watch(mediaProvider);
    final color = t.isDone ? AppColors.ok : (t.isFailed ? AppColors.danger : (t.status == 'cancelled' ? AppColors.muted : AppColors.accent));
    final resultUrl = () {
      for (final k in ['url', 'file', 'video_url', 'image_url', 'preview']) {
        final v = asStr(t.result[k]);
        if (v.isNotEmpty) {
          if (v.startsWith('/media/') || v.startsWith('http') || !v.contains('/')) return media?.resolve(v) ?? '';
        }
      }
      return '';
    }();
    final isVideo = t.type.contains('video') || resultUrl.toLowerCase().contains('.mp4') || asStr(t.payload['kind']) == 'take';
    return Dismissible(
      key: ValueKey('task-${t.id}'),
      direction: DismissDirection.endToStart,
      confirmDismiss: (_) => _confirmDelete(t),
      onDismissed: (_) => _delete(t),
      background: Container(
        alignment: Alignment.centerRight,
        padding: const EdgeInsets.only(right: 18),
        decoration: BoxDecoration(color: AppColors.danger.withValues(alpha: 0.85), borderRadius: BorderRadius.circular(AppColors.radiusNormal)),
        child: const Icon(Icons.delete_outline_rounded, color: Colors.white),
      ),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: cardDecoration(),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 34,
                  height: 34,
                  decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(10)),
                  child: Icon(t.isComfy ? Icons.memory_rounded : (t.isFailed ? Icons.error_outline_rounded : (t.isDone ? Icons.check_circle_outline_rounded : Icons.hourglass_top_rounded)), color: color, size: 19),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 2),
                      Text('${t.type}${t.projectId.isEmpty ? '' : ' · 项目 ${t.projectId}'} · ${_statusLabel(t.status)}', style: TextStyle(fontSize: 11, color: color)),
                    ],
                  ),
                ),
                if (t.isRunning && perms.canCancelTasks)
                  OutlinedButton(
                    onPressed: _busy.isEmpty ? () => _cancel(t) : null,
                    style: OutlinedButton.styleFrom(minimumSize: const Size(60, 34), padding: const EdgeInsets.symmetric(horizontal: 10), foregroundColor: AppColors.danger, side: BorderSide(color: AppColors.danger.withValues(alpha: 0.5))),
                    child: const Text('停止', style: TextStyle(fontSize: 12)),
                  ),
              ],
            ),
            if (t.isRunning) ...[
              const SizedBox(height: 9),
              ClipRRect(
                borderRadius: BorderRadius.circular(999),
                child: LinearProgressIndicator(value: t.progress <= 0 ? null : (t.progress / 100).clamp(0.0, 1.0), minHeight: 5, backgroundColor: AppColors.cardAlt, valueColor: AlwaysStoppedAnimation<Color>(color)),
              ),
              if (t.progress > 0) Padding(padding: const EdgeInsets.only(top: 3), child: Text('${t.progress}%', style: const TextStyle(fontSize: 10.5, color: AppColors.muted))),
            ],
            if (t.error.isNotEmpty) ...[
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(9),
                decoration: BoxDecoration(color: AppColors.danger.withValues(alpha: 0.10), borderRadius: BorderRadius.circular(9), border: Border.all(color: AppColors.danger.withValues(alpha: 0.3))),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(child: Text(t.error, style: const TextStyle(fontSize: 11.5, color: Color(0xFFFFC2C7), height: 1.45))),
                    InkWell(
                      onTap: () async {
                        await Clipboard.setData(ClipboardData(text: t.error));
                        _toast('报错信息已复制');
                      },
                      child: const Padding(padding: EdgeInsets.all(4), child: Icon(Icons.copy_rounded, size: 15, color: Color(0xFFFFC2C7))),
                    ),
                  ],
                ),
              ),
            ],
            if (resultUrl.isNotEmpty) ...[
              const SizedBox(height: 8),
              GestureDetector(
                onTap: () {
                  Navigator.of(context).push(MaterialPageRoute<void>(
                    builder: (_) => MediaGalleryPage(items: [(url: resultUrl, isVideo: resultUrl.toLowerCase().contains('.mp4') || isVideo && resultUrl.toLowerCase().contains('video'))], headers: media?.headers ?? const {}),
                  ));
                },
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: SizedBox(
                    height: 110,
                    width: double.infinity,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        if (resultUrl.toLowerCase().contains('.mp4'))
                          Container(color: AppColors.cardAlt, alignment: Alignment.center, child: const Icon(Icons.play_circle_fill_rounded, color: AppColors.accent, size: 38))
                        else
                          AuthImage(url: resultUrl, headers: media?.headers ?? const {}),
                        Positioned(right: 6, bottom: 6, child: Container(padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2), decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(6)), child: const Text('查看结果', style: TextStyle(fontSize: 10, color: Colors.white)))),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  String _statusLabel(String s) {
    switch (s) {
      case 'running':
        return '进行中';
      case 'pending':
        return '排队中';
      case 'done':
        return '已完成';
      case 'failed':
        return '失败';
      case 'cancelled':
        return '已取消';
      default:
        return s;
    }
  }

  Widget _buildReview() {
    final media = ref.watch(mediaProvider);
    if (_rqLoading) {
      return ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 86, radius: 14), SizedBox(height: 8), SkeletonBox(height: 86, radius: 14)]);
    }
    if (_rqErr.isNotEmpty) return ErrorRetry(message: _rqErr, onRetry: _loadReview);
    if (_rq.isEmpty) {
      return RefreshIndicator(
        onRefresh: _loadReview,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: const [
          SizedBox(height: 90),
          EmptyState(icon: Icons.fact_check_outlined, title: '暂无待审镜头', desc: '已生成成片且尚未审片通过的镜头会出现在这里。'),
        ]),
      );
    }
    return RefreshIndicator(
      onRefresh: _loadReview,
      child: ListView.separated(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 30),
        itemCount: _rq.length + 1,
        separatorBuilder: (_, __) => const SizedBox(height: 8),
        itemBuilder: (context, i) {
          if (i == _rq.length) {
            if (!_rqHasMore) {
              return const Padding(padding: EdgeInsets.all(10), child: Center(child: Text('已显示全部', style: TextStyle(fontSize: 11.5, color: AppColors.muted))));
            }
            return Center(
              child: _rqMore
                  ? const Padding(padding: EdgeInsets.all(10), child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)))
                  : OutlinedButton(onPressed: () => _loadReview(more: true), child: const Text('加载更多')),
            );
          }
          final it = _rq[i];
          final sid = asStr(it['id']);
          final pid = asStr(it['project_id']);
          final thumb = media?.resolve(asStr(it['thumb'])) ?? '';
          return Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(AppColors.radiusNormal),
              onTap: () => context.push('/p/$pid/shot/$sid'),
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: cardDecoration(),
                child: Row(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(10),
                      child: SizedBox(width: 96, height: 64, child: AuthImage(url: thumb, headers: media?.headers ?? const {})),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(children: [
                            Text('#${asInt(it['shot_no']) + 1}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: AppColors.accent)),
                            const SizedBox(width: 6),
                            Expanded(child: Text(asStr(it['title'], '镜头'), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700))),
                          ]),
                          const SizedBox(height: 3),
                          Text(asStr(it['prompt_summary'], '（无提示词）'), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.4)),
                          const SizedBox(height: 4),
                          Text('成片 ${asDouble(it['take_duration']).toStringAsFixed(1)}s · 第 ${asInt(it['take_number'])} 版 · 待审', style: const TextStyle(fontSize: 10.5, color: AppColors.warn)),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}
