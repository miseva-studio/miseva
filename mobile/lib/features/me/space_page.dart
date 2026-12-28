import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/p4_api.dart';
import 'p4_common.dart';

/// 存储空间：系统盘/数据盘用量 + 目录占用 + 安全清理（服务端全量引用核算 → 预演清单 → 勾选 → 二次确认）。
class SpacePage extends ConsumerStatefulWidget {
  const SpacePage({super.key});

  @override
  ConsumerState<SpacePage> createState() => _SpacePageState();
}

class _SpacePageState extends ConsumerState<SpacePage> {
  Map<String, dynamic>? _status;
  Map<String, dynamic>? _scan;
  Map<String, dynamic>? _preview;
  bool _loading = true;
  bool _scanning = false;
  bool _cleaning = false;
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
      final res = await Future.wait([api.p4SpaceStatus(), api.p4SpaceScan().catchError((_) => <String, dynamic>{})]);
      if (!mounted) return;
      setState(() {
        _status = asMap(res[0]);
        _scan = asMap(res[1]);
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _err = p4Err(e);
          _loading = false;
        });
      }
    }
  }

  Future<void> _previewClean() async {
    final api = ref.read(apiProvider);
    final perms = ref.read(permissionsProvider);
    if (api == null) return;
    if (!perms.isOwner) {
      p4Toast(context, '仅机主可执行空间清理（当前角色：${perms.label}）');
      return;
    }
    setState(() => _scanning = true);
    try {
      final r = await api.p4SpaceScan(); // 只读预演：扫描可清理项（不删除任何文件）
      if (!mounted) return;
      setState(() {
        _preview = r;
        _scanning = false;
      });
      final cands = asMapList(r['candidates']);
      if (cands.isEmpty) {
        p4Toast(context, '没有可清理的文件');
        return;
      }
      final picked = <String>{for (final c in cands) asStr(c['rel'])}; // 默认全选
      var byKind = <String, bool>{'orphan': true, 'tmp': true, 'thumb': true};
      final ok = await showAppSheet<bool>(
        context,
        title: '可清理文件（预计释放 ${formatBytes(asInt(r['total_bytes']))}）',
        child: StatefulBuilder(builder: (ctx, setSheet) {
          final visible = cands.where((c) => byKind[asStr(c['kind'])] == true).toList();
          final total = visible.where((c) => picked.contains(asStr(c['rel']))).fold<int>(0, (s, c) => s + asInt(c['bytes']));
          return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Wrap(spacing: 8, children: [
              _kindChip(setSheet, byKind, 'orphan', '孤儿文件'),
              _kindChip(setSheet, byKind, 'tmp', '临时文件'),
              _kindChip(setSheet, byKind, 'thumb', '缩略图缓存'),
            ]),
            const SizedBox(height: 6),
            Row(children: [
              TextButton(
                onPressed: () => setSheet(() => picked.addAll(visible.map((c) => asStr(c['rel'])))),
                child: const Text('全选'),
              ),
              TextButton(onPressed: () => setSheet(() => picked.removeAll(visible.map((c) => asStr(c['rel'])))), child: const Text('清空勾选')),
              const Spacer(),
              Text('已选 ${picked.where((p) => visible.any((c) => asStr(c['rel']) == p)).length} / ${visible.length} · ${formatBytes(total)}', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
            ]),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 340),
              child: visible.isEmpty
                  ? const Padding(padding: EdgeInsets.all(20), child: Center(child: Text('该类别暂无可清理文件', style: TextStyle(color: AppColors.muted))))
                  : ListView(
                      shrinkWrap: true,
                      children: visible.map((c) {
                        final rel = asStr(c['rel']);
                        return CheckboxListTile(
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          value: picked.contains(rel),
                          onChanged: (v) => setSheet(() => v == true ? picked.add(rel) : picked.remove(rel)),
                          title: Text(rel, style: const TextStyle(fontSize: 12, fontFamily: 'monospace'), maxLines: 2, overflow: TextOverflow.ellipsis),
                          subtitle: Text('${asStr(c['kind'])} · ${formatBytes(asInt(c['bytes']))} · ${asStr(c['reason'])}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                        );
                      }).toList(),
                    ),
            ),
            const SizedBox(height: 10),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
              onPressed: picked.isEmpty ? null : () => Navigator.pop(ctx, true),
              icon: const Icon(Icons.delete_sweep_outlined, size: 18),
              label: const Text('下一步：确认清理'),
            ),
          ]);
        }),
      );
      if (ok != true) return;
      final chosen = picked.where((p) => cands.any((c) => asStr(c['rel']) == p)).toList();
      if (chosen.isEmpty) return;
      final ok2 = await p4Confirm(
        context,
        title: '确认清理',
        message: '将永久删除勾选的 ${chosen.length} 个文件（约 ${formatBytes(asInt(_preview?['total_bytes']))}）。\n服务端已按全库引用核算，被素材库 / 成片 / 资产卡 / 画布 / 分镜 / 剧本 / 项目引用的文件不会被删除。',
        confirmText: '确认清理',
        danger: true,
      );
      if (ok2 != true) return;
      setState(() => _cleaning = true);
      try {
        final res = await api.p4SpaceClean(items: chosen);
        p4Toast(context, '清理 ${asInt(res['removed'])} 个文件，释放 ${formatBytes(asInt(res['freed_bytes']))}');
        await _load();
      } catch (e) {
        p4Toast(context, '清理失败：${p4Err(e)}');
      } finally {
        if (mounted) setState(() => _cleaning = false);
      }
    } catch (e) {
      p4Toast(context, '扫描失败：${p4Err(e)}');
    } finally {
      if (mounted) setState(() => _scanning = false);
    }
  }

  Widget _kindChip(StateSetter setSheet, Map<String, bool> map, String k, String label) => FilterChip(
        label: Text(label, style: const TextStyle(fontSize: 12)),
        selected: map[k] == true,
        onSelected: (v) => setSheet(() => map[k] = v),
      );

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final st = _status ?? const <String, dynamic>{};
    final disk = asMap(st['disk']);
    final tops = asMapList(st['tops']);
    final sc = _scan ?? const <String, dynamic>{};
    final cands = asMapList(sc['candidates']);
    final totalDisk = asDouble(disk['total']);
    final usedDisk = asDouble(disk['used']);
    return Scaffold(
      appBar: AppBar(
        title: const Text('存储空间'),
        actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh_rounded))],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 40),
          children: [
            if (!perms.isOwner) const Padding(padding: EdgeInsets.only(bottom: 8), child: P4Banner('当前角色只读：空间清理（删除孤儿文件 / 缩略图缓存）仅机主可执行；扫描预览只读')),
            if (_err.isNotEmpty) P4ErrorBox(_err, onRetry: _load),
            if (_loading)
              const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
            else ...[
              P4SectionTitle('磁盘用量'),
              P4Card(children: [
                P4Kv('系统盘 / 数据盘', totalDisk > 0 ? '已用 ${formatBytes(usedDisk)} / 共 ${formatBytes(totalDisk)}（可用 ${formatBytes(asDouble(disk['free']))}）' : '未知'),
                if (totalDisk > 0) ...[
                  const SizedBox(height: 4),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: LinearProgressIndicator(value: (usedDisk / totalDisk).clamp(0.0, 1.0), minHeight: 8, backgroundColor: AppColors.bg),
                  ),
                ],
                const SizedBox(height: 6),
                P4Kv('数据目录', asStr(st['data_dir'], '-')),
                P4Kv('数据目录占用', formatBytes(asInt(st['total_bytes']))),
              ]),
              const SizedBox(height: 8),
              P4SectionTitle('目录占用明细'),
              P4Card(children: [
                if (tops.isEmpty) const Text('暂无数据', style: TextStyle(fontSize: 12.5, color: AppColors.muted)),
                ...tops.map((t) {
                  final b = asInt(t['bytes']);
                  final maxB = tops.map((e) => asInt(e['bytes'])).fold<int>(1, (a, c) => c > a ? c : a);
                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(child: Text(asStr(t['name'], '-'), style: const TextStyle(fontSize: 12.5, fontFamily: 'monospace'))),
                        Text(formatBytes(b), style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                      ]),
                      const SizedBox(height: 3),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(4),
                        child: LinearProgressIndicator(value: (b / maxB).clamp(0.0, 1.0), minHeight: 5, backgroundColor: AppColors.bg, color: AppColors.accent),
                      ),
                    ]),
                  );
                }),
              ]),
              const SizedBox(height: 8),
              P4SectionTitle('空间清理'),
              P4Card(children: [
                P4Kv('可清理项', '${cands.length} 个 · ${formatBytes(asInt(sc['total_bytes']))}'),
                P4Kv('分类', (asMap(sc['by_kind']).entries).map((e) => '${e.key}:${formatBytes(asInt(e.value))}').join(' · ')),
                const SizedBox(height: 8),
                P4Banner(
                  '清理前会先扫描并列清单（只读预演）。服务端按全库引用核算，素材库 / 采用成片 / 资产卡 / 画布 / 分镜 / 剧本 / 项目引用的文件一律保留，无法确定是否被引用的文件也保留不删。',
                  color: AppColors.accent,
                  icon: Icons.shield_outlined,
                ),
                const SizedBox(height: 10),
                FilledButton.icon(
                  onPressed: (perms.isOwner && !(_scanning || _cleaning)) ? _previewClean : null,
                  icon: (_scanning || _cleaning) ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.cleaning_services_outlined, size: 18),
                  label: Text(!perms.isOwner ? '仅机主可清理' : (_scanning ? '正在扫描…' : '扫描可清理文件')),
                ),
              ]),
            ],
          ],
        ),
      ),
    );
  }
}
