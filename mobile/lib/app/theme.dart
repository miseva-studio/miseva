import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// 主题模式（深色 / 浅色切换，默认品牌深色）
class ThemeModeController extends Notifier<ThemeMode> {
  @override
  ThemeMode build() => ThemeMode.dark;
  void set(ThemeMode m) => state = m;
  void toggle() => state = state == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark;
}

final themeModeProvider = NotifierProvider<ThemeModeController, ThemeMode>(ThemeModeController.new);

/// 觅映品牌色 Token（取自桌面端深色主题：深蓝黑底 + 青蓝 / 冰青强调色）
class AppColors {
  static const Color bg = Color(0xFF0A0E17);
  static const Color surface = Color(0xFF121826);
  static const Color card = Color(0xFF161C28);
  static const Color cardAlt = Color(0xFF1B2334);
  static const Color border = Color(0x296EA0FF);
  static const Color primary = Color(0xFF2F6BFF);
  static const Color accent = Color(0xFF7EE0FF);
  static const Color text = Color(0xFFE8EEFC);
  static const Color muted = Color(0xFF8FA3C8);
  static const Color ok = Color(0xFF3CDCAA);
  static const Color warn = Color(0xFFFFBE50);
  static const Color danger = Color(0xFFFF5A64);

  static const double radiusLarge = 20;
  static const double radiusNormal = 16;
  static const double radiusButton = 12;
  static const double buttonHeight = 50;
  static const double minTap = 44;

  static const LinearGradient brandGradient = LinearGradient(
    colors: [Color(0xFF2F6BFF), Color(0xFF7EE0FF)],
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
  );
}

class AppTheme {
  static ThemeData dark() => _build(Brightness.dark);
  static ThemeData light() => _build(Brightness.light);

  static ThemeData _build(Brightness brightness) {
    final isDark = brightness == Brightness.dark;
    final scheme = ColorScheme.fromSeed(seedColor: AppColors.primary, brightness: brightness).copyWith(
      primary: AppColors.primary,
      secondary: AppColors.accent,
      surface: isDark ? AppColors.bg : const Color(0xFFF5F7FC),
      onSurface: isDark ? AppColors.text : const Color(0xFF141A26),
      error: AppColors.danger,
    );
    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      scaffoldBackgroundColor: isDark ? AppColors.bg : const Color(0xFFF5F7FC),
      splashFactory: InkSparkle.splashFactory,
      appBarTheme: AppBarTheme(
        backgroundColor: isDark ? AppColors.bg : const Color(0xFFF5F7FC),
        foregroundColor: isDark ? AppColors.text : const Color(0xFF141A26),
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: isDark ? AppColors.text : const Color(0xFF141A26)),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: isDark ? AppColors.surface : Colors.white,
        indicatorColor: AppColors.primary.withValues(alpha: 0.18),
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(fontSize: 12, fontWeight: selected ? FontWeight.w700 : FontWeight.w500, color: selected ? AppColors.accent : AppColors.muted);
        }),
        iconTheme: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return IconThemeData(color: selected ? AppColors.accent : AppColors.muted);
        }),
        height: 68,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: isDark ? AppColors.card : Colors.white,
        hintStyle: const TextStyle(color: AppColors.muted),
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(AppColors.radiusButton), borderSide: const BorderSide(color: AppColors.border)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(AppColors.radiusButton), borderSide: const BorderSide(color: AppColors.border)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(AppColors.radiusButton), borderSide: const BorderSide(color: AppColors.primary, width: 1.5)),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(64, AppColors.buttonHeight),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppColors.radiusButton)),
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: isDark ? AppColors.cardAlt : const Color(0xFF1B2334),
        contentTextStyle: const TextStyle(color: AppColors.text),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      dividerTheme: const DividerThemeData(color: AppColors.border, thickness: 1, space: 1),
    );
  }
}

/// 通用卡片外观
BoxDecoration cardDecoration({Color? color, Color? borderColor, double radius = AppColors.radiusNormal}) => BoxDecoration(
      color: color ?? AppColors.card,
      borderRadius: BorderRadius.circular(radius),
      border: Border.all(color: borderColor ?? AppColors.border),
    );

/// 统一底部动作面板（带拖拽把手、下滑关闭）
Future<T?> showAppSheet<T>(BuildContext context, {required Widget child, String? title}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (ctx) {
      final bottom = MediaQuery.of(ctx).viewInsets.bottom;
      return Padding(
        padding: EdgeInsets.only(bottom: bottom),
        child: Container(
          decoration: const BoxDecoration(
            color: AppColors.card,
            borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
          ),
          child: Material(
            color: Colors.transparent,
            child: SafeArea(
              top: false,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const SizedBox(height: 10),
                  Container(width: 40, height: 4, decoration: BoxDecoration(color: AppColors.muted.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(2))),
                  if (title != null)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(18, 12, 18, 4),
                      child: Align(alignment: Alignment.centerLeft, child: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
                    ),
                  Flexible(child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 16), child: child)),
                ],
              ),
            ),
          ),
        ),
      );
    },
  );
}
