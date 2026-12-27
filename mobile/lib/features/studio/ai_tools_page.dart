import 'package:flutter/services.dart';
import 'package:flutter_markdown/flutter_markdown.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import 'studio_state.dart';

class AiToolsPage extends ConsumerStatefulWidget {
  const AiToolsPage({super.key});

  @override
  ConsumerState<AiToolsPage> createState() => _AiToolsPageState();
}

class _AiToolsPageState extends ConsumerState<AiToolsPage> {
  final _polishCtrl = TextEditingController();
  final _polishName = TextEditingController();
  String _polishOut = '';
  bool _polishing = false;

  final _queryCtrl = TextEditingController();
  List<Map<String, dynamic>> _results = [];
  bool _searching = false;
  String _searchProvider = '';
  String _err = '';

  @override
  void dispose() {
    _polishCtrl.dispose();
    _polishName.dispose();
    _queryCtrl.dispose();
    super.dispose();
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Future<void> _polish() async {
    if (_polishing) return;
    final text = _polishCtrl.text.trim();
    if (text.isEmpty) {
      _toast('请先输入要润色的提示词 / 描述');
      return;
    }
    setState(() {
      _polishing = true;
      _err = '';
    });
    try {
      final r = await ref.read(apiProvider)!.skillsPolish(text, name: _polishName.text.trim().isEmpty ? '提示词' : _polishName.text.trim());
      if (!mounted) return;
      setState(() => _polishOut = asStr(r['text']));
      if (_polishOut.isEmpty) _toast('润色结果为空');
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (mounted) setState(() => _err = '润色失败：$msg');
    } finally {
      if (mounted) setState(() => _polishing = false);
    }
  }

  Future<void> _search() async {
    if (_searching) return;
    final q = _queryCtrl.text.trim();
    if (q.length < 2) {
      _toast('请提供搜索关键词（至少 2 个字）');
      return;
    }
    setState(() {
      _searching = true;
      _err = '';
    });
    try {
      final r = await ref.read(apiProvider)!.webSearch(q, count: 8);
      if (!mounted) return;
      setState(() {
        _results = asMapList(r['items']);
        _searchProvider = asStr(r['provider']);
      });
      if (_results.isEmpty) _toast('没有搜索到结果');
    } catch (e) {
      final msg = e is ApiException ? e.message : e.toString();
      if (mounted) setState(() => _err = '搜索失败：$msg');
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  Future<void> _openResult(Map<String, dynamic> item) async {
    final url = asStr(item['url']);
    if (url.isEmpty) {
      _toast('该结果没有链接');
      return;
    }
    showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (_) => const AlertDialog(backgroundColor: AppColors.card, content: Row(children: [SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)), SizedBox(width: 14), Text('正在抓取正文…')])),
    );
    try {
      final r = await ref.read(apiProvider)!.webSearchFetch(url);
      if (mounted) Navigator.of(context, rootNavigator: true).pop();
      if (!mounted) return;
      String text = asStr(r['text']);
      final title = asStr(r['title'], asStr(item['title'], '网页阅读'));
      if (text.trim().isEmpty) text = asStr(item['snippet'], '（网页正文为空）');
      await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => WebReadPage(title: title, text: text, url: asStr(r['url'], url))));
    } catch (e) {
      if (mounted) Navigator.of(context, rootNavigator: true).pop();
      _toast('抓取失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('AI 工具')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 36),
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: cardDecoration(radius: AppColors.radiusLarge),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Row(children: [Icon(Icons.auto_fix_high_rounded, color: AppColors.accent, size: 19), SizedBox(width: 6), Text('提示词润色', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800))]),
                const SizedBox(height: 8),
                TextField(controller: _polishName, decoration: const InputDecoration(labelText: '名称 / 用途（可选）', hintText: '例如：图片提示词 / 视频提示词')),
                const SizedBox(height: 8),
                TextField(controller: _polishCtrl, minLines: 3, maxLines: 7, decoration: const InputDecoration(hintText: '输入一句想法或简短提示词，AI 润色成完整可用的提示词…')),
                const SizedBox(height: 10),
                FilledButton.icon(
                  onPressed: _polishing ? null : _polish,
                  icon: _polishing ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.auto_awesome_rounded, size: 18),
                  label: Text(_polishing ? '润色中…' : 'AI 润色'),
                ),
                if (_polishOut.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(11),
                    decoration: cardDecoration(),
                    child: SelectableText(_polishOut, style: const TextStyle(fontSize: 12.5, height: 1.55)),
                  ),
                  const SizedBox(height: 8),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    OutlinedButton.icon(onPressed: () => _copy(_polishOut), icon: const Icon(Icons.copy_rounded, size: 17), label: const Text('复制')),
                    OutlinedButton.icon(
                      onPressed: () {
                        ref.read(studioPrefsProvider.notifier).seedPrompt(_polishOut);
                        context.push('/studio/image');
                      },
                      icon: const Icon(Icons.image_rounded, size: 17),
                      label: const Text('用于图片生成'),
                    ),
                    OutlinedButton.icon(
                      onPressed: () {
                        ref.read(studioPrefsProvider.notifier).seedPrompt(_polishOut);
                        context.push('/studio/video');
                      },
                      icon: const Icon(Icons.movie_creation_outlined, size: 17),
                      label: const Text('用于视频生成'),
                    ),
                  ]),
                ],
              ],
            ),
          ),
          if (_err.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_err, style: const TextStyle(fontSize: 12.5, color: AppColors.danger, height: 1.45))),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: cardDecoration(radius: AppColors.radiusLarge),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Row(children: [Icon(Icons.travel_explore_rounded, color: AppColors.accent, size: 19), SizedBox(width: 6), Text('网页搜索（原生阅读）', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800))]),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: TextField(controller: _queryCtrl, textInputAction: TextInputAction.search, onSubmitted: (_) => _search(), decoration: const InputDecoration(hintText: '输入关键词搜索网页（至少 2 个字）'))),
                  const SizedBox(width: 8),
                  SizedBox(
                    height: 46,
                    child: FilledButton(
                      onPressed: _searching ? null : _search,
                      style: FilledButton.styleFrom(minimumSize: const Size(64, 46), padding: const EdgeInsets.symmetric(horizontal: 14)),
                      child: _searching ? const SizedBox(width: 17, height: 17, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Text('搜索'),
                    ),
                  ),
                ]),
                const SizedBox(height: 6),
                const Text('搜索结果点击后用原生 Markdown 阅读页打开正文（不使用 WebView）；搜索引擎在桌面端「设置 → 联网搜索」配置。', style: TextStyle(fontSize: 11.5, color: AppColors.muted, height: 1.5)),
                if (_searchProvider.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text('当前引擎：$_searchProvider', style: const TextStyle(fontSize: 11, color: AppColors.muted))),
                if (_results.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  ..._results.map((it) => Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Material(
                          color: Colors.transparent,
                          child: InkWell(
                            borderRadius: BorderRadius.circular(12),
                            onTap: () => _openResult(it),
                            child: Container(
                              padding: const EdgeInsets.all(11),
                              decoration: cardDecoration(radius: 12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(asStr(it['title'], '（无标题）'), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, height: 1.35)),
                                  if (asStr(it['snippet']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(asStr(it['snippet']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.45))),
                                  const SizedBox(height: 5),
                                  Row(children: [
                                    const Icon(Icons.link_rounded, size: 13, color: AppColors.accent),
                                    const SizedBox(width: 4),
                                    Expanded(child: Text(asStr(it['url']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, color: AppColors.accent))),
                                  ]),
                                ],
                              ),
                            ),
                          ),
                        ),
                      )),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _copy(String text) async {
    await Clipboard.setData(ClipboardData(text: text));
    _toast('已复制');
  }
}

class WebReadPage extends StatelessWidget {
  final String title;
  final String text;
  final String url;
  const WebReadPage({super.key, required this.title, required this.text, required this.url});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(
            tooltip: '复制正文',
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: text));
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('正文已复制')));
              }
            },
            icon: const Icon(Icons.copy_rounded),
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 8),
            color: AppColors.cardAlt,
            child: Text(url, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, color: AppColors.muted)),
          ),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 36),
              child: MarkdownBody(
                data: text,
                selectable: true,
                styleSheet: MarkdownStyleSheet(
                  p: const TextStyle(fontSize: 14, height: 1.65, color: AppColors.text),
                  h1: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.text),
                  h2: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.text),
                  h3: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: AppColors.text),
                  listBullet: const TextStyle(fontSize: 14, height: 1.6, color: AppColors.text),
                  blockquote: const TextStyle(fontSize: 13.5, color: AppColors.muted, height: 1.55),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
