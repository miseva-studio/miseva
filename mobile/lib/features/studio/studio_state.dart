import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/models/models.dart';

/// 创作 Tab 的轻量选择状态：当前归属项目、从素材库「引用到创作」暂存的资产、AI 工具带入的提示词。
class StudioPrefs {
  final String projectId;
  final List<AssetItem> quotedAssets;
  final String promptSeed;

  const StudioPrefs({this.projectId = '', this.quotedAssets = const [], this.promptSeed = ''});

  StudioPrefs copyWith({String? projectId, List<AssetItem>? quotedAssets, String? promptSeed}) => StudioPrefs(
        projectId: projectId ?? this.projectId,
        quotedAssets: quotedAssets ?? this.quotedAssets,
        promptSeed: promptSeed ?? this.promptSeed,
      );
}

class StudioPrefsController extends Notifier<StudioPrefs> {
  @override
  StudioPrefs build() => const StudioPrefs();

  void setProject(String id) => state = state.copyWith(projectId: id);

  void quoteAssets(List<AssetItem> assets) => state = state.copyWith(quotedAssets: List.of(assets));

  List<AssetItem> takeQuoted() {
    final list = List<AssetItem>.of(state.quotedAssets);
    if (list.isNotEmpty) state = state.copyWith(quotedAssets: const []);
    return list;
  }

  void seedPrompt(String text) => state = state.copyWith(promptSeed: text);

  String takePromptSeed() {
    final p = state.promptSeed;
    if (p.isNotEmpty) state = state.copyWith(promptSeed: '');
    return p;
  }
}

final studioPrefsProvider = NotifierProvider<StudioPrefsController, StudioPrefs>(StudioPrefsController.new);
