import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../delivery/delivery_page.dart';
import '../post/post_page.dart';
import '../shared/widgets.dart';
import '../studio/assets_page.dart';
import 'scripts_tab.dart';
import 'shots_tab.dart';

class ProjectWorkbenchPage extends ConsumerStatefulWidget {
  final String pid;
  const ProjectWorkbenchPage({super.key, required this.pid});

  @override
  ConsumerState<ProjectWorkbenchPage> createState() => _ProjectWorkbenchPageState();
}

class _ProjectWorkbenchPageState extends ConsumerState<ProjectWorkbenchPage> {
  static const _tabs = ['概览', '剧本大纲', '分镜选片', '素材资产', '后期声音', '交付导出'];
  Map<String, dynamic> _summary = {};
  List<ScriptItem> _scripts = [];
  int _tab = 0;
  bool _loading = true;
  String _err = '';
  int _ver = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final res = await Future.wait([api.projectSummary(widget.pid), api.scripts(widget.pid)]);
      if (!mounted) return;
      setState(() {
        _summary = asMap(res[0]);
        _scripts = (res[1] as List).cast<ScriptItem>();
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

  Future<void> _reload() async {
    await _load();
    if (mounted) setState(() => _ver++);
  }

  @override
  Widget build(BuildContext context) {
    final name = asStr(_summary['name'], '项目工作台');
    return Scaffold(
      appBar: AppBar(
        title: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [IconButton(tooltip: '刷新', onPressed: _reload, icon: const Icon(Icons.refresh_rounded))],
      ),
      body: _loading
          ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 110, radius: 16), SizedBox(height: 12), SkeletonBox(height: 180, radius: 16)])
          : _err.isNotEmpty
              ? ErrorRetry(message: _err, onRetry: _load)
              : Column(
                  children: [
                    SizedBox(
                      height: 48,
                      child: ListView.separated(
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                        itemCount: _tabs.length,
                        separatorBuilder: (_, __) => const SizedBox(width: 8),
                        itemBuilder: (context, i) => ChoiceChip(
                          label: Text(_tabs[i]),
                          selected: _tab == i,
                          onSelected: (_) => setState(() => _tab = i),
                          selectedColor: AppColors.primary.withValues(alpha: 0.35),
                        ),
                      ),
                    ),
                    Expanded(
                      child: IndexedStack(
                        index: _tab,
                        children: [
                          _OverviewTab(summary: _summary, pid: widget.pid, onJump: (i) => setState(() => _tab = i)),
                          ScriptsTab(key: ValueKey('scripts-$_ver'), pid: widget.pid, scripts: _scripts, onChanged: _load),
                          ShotsTab(key: ValueKey('shots-$_ver'), pid: widget.pid, scripts: _scripts),
                          AssetsTab(key: ValueKey('assets-$_ver'), pid: widget.pid, scripts: _scripts, onChanged: _load),
                          PostTab(key: ValueKey('post-$_ver'), pid: widget.pid, scripts: _scripts),
                          DeliveryTab(key: ValueKey('delivery-$_ver'), pid: widget.pid, scripts: _scripts),
                        ],
                      ),
                    ),
                  ],
                ),
    );
  }
}

class _OverviewTab extends ConsumerStatefulWidget {
  final Map<String, dynamic> summary;
  final String pid;
  final void Function(int) onJump;
  const _OverviewTab({required this.summary, required this.pid, required this.onJump});

  @override
  ConsumerState<_OverviewTab> createState() => _OverviewTabState();
}

class _OverviewTabState extends ConsumerState<_OverviewTab> {
  dynamic _transitions;
  bool _trLoading = true;

  @override
  void initState() {
    super.initState();
    _loadTransitions();
  }

