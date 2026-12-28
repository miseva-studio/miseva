import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/events_channel.dart';
import '../shared/widgets.dart';

class HomePage extends ConsumerStatefulWidget {
  const HomePage({super.key});

  @override
  ConsumerState<HomePage> createState() => _HomePageState();
}

class _HomePageState extends ConsumerState<HomePage> with WidgetsBindingObserver {
  BootstrapData? _data;
  String _err = '';
  bool _loading = true;
  StreamSubscription<dynamic>? _sse;
  EventsChannel? _ch;
  Timer? _debounce;
  Timer? _bgTimer;
  Timer? _reconnect;
  bool _paused = false;
  bool _disposed = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
    _connectSse();
  }

  @override
  void dispose() {
    _disposed = true;
    WidgetsBinding.instance.removeObserver(this);
    _sse?.cancel();
    _ch?.release();
    _ch = null;
    _debounce?.cancel();
    _bgTimer?.cancel();
    _reconnect?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.inactive) {
      _bgTimer?.cancel();
      _bgTimer = Timer(const Duration(seconds: 30), () {
        _paused = true;
        _sse?.cancel();
        _sse = null;
      });
    } else if (state == AppLifecycleState.resumed) {
      _bgTimer?.cancel();
      if (_paused) {
        _paused = false;
        _connectSse();
        _load();
      }
    }
  }

  void _connectSse() {
    if (_disposed || _paused || !mounted) return;
    final ch = ref.read(eventsChannelProvider);
    if (ch == null) return;
    _reconnect?.cancel();
    try {
      _sse?.cancel();
    } catch (_) {}
    _ch?.release();
    _ch = ch;
    _sse = ch.subscribe().listen(
      (ev) {
        final e = ev as dynamic;
        if (e.event == 'state') {
          _debounce?.cancel();
          _debounce = Timer(const Duration(milliseconds: 300), () {
            if (mounted && !_disposed) _load();
          });
        }
      },
      onError: (_) => _scheduleReconnect(),
      onDone: _scheduleReconnect,
      cancelOnError: true,
    );
  }

  void _scheduleReconnect() {
    if (_disposed || _paused) return;
    _reconnect?.cancel();
    _reconnect = Timer(const Duration(seconds: 8), _connectSse);
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final d = await api.bootstrap();
      if (!mounted) return;
      setState(() {
        _data = d;
        _err = '';
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        if (_data == null) _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = ref.watch(appControllerProvider);
    final media = ref.watch(mediaProvider);
    final session = app.session;
    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(gradient: AppColors.brandGradient, borderRadius: BorderRadius.circular(9)),
              alignment: Alignment.center,
              child: const Text('M', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: Colors.white)),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                (_data?.instanceName ?? session?.instanceName ?? '觅映'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: '任务中心',
            onPressed: () => context.push('/tasks'),
            icon: Badge(
              isLabelVisible: ((_data?.tasksRunning ?? 0) + (_data?.tasksPending ?? 0)) > 0,
              label: Text('${(_data?.tasksRunning ?? 0) + (_data?.tasksPending ?? 0)}'),
              child: const Icon(Icons.notifications_none_rounded),
            ),
          ),
          IconButton(tooltip: '刷新', onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
          const SizedBox(width: 4),
        ],
      ),
      body: _loading && _data == null
          ? ListView(padding: const EdgeInsets.all(16), children: const [
              SkeletonBox(height: 150, radius: 20),
              SizedBox(height: 14),
              SkeletonBox(height: 92, radius: 16),
              SizedBox(height: 14),
              SkeletonBox(height: 120, radius: 16),
            ])
          : _err.isNotEmpty && _data == null
              ? ErrorRetry(message: _err, onRetry: _load)
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
                    children: [
                      if (_data != null) _StatusCard(d: _data!),
                      const SizedBox(height: 14),
                      _QuickGrid(
                        onReview: () => context.push('/tasks?tab=review'),
                      ),
                      const SizedBox(height: 18),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('继续创作', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                          TextButton(onPressed: () => context.go('/projects'), child: const Text('全部项目')),
                        ],
                      ),
                      if ((_data?.recentProjects ?? const []).isEmpty)
                        Container(padding: const EdgeInsets.all(16), decoration: cardDecoration(), child: const Text('还没有项目。点上方「新建项目」用 AI 向导或上传剧本开始。', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))
                      else
                        SizedBox(
                          height: 178,
                          child: ListView.separated(
                            scrollDirection: Axis.horizontal,
                            itemCount: _data!.recentProjects.length,
                            separatorBuilder: (_, __) => const SizedBox(width: 12),
                            itemBuilder: (context, i) {
                              final p = _data!.recentProjects[i];
                              return _ProjectCard(p: p, coverUrl: media?.resolve(p.cover) ?? '', headers: media?.headers ?? const {}, onTap: () => context.push('/p/${p.id}'));
                            },
                          ),
                        ),
                      const SizedBox(height: 18),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text('进行中任务', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                          TextButton(onPressed: () => context.push('/tasks'), child: const Text('任务中心')),
                        ],
                      ),
                      _TasksCard(d: _data),
                      const SizedBox(height: 18),
                      const Text('最近生成', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                      const SizedBox(height: 10),
                      if ((_data?.recentAssets ?? const []).isEmpty)
                        Container(padding: const EdgeInsets.all(16), decoration: cardDecoration(), child: const Text('暂无最近生成的图片 / 视频。', style: TextStyle(fontSize: 12.5, color: AppColors.muted)))
                      else
                        GridView.builder(
                          shrinkWrap: true,
                          physics: const NeverScrollableScrollPhysics(),
                          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 3, mainAxisSpacing: 8, crossAxisSpacing: 8, childAspectRatio: 0.86),
                          itemCount: _data!.recentAssets.length,
                          itemBuilder: (context, i) {
                            final a = _data!.recentAssets[i];
                            final url = media?.asset(a.id) ?? '';
                            final headers = media?.headers ?? const <String, String>{};
                            return GestureDetector(
                              onTap: () {
                                final items = _data!.recentAssets.map((x) => (url: media?.asset(x.id) ?? '', isVideo: x.isVideo)).toList();
                                Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => MediaGalleryPage(items: items, initialIndex: i, headers: headers)));
                              },
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(12),
                                child: Stack(
                                  fit: StackFit.expand,
                                  children: [
                                    if (a.isVideo)
                                      Container(
                                        color: AppColors.cardAlt,
                                        alignment: Alignment.center,
                                        child: const Icon(Icons.play_circle_fill_rounded, color: AppColors.accent, size: 36),
                                      )
                                    else
                                      AuthImage(url: url, headers: headers),
                                    Positioned(
                                      left: 6,
                                      bottom: 5,
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                        decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(6)),
                                        child: Text(a.isVideo ? '视频' : '图片', style: const TextStyle(fontSize: 10, color: Colors.white)),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                    ],
                  ),
                ),
    );
  }
}

