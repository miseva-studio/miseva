import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/models/models.dart';

/// 视频生成时长选择器：统一限制 5～15 秒，并与所选工作流支持区间取交集；
/// 无交集时显示「请更换工作流」并禁用选择（不静默传非法值）。
class DurationSelector extends StatefulWidget {
  final DurationRange range;
  final int initial;
  final ValueChanged<int> onChanged;

  const DurationSelector({super.key, required this.range, this.initial = 10, required this.onChanged});

  @override
  State<DurationSelector> createState() => _DurationSelectorState();
}

class _DurationSelectorState extends State<DurationSelector> {
  late int _value;

  @override
  void initState() {
    super.initState();
    _value = widget.range.clampValue(widget.initial);
  }

  @override
  void didUpdateWidget(covariant DurationSelector oldWidget) {
    super.didUpdateWidget(oldWidget);
    final clamped = widget.range.clampValue(_value);
    if (clamped != _value) {
      _value = clamped;
    }
    if (widget.range.empty != oldWidget.range.empty || widget.range.min != oldWidget.range.min || widget.range.max != oldWidget.range.max) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) widget.onChanged(_value);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.range;
    if (r.empty) {
      return Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: AppColors.warn.withValues(alpha: 0.12),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: AppColors.warn.withValues(alpha: 0.4)),
        ),
        child: Row(
          children: [
            const Icon(Icons.warning_amber_rounded, color: AppColors.warn, size: 20),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                r.emptyHint,
                style: const TextStyle(fontSize: 12.5, color: AppColors.warn, height: 1.4),
              ),
            ),
          ],
        ),
      );
    }
    final divisions = (r.max - r.min) > 0 ? (r.max - r.min) : 1;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(
          children: [
            const Text('视频时长', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
            const Spacer(),
            Text('${_value}s', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.accent)),
          ],
        ),
        Slider(
          min: r.min.toDouble(),
          max: r.max > r.min ? r.max.toDouble() : (r.min + 1).toDouble(),
          divisions: r.max > r.min ? divisions : null,
          value: _value.clamp(r.min, r.max > r.min ? r.max : r.min + 1).toDouble(),
          label: '${_value}s',
          activeColor: AppColors.primary,
          onChanged: r.max > r.min
              ? (v) {
                  setState(() => _value = v.round());
                  widget.onChanged(_value);
                }
              : null,
        ),
        Text('可用范围 ${r.min}–${r.max} 秒（全局 5–15s 与工作流区间交集）', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
      ],
    );
  }
}