  Future<void> _loadTransitions() async {
    try {
      final r = await ref.read(apiProvider)!.transitions(widget.pid);
      if (mounted) {
        setState(() {
          _transitions = r;
          _trLoading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _trLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.summary;
    final plan = asMap(s['plan']);
    final stats = <({String label, String value, Color color})>[
      (label: '分镜', value: '${asInt(s['shot_count'])}', color: AppColors.accent),
      (label: '分段', value: '${asInt(s['segment_count'])}', color: AppColors.primary),
      (label: '剧本字数', value: '${asInt(s['word_count'])}', color: AppColors.ok),
      (label: '已采纳', value: '${asInt(s['adopted_count'])}', color: AppColors.ok),
      (label: '待审', value: '${asInt(s['review_pending'])}', color: AppColors.warn),
    ];
    final trItems = _transitionList(_transitions);
    return RefreshIndicator(
      onRefresh: () async {
        await _loadTransitions();
      },
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 28),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: cardDecoration(radius: AppColors.radiusLarge),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('项目统计', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                Row(
                  children: stats
                      .map((e) => Expanded(
                            child: Column(
                              children: [
                                Text(e.value, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: e.color)),
                                const SizedBox(height: 2),
                                Text(e.label, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                              ],
                            ),
                          ))
                      .toList(),
                ),
                const SizedBox(height: 14),
                Row(children: [
                  Expanded(child: OutlinedButton.icon(onPressed: () => widget.onJump(1), icon: const Icon(Icons.description_outlined, size: 18), label: const Text('剧本大纲'))),
                  const SizedBox(width: 8),
                  Expanded(child: FilledButton.icon(onPressed: () => widget.onJump(2), icon: const Icon(Icons.movie_filter_outlined, size: 18), label: const Text('分镜选片'))),
                ]),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [
                  const Icon(Icons.tune_rounded, size: 18, color: AppColors.accent),
                  const SizedBox(width: 6),
                  const Text('当前生效方案', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                  const Spacer(),
                  TextButton(
                    onPressed: () => context.push('/p/${widget.pid}/plan'),
                    style: TextButton.styleFrom(visualDensity: VisualDensity.compact, padding: const EdgeInsets.symmetric(horizontal: 8)),
                    child: const Text('编辑方案 →', style: TextStyle(fontSize: 12.5)),
                  ),
                ]),
                const SizedBox(height: 10),
                if (plan.isEmpty)
                  const Text('尚未保存创作方案（plan/effective 为空）', style: TextStyle(fontSize: 12.5, color: AppColors.muted))
                else
                  ...plan.entries.where((e) => e.value != null && '${e.value}'.trim().isNotEmpty).take(10).map((e) => Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            SizedBox(width: 92, child: Text(_planLabel(e.key), style: const TextStyle(fontSize: 12, color: AppColors.muted))),
                            Expanded(child: Text('${e.value is Map ? '已配置（${(e.value as Map).length} 项）' : e.value}', style: const TextStyle(fontSize: 12.5, height: 1.45))),
                          ],
                        ),
                      )),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(AppColors.radiusNormal),
              onTap: () => context.push('/p/${widget.pid}/bible'),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: cardDecoration(),
                child: const Row(
                  children: [
                    Icon(Icons.auto_stories_rounded, color: AppColors.accent),
                    SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('故事档案 Bible', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                          SizedBox(height: 2),
                          Text('世界观 / 人物 / 场景 / 道具 / 伏笔编辑 · AI 提取 · 一致性检查 · 影响分析 · 交接单', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
                        ],
                      ),
                    ),
                    Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(AppColors.radiusNormal),
              onTap: () => context.push('/p/${widget.pid}/team'),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: cardDecoration(),
                child: const Row(
                  children: [
                    Icon(Icons.groups_rounded, color: AppColors.accent),
                    SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('项目分工', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                          SizedBox(height: 2),
                          Text('派单 / 提交成果 / 验收返修 / 附件与清单导入导出', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
                        ],
                      ),
                    ),
                    Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: cardDecoration(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Row(children: [
                  Icon(Icons.link_rounded, size: 18, color: AppColors.accent),
                  SizedBox(width: 6),
                  Text('衔接与转场（只读）', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
                ]),
                const SizedBox(height: 10),
                if (_trLoading)
                  const SkeletonBox(height: 36)
                else if (trItems.isEmpty)
                  const Text('暂无转场设置（桌面端「衔接与分工」可配置，默认硬切）', style: TextStyle(fontSize: 12.5, color: AppColors.muted))
                else
                  ...trItems.take(6).map((t) => Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Row(children: [
                          Container(padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2), decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(6)), child: Text(asStr(t['type'] ?? t['kind'] ?? 'cut'), style: const TextStyle(fontSize: 10.5, color: AppColors.accent))),
                          const SizedBox(width: 8),
                          Expanded(child: Text(asStr(t['from_title'] ?? t['from'] ?? t['from_segment'] ?? t['from_id'] ?? '') + ' → ' + asStr(t['to_title'] ?? t['to'] ?? t['to_segment'] ?? t['to_id'] ?? t['to_next'] ?? ''), style: const TextStyle(fontSize: 12), overflow: TextOverflow.ellipsis)),
                          if (asStr(t['note']).isNotEmpty) Text(asStr(t['note']), style: const TextStyle(fontSize: 11, color: AppColors.muted), overflow: TextOverflow.ellipsis),
                        ]),
                      )),
              ],
            ),
          ),
        ],
      ),
    );
  }

  String _planLabel(String k) {
    const m = {
      'workType': '作品类型',
      'format': '画幅格式',
      'aspect': '画面比例',
      'aspects': '可选比例',
      'videoModel': '视频模型',
      'promptModel': '提示词模型',
      'styleNote': '画风说明',
      'aesthetic': '美学风格',
      'action': '动作强度',
      'seam': '衔接方式',
      'promptStyle': '提示词风格',
      'language': '语言',
      'region': '地区',
    };
    return m[k] ?? k;
  }

  List<Map<String, dynamic>> _transitionList(dynamic raw) {
    if (raw is List) return asMapList(raw);
    final m = asMap(raw);
    for (final k in ['items', 'transitions', 'list', 'data']) {
      if (m[k] is List) return asMapList(m[k]);
    }
    // 兼容 map 形态：{from_id: {...}}
    final out = <Map<String, dynamic>>[];
    m.forEach((k, v) {
      if (v is Map) {
        final mm = asMap(v);
        mm.putIfAbsent('from_id', () => k);
        out.add(mm);
      }
    });
    return out;
  }
}