class _StatusCard extends StatelessWidget {
  final BootstrapData d;
  const _StatusCard({required this.d});

  @override
  Widget build(BuildContext context) {
    final vramPct = d.vramTotalMb > 0 ? (d.vramUsedMb / d.vramTotalMb).clamp(0.0, 1.0) : 0.0;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: cardDecoration(radius: AppColors.radiusLarge),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                      decoration: BoxDecoration(color: (d.comfyOnline ? AppColors.ok : AppColors.danger).withValues(alpha: 0.18), borderRadius: BorderRadius.circular(999)),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        Container(width: 7, height: 7, decoration: BoxDecoration(color: d.comfyOnline ? AppColors.ok : AppColors.danger, shape: BoxShape.circle)),
                        const SizedBox(width: 5),
                        Text(d.comfyOnline ? 'ComfyUI 在线' : 'ComfyUI 离线', style: TextStyle(fontSize: 11.5, color: d.comfyOnline ? AppColors.ok : AppColors.danger, fontWeight: FontWeight.w700)),
                      ]),
                    ),
                    if (d.dispatchPaused)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(color: AppColors.warn.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(999)),
                        child: const Text('调度已暂停', style: TextStyle(fontSize: 11.5, color: AppColors.warn, fontWeight: FontWeight.w700)),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              Text(d.version.isEmpty ? '' : 'v${d.version}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
            ],
          ),
          const SizedBox(height: 12),
          Text(d.gpuName.isEmpty ? '未检测到 GPU（无卡模式）' : d.gpuName, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700), maxLines: 1, overflow: TextOverflow.ellipsis),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(999),
            child: LinearProgressIndicator(
              value: vramPct,
              minHeight: 7,
              backgroundColor: AppColors.cardAlt,
              valueColor: const AlwaysStoppedAnimation<Color>(AppColors.accent),
            ),
          ),
          const SizedBox(height: 5),
          Text('显存 ${d.vramUsedMb} / ${d.vramTotalMb} MB · CPU ${d.cpuPercent.toStringAsFixed(0)}% · 内存 ${d.memPercent.toStringAsFixed(0)}% · 磁盘剩余 ${d.diskFreeGb.toStringAsFixed(1)} GB',
              style: const TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.5)),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            _pill('运行 ${d.running}', AppColors.accent),
            _pill('排队 ${d.pending}', AppColors.muted),
            _pill('待审镜头 ${d.reviewPending}', AppColors.warn),
            _pill('今日完成 ${d.tasksDoneToday}', AppColors.ok),
          ]),
        ],
      ),
    );
  }

  Widget _pill(String text, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(999), border: Border.all(color: color.withValues(alpha: 0.3))),
        child: Text(text, style: TextStyle(fontSize: 11.5, color: color, fontWeight: FontWeight.w600)),
      );
}

class _QuickGrid extends StatelessWidget {
  final VoidCallback onReview;
  const _QuickGrid({required this.onReview});

  @override
  Widget build(BuildContext context) {
    final items = <({IconData icon, String label, VoidCallback onTap, Color color})>[
      (icon: Icons.add_box_rounded, label: '新建项目', onTap: () => context.push('/new-project'), color: AppColors.primary),
      (icon: Icons.upload_file_rounded, label: '上传剧本', onTap: () => context.push('/new-project?mode=upload'), color: AppColors.accent),
      (icon: Icons.video_library_rounded, label: '项目列表', onTap: () => context.go('/projects'), color: AppColors.ok),
      (icon: Icons.notifications_active_rounded, label: '任务中心', onTap: () => context.push('/tasks'), color: AppColors.warn),
      (icon: Icons.fact_check_rounded, label: '审片队列', onTap: onReview, color: AppColors.accent),
      (icon: Icons.image_rounded, label: '图片工坊', onTap: () => context.go('/studio/image'), color: AppColors.primary),
      (icon: Icons.movie_creation_rounded, label: '视频工坊', onTap: () => context.go('/studio/video'), color: AppColors.ok),
      (icon: Icons.person_rounded, label: '我的设备', onTap: () => context.go('/me'), color: AppColors.muted),
    ];
    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 4,
        mainAxisSpacing: 10,
        crossAxisSpacing: 10,
        mainAxisExtent: 96,
      ),
      itemCount: items.length,
      itemBuilder: (context, index) {
        final it = items[index];
        return Material(
          color: AppColors.card,
          borderRadius: BorderRadius.circular(AppColors.radiusNormal),
          child: InkWell(
            borderRadius: BorderRadius.circular(AppColors.radiusNormal),
            onTap: it.onTap,
            child: Container(
              decoration: cardDecoration(),
              padding: const EdgeInsets.all(8),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    width: 38,
                    height: 38,
                    decoration: BoxDecoration(color: it.color.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(11)),
                    child: Icon(it.icon, color: it.color, size: 21),
                  ),
                  const SizedBox(height: 6),
                  Text(it.label, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600), maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _ProjectCard extends StatelessWidget {
  final ProjectItem p;
  final String coverUrl;
  final Map<String, String> headers;
  final VoidCallback onTap;
  const _ProjectCard({required this.p, required this.coverUrl, required this.headers, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: 210,
        decoration: cardDecoration(radius: AppColors.radiusLarge),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              height: 100,
              width: double.infinity,
              child: coverUrl.isNotEmpty
                  ? AuthImage(url: coverUrl, headers: headers, fit: BoxFit.cover)
                  : Container(
                      decoration: const BoxDecoration(gradient: AppColors.brandGradient),
                      padding: const EdgeInsets.all(12),
                      alignment: Alignment.bottomLeft,
                      child: Icon(p.kind == 'mv' ? Icons.music_note_rounded : Icons.movie_filter_rounded, color: Colors.white, size: 30),
                    ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 9, 12, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text('${p.type} · 分镜 ${p.shotCount} · 已采纳 ${p.adoptedCount}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TasksCard extends StatelessWidget {
  final BootstrapData? d;
  const _TasksCard({required this.d});

  @override
  Widget build(BuildContext context) {
    final dt = d?.tasksSummaryOrNull;
    final running = dt?['running'] ?? d?.tasksRunning ?? 0;
    final pending = dt?['pending'] ?? d?.tasksPending ?? 0;
    final failed = dt?['failed_recent'] ?? d?.tasksFailedRecent ?? 0;
    final doneToday = dt?['done_today'] ?? d?.tasksDoneToday ?? 0;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: cardDecoration(),
      child: Row(
        children: [
          _stat('运行', running, AppColors.accent),
          _stat('排队', pending, AppColors.muted),
          _stat('今日完成', doneToday, AppColors.ok),
          _stat('24h 失败', failed, failed > 0 ? AppColors.danger : AppColors.muted),
          const Spacer(),
          TextButton(onPressed: () => context.push('/tasks'), child: const Text('查看')),
        ],
      ),
    );
  }

  Widget _stat(String label, int n, Color color) => Padding(
        padding: const EdgeInsets.only(right: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('$n', style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: color)),
            Text(label, style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
          ],
        ),
      );
}

extension on BootstrapData {
  Map<String, int>? get tasksSummaryOrNull => {'running': tasksRunning, 'pending': tasksPending, 'failed_recent': tasksFailedRecent, 'done_today': tasksDoneToday};
}
