import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/services.dart';
import 'package:flutter_markdown/flutter_markdown.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/app_state.dart';
import '../../app/theme.dart';
import '../../core/models/models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/sse.dart';
import '../shared/widgets.dart';
import '../studio/media_pick.dart';
import '../studio/studio_state.dart';
import 'conversations_page.dart';

class _Bubble {
  String id;
  String role; // user / assistant / info / task
  String content;
  String reasoning;
  String error = '';
  String taskId;
  bool streaming;
  bool reasoningOpen = false;
  bool local;

  _Bubble({
    this.id = '',
    required this.role,
    this.content = '',
    this.reasoning = '',
    this.error = '',
    this.taskId = '',
    this.streaming = false,
    this.local = false,
  });
}

class AssistantPage extends ConsumerStatefulWidget {
  const AssistantPage({super.key});

  @override
  ConsumerState<AssistantPage> createState() => _AssistantPageState();
}

class _AssistantPageState extends ConsumerState<AssistantPage> {
  final _inputCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  List<ProjectItem> _projects = [];
  String _projectId = '';
  String _projectName = '';
  List<_Bubble> _bubbles = [];
  String _convId = '';
  ExpertItem? _expert;
  KbBase? _kb;
  bool _webSearch = false;
  final List<String> _images = [];
  String _quote = '';
  List<String> _suggestions = [];
  StreamSubscription<SseEvent>? _sub;
  bool _streaming = false;
  bool _booting = true;
  bool _loadingMsgs = false;
  String _err = '';

  @override
  void initState() {
    super.initState();
    _boot();
  }

  @override
  void dispose() {
    _sub?.cancel();
    _inputCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _boot() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    try {
      final list = await api.projects();
      if (!mounted) return;
      String pid = ref.read(studioPrefsProvider).projectId;
      if (list.isEmpty) {
        setState(() {
          _projects = list;
          _booting = false;
          _err = '还没有项目：请先到「项目」Tab 新建项目，助手对话按项目归属保存。';
        });
        return;
      }
      if (pid.isEmpty || !list.any((p) => p.id == pid)) pid = list.first.id;
      final p = list.firstWhere((e) => e.id == pid);
      setState(() {
        _projects = list;
        _projectId = pid;
        _projectName = p.name;
        _booting = false;
        _err = '';
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _booting = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  void _toast(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(_scrollCtrl.position.maxScrollExtent + 120, duration: const Duration(milliseconds: 140), curve: Curves.easeOut);
      }
    });
  }

  Future<void> _pickProject() async {
    if (_streaming) return;
    if (_projects.isEmpty) {
      await _boot();
      if (_projects.isEmpty) return;
    }
    final picked = await showAppSheet<String>(
      context,
      title: '选择归属项目',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: _projects
            .map((p) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(_projectId == p.id ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
                  title: Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text('${p.type} · 分镜 ${p.shotCount}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                  onTap: () => Navigator.of(context).pop(p.id),
                ))
            .toList(),
      ),
    );
    if (picked == null || !mounted) return;
    final p = _projects.firstWhere((e) => e.id == picked);
    setState(() {
      _projectId = picked;
      _projectName = p.name;
      _convId = '';
      _bubbles = [];
      _suggestions = [];
    });
  }

  Future<void> _openConversations() async {
    if (_projectId.isEmpty) {
      _toast('请先选择归属项目');
      return;
    }
    if (_streaming) {
      _toast('正在生成中，请先停止');
      return;
    }
    final cid = await Navigator.of(context).push<String>(MaterialPageRoute<String>(builder: (_) => ConversationsPage(projectId: _projectId, currentCid: _convId)));
    if (cid == null || !mounted) return;
    await _loadConversation(cid);
  }

  Future<void> _loadConversation(String cid) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() {
      _convId = cid;
      _loadingMsgs = true;
      _bubbles = [];
      _suggestions = [];
    });
    try {
      final msgs = await api.chatMessages(cid);
      if (!mounted) return;
      setState(() {
        _bubbles = msgs.map((m) {
          if (m.isTask) {
            return _Bubble(id: m.id, role: 'task', content: m.content, taskId: asStr(m.meta['task_id']));
          }
          return _Bubble(
            id: m.id,
            role: m.isUser ? 'user' : 'assistant',
            content: m.content,
            reasoning: asStr(m.meta['reasoning'] ?? m.meta['reasoning_text'] ?? m.meta['thinking']),
          );
        }).toList();
        _loadingMsgs = false;
      });
      _loadSuggestions(cid);
      _scrollToBottom();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadingMsgs = false;
        _err = e is ApiException ? e.message : e.toString();
      });
    }
  }

  Future<void> _loadSuggestions(String cid) async {
    if (cid.isEmpty) return;
    try {
      final api = ref.read(apiProvider)!;
      final msgs = await api.chatMessages(cid);
      String lastAid = '';
      for (final m in msgs.reversed) {
        if (m.role == 'assistant' && m.id.isNotEmpty) {
          lastAid = m.id;
          break;
        }
      }
      final r = await api.chatSuggest(conversationId: cid, messageId: lastAid);
      final sug = (r['suggestions'] is List ? (r['suggestions'] as List) : const []).map((e) => e.toString()).where((e) => e.trim().isNotEmpty).toList();
      if (mounted) setState(() => _suggestions = sug.take(4).toList());
    } catch (_) {}
  }

  Future<void> _openExperts() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    List<ExpertItem> list;
    try {
      final raw = await api.experts();
      list = raw.map(ExpertItem.fromJson).toList();
    } catch (e) {
      _toast('读取专家失败：${e is ApiException ? e.message : e}');
      return;
    }
    if (!mounted) return;
    final picked = await showAppSheet<Object>(
      context,
      title: '选择专家（挂载到本次对话）',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(_expert == null ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
            title: const Text('不使用专家（通用助手）'),
            onTap: () => Navigator.of(context).pop('__none__'),
          ),
          ...list.map((e) => ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Container(
                  width: 34,
                  height: 34,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: AppColors.primary.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(10)),
                  child: Text(e.avatar.isEmpty ? (e.name.isEmpty ? '专' : e.name.characters.first) : e.avatar, style: const TextStyle(fontSize: 17)),
                ),
                title: Text(e.name.isEmpty ? e.id : e.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                subtitle: Text('${e.descr}${e.skills > 0 ? ' · ${e.skills} 个技能' : ''}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                trailing: e.skills > 0
                    ? IconButton(
                        tooltip: '查看技能',
                        icon: const Icon(Icons.extension_outlined, size: 18, color: AppColors.muted),
                        onPressed: () async {
                          try {
                            final sk = await api.expertSkills(e.id);
                            if (!mounted) return;
                            await showAppSheet<void>(
                              context,
                              title: '${e.name} · 技能（只读）',
                              child: sk.isEmpty
                                  ? const Text('该专家暂未挂载技能', style: TextStyle(color: AppColors.muted))
                                  : Column(
                                      mainAxisSize: MainAxisSize.min,
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: sk.map((s) => Padding(
                                            padding: const EdgeInsets.only(bottom: 6),
                                            child: Text('· ${asStr(s['name_cn'] ?? s['name'] ?? s['slug'] ?? s['id'])}：${asStr(s['brief_cn'] ?? s['descr'])}', style: const TextStyle(fontSize: 12.5, height: 1.45)),
                                          )).toList(),
                                    ),
                            );
                          } catch (err) {
                            _toast('读取技能失败');
                          }
                        },
                      )
                    : null,
                onTap: () => Navigator.of(context).pop(e),
              )),
          const Divider(),
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.library_books_outlined, color: AppColors.accent),
            title: const Text('浏览全部技能（只读）'),
            onTap: () async {
              try {
                final ks = await api.skillsList();
                if (!mounted) return;
                await showAppSheet<void>(
                  context,
                  title: '技能库（只读 · 编辑/新建在桌面端 P4）',
                  child: ks.isEmpty
                      ? const Text('暂无技能', style: TextStyle(color: AppColors.muted))
                      : Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: ks.take(100).map((s) => Padding(
                                padding: const EdgeInsets.only(bottom: 6),
                                child: Text('· ${asStr(s['name_cn'] ?? s['name'] ?? s['slug'] ?? s['id'])}：${asStr(s['brief_cn'] ?? s['descr'])}', style: const TextStyle(fontSize: 12.5, height: 1.45)),
                              )).toList(),
                        ),
                );
              } catch (err) {
                _toast('读取技能库失败');
              }
            },
          ),
        ],
      ),
    );
    if (picked == null || !mounted) return;
    setState(() {
      if (picked == '__none__') {
        _expert = null;
      } else if (picked is ExpertItem) {
        _expert = picked;
      }
    });
  }

  Future<void> _openMore() async {
    final act = await showAppSheet<String>(
      context,
      title: '对话选项',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            leading: const Icon(Icons.menu_book_rounded, color: AppColors.accent),
            title: Text(_kb == null ? '挂载知识库：未挂载' : '挂载知识库：${_kb!.name}'),
            subtitle: const Text('选择会话回答可参考的项目库 / 知识库', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
            onTap: () => Navigator.pop(context, 'kb'),
          ),
          ListTile(
            leading: Icon(_webSearch ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: _webSearch ? AppColors.ok : AppColors.muted),
            title: const Text('联网搜索'),
            subtitle: const Text('开启后助手可先联网搜索再回答（需桌面端配置搜索引擎）', style: TextStyle(fontSize: 11.5, color: AppColors.muted)),
            onTap: () {
              setState(() => _webSearch = !_webSearch);
              Navigator.pop(context);
              _toast(_webSearch ? '已开启联网搜索' : '已关闭联网搜索');
            },
          ),
          ListTile(
            leading: const Icon(Icons.add_comment_outlined, color: AppColors.accent),
            title: const Text('新开会话'),
            onTap: () => Navigator.pop(context, 'new'),
          ),
        ],
      ),
    );
    if (act == 'kb' && mounted) await _pickKb();
    if (act == 'new' && mounted && !_streaming) {
      setState(() {
        _convId = '';
          _bubbles = [];
        _suggestions = [];
      });
    }
  }

  Future<void> _pickKb() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    List<KbBase> list;
    try {
      final raw = await api.kbList();
      list = raw.map(KbBase.fromJson).toList();
    } catch (e) {
      _toast('读取知识库失败：${e is ApiException ? e.message : e}');
      return;
    }
    if (!mounted) return;
    final act = await showAppSheet<Object>(
      context,
      title: '挂载知识库',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: Icon(_kb == null ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
            title: const Text('不挂载知识库'),
            onTap: () => Navigator.of(context).pop('__none__'),
          ),
          ...list.map((k) => ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Icon(_kb?.id == k.id ? Icons.radio_button_checked_rounded : Icons.radio_button_unchecked_rounded, color: AppColors.accent),
                title: Text(k.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text('${k.docs} 篇文档${k.projectId.isNotEmpty ? ' · 已绑定项目' : ''}', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                onTap: () => Navigator.of(context).pop(k),
              )),
          if (list.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Text('还没有知识库，可点下方去新建 / 上传文档', style: TextStyle(fontSize: 12, color: AppColors.muted))),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: () {
              Navigator.of(context).pop('__manage__');
            },
            icon: const Icon(Icons.library_books_outlined, size: 17),
            label: const Text('管理 / 新建知识库'),
          ),
        ],
      ),
    );
    if (!mounted || act == null) return;
    if (act == '__none__') {
      setState(() => _kb = null);
    } else if (act == '__manage__') {
      context.push('/studio/kb');
    } else if (act is KbBase) {
      setState(() => _kb = act);
    }
  }

  Future<void> _addContext() async {
    final act = await showAppSheet<String>(
      context,
      title: '添加上下文',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.photo_camera_outlined, color: AppColors.accent), title: const Text('拍照'), onTap: () => Navigator.pop(context, 'camera')),
          ListTile(leading: const Icon(Icons.photo_library_outlined, color: AppColors.accent), title: const Text('相册多选图片（压缩到 ≤1536px）'), onTap: () => Navigator.pop(context, 'gallery')),
          ListTile(leading: const Icon(Icons.collections_bookmark_outlined, color: AppColors.accent), title: const Text('从素材库选图'), onTap: () => Navigator.pop(context, 'assets')),
          ListTile(leading: const Icon(Icons.description_outlined, color: AppColors.accent), title: const Text('引用项目剧本片段'), onTap: () => Navigator.pop(context, 'script')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    try {
      if (act == 'camera') {
        final f = await pickImageCamera();
        if (f == null) return;
        final compressed = await _compress(f);
        if (compressed != null && mounted) setState(() => _images.add(compressed));
      } else if (act == 'gallery') {
        final files = await pickImagesFromGallery(limit: 4);
        for (final f in files) {
          final c = await _compress(f);
          if (c != null && mounted) setState(() => _images.add(c));
        }
      } else if (act == 'assets') {
        final api = ref.read(apiProvider)!;
        final all = await api.assetsList(projectId: _projectId);
        final imgs = all.where((a) => a.isImage).toList();
        if (!mounted) return;
        final a = await showAppSheet<AssetItem>(
          context,
          title: '从素材库选图',
          child: imgs.isEmpty
              ? const Text('当前项目素材库暂无图片', style: TextStyle(color: AppColors.muted))
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  children: imgs.take(80).map((it) => ListTile(
                        contentPadding: EdgeInsets.zero,
                        leading: const Icon(Icons.image_rounded, color: AppColors.accent),
                        title: Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text(it.summary, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                        onTap: () => Navigator.of(context).pop(it),
                      )).toList(),
                ),
        );
        if (a != null && mounted) {
          final bytes = await api.getBytes('/api/media/asset/${a.id}');
          if (bytes.isNotEmpty && mounted) setState(() => _images.add(dataUrlFromBytes(bytes, a.name.isEmpty ? 'asset.png' : a.name)));
        }
      } else if (act == 'script') {
        final api = ref.read(apiProvider)!;
        final list = await api.scripts(_projectId);
        if (!mounted) return;
        final sid = await showAppSheet<String>(
          context,
          title: '选择要引用的剧本',
          child: list.isEmpty
              ? const Text('该项目还没有剧本', style: TextStyle(color: AppColors.muted))
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  children: list.map((s) => ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(s.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text('${s.content.length} 字', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                        onTap: () => Navigator.of(context).pop(s.id),
                      )).toList(),
                ),
        );
        if (sid == null || !mounted) return;
        final sc = await api.script(sid);
        setState(() {
          _quote = sc.content.trim().length > 6000 ? '${sc.title}\n${sc.content.substring(0, 6000)}…' : '${sc.title}\n${sc.content}';
        });
        _toast('已引用剧本到输入框上方（可取消）');
      }
    } catch (e) {
      _toast('添加失败：${e is ApiException ? e.message : e}');
    }
  }

  /// 把图片压到最长边 ≤1536px 再转 dataURL（先经系统压缩，再用 ImagePicker 的 maxWidth）
  Future<String?> _compress(PickedMedia p) async {
    try {
      return toDataUrl(p);
    } catch (_) {
      return null;
    }
  }

  Future<void> _send({String? overrideText, bool regenerate = false, String? fromMessageId}) async {
    if (_streaming) return;
    final perms = ref.read(permissionsProvider);
    if (!perms.canChat) {
      _toast('当前为查看者角色，仅可查看会话记录');
      return;
    }
    final api = ref.read(apiProvider);
    if (api == null) return;
    if (_projectId.isEmpty) {
      _toast('请先选择归属项目');
      return;
    }
    final text = (overrideText ?? _inputCtrl.text).trim();
    if (!regenerate && text.isEmpty && _images.isEmpty) return;
    setState(() {
      _streaming = true;
      _err = '';
      _suggestions = [];
    });
    try {
      var cid = _convId;
      if (cid.isEmpty) {
        final title = (text.isEmpty ? '图片对话' : text).replaceAll(RegExp(r'\s+'), ' ');
        final c = await api.createConversation(_projectId, title: title.length > 20 ? title.substring(0, 20) : title, kbId: '');
        cid = asStr(c['id']);
        _convId = cid;
      }
      if (cid.isEmpty) throw const ApiException(400, '创建会话失败');
      final imgs = List<String>.of(_images);
      final quote = _quote;
      if (!regenerate) {
        _bubbles.add(_Bubble(role: 'user', content: text, local: true));
      }
      final ph = _Bubble(role: 'assistant', streaming: true, local: true);
      _bubbles.add(ph);
      final phIdx = _bubbles.length - 1;
      _inputCtrl.clear();
      if (mounted) {
        setState(() {
          _images.clear();
          _quote = '';
        });
      }
      _scrollToBottom();
      final body = <String, dynamic>{
        'content': text,
        'conversation_id': cid,
        'project_id': _projectId,
        if (_expert != null) 'expert_id': _expert!.id,
        if (_kb != null) 'kb_id': _kb!.id,
        if (imgs.isNotEmpty) 'images': imgs,
        if (quote.isNotEmpty) 'quote': quote,
        'web_search': _webSearch,
        if (regenerate) 'regenerate': true,
        if (fromMessageId != null && fromMessageId.isNotEmpty) 'from_message_id': fromMessageId,
      };
      bool doneFired = false;
      _sub = api.chatStream(body).listen(
        (ev) {
          final j = ev.json;
          switch (ev.event) {
            case 'start':
              final nid = asStr(j['conversation_id']);
              if (nid.isNotEmpty) {
                _convId = nid;
                cid = nid;
              }
              break;
            case 'reasoning':
              if (phIdx < _bubbles.length) _bubbles[phIdx].reasoning += asStr(j['text']);
              _scrollToBottom();
              break;
            case 'delta':
              if (phIdx < _bubbles.length) _bubbles[phIdx].content += asStr(j['text']);
              _scrollToBottom();
              break;
            case 'info':
              final msg = asStr(j['message'] ?? j['text'] ?? j.toString());
              if (msg.trim().isNotEmpty) {
                _bubbles.add(_Bubble(role: 'info', content: msg.trim()));
              }
              _scrollToBottom();
              break;
            case 'error':
              if (phIdx < _bubbles.length) {
                _bubbles[phIdx].error = asStr(j['message'], '生成失败');
                _bubbles[phIdx].streaming = false;
              }
              break;
            case 'done':
              doneFired = true;
              _finishStream(phIdx, cid);
              break;
            default:
              // 未知/动态事件（图片/视频任务类）：兜底展示任务卡，不中断解析
              final rawText = asStr(j['message'] ?? j['text'] ?? j.toString());
              _bubbles.add(_Bubble(
                role: 'task',
                content: '已触发创作任务（${ev.event}）${rawText.isEmpty || rawText == '{}' ? '' : '：$rawText'}',
                taskId: asStr(j['task_id'] ?? j['id'] ?? j['tid']),
              ));
              _scrollToBottom();
              break;
          }
          if (mounted) setState(() {});
        },
        onError: (Object e) {
          if (phIdx < _bubbles.length) {
            _bubbles[phIdx].error = e is ApiException ? e.message : '连接中断，请重试';
            _bubbles[phIdx].streaming = false;
          }
          _streaming = false;
          _sub = null;
          if (mounted) setState(() {});
        },
        onDone: () {
          if (!doneFired) _finishStream(phIdx, cid);
        },
        cancelOnError: true,
      );
    } catch (e) {
      setState(() => _streaming = false);
      _toast('发送失败：${e is ApiException ? e.message : e}');
    }
  }

  Future<void> _finishStream(int phIdx, String cid) async {
    // 注意：不能在流回调里 await sub.cancel()（会等 onDone 返回而卡死），同步触发取消即可
    final sub = _sub;
    _sub = null;
    if (sub != null) {
      try {
        sub.cancel();
      } catch (_) {}
    }
    _streaming = false;
    if (phIdx < _bubbles.length) {
      _bubbles[phIdx].streaming = false;
      if (_bubbles[phIdx].content.trim().isEmpty && _bubbles[phIdx].error.isEmpty && _bubbles[phIdx].reasoning.trim().isEmpty) {
        _bubbles[phIdx].content = '（无返回内容）';
      }
    }
    if (mounted) setState(() {});
    // done 后拉服务端标准消息列表对齐（保留本地 info/task 卡片与流式错误态）
    try {
      final api = ref.read(apiProvider);
      if (api == null) return;
      final pendingError = phIdx < _bubbles.length ? _bubbles[phIdx].error : '';
      final msgs = await api.chatMessages(cid);
      if (!mounted || msgs.isEmpty) return;
      final locals = _bubbles.where((b) => b.role == 'info' || b.role == 'task').toList();
      final aligned = msgs.map((m) {
        if (m.isTask) return _Bubble(id: m.id, role: 'task', content: m.content, taskId: asStr(m.meta['task_id']));
        return _Bubble(
          id: m.id,
          role: m.isUser ? 'user' : 'assistant',
          content: m.content,
          reasoning: asStr(m.meta['reasoning'] ?? m.meta['reasoning_text'] ?? m.meta['thinking']),
        );
      }).toList();
      if (pendingError.isNotEmpty) {
        final aiIdx = aligned.lastIndexWhere((b) => b.role == 'assistant');
        if (aiIdx >= 0) {
          aligned[aiIdx].error = pendingError;
        } else {
          aligned.add(_Bubble(role: 'assistant', content: '', error: pendingError));
        }
      }
      setState(() {
        _bubbles = [...aligned, ...locals];
      });
      _scrollToBottom();
      await _loadSuggestions(cid);
    } catch (_) {}
  }

  void _stop() {
    if (!_streaming) return;
    _sub?.cancel();
    _sub = null;
    final last = _bubbles.isNotEmpty ? _bubbles.last : null;
    setState(() {
      _streaming = false;
      if (last != null && last.streaming) {
        last.streaming = false;
        if (last.content.trim().isNotEmpty) last.content += '\n\n_（已停止生成）_';
      }
    });
    _toast('已停止生成');
  }

  Future<void> _messageMenu(_Bubble b) async {
    if (b.role == 'info' || b.role == 'task') return;
    final perms = ref.read(permissionsProvider);
    final act = await showAppSheet<String>(
      context,
      title: '消息操作',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(leading: const Icon(Icons.copy_rounded, color: AppColors.accent), title: const Text('复制全文'), onTap: () => Navigator.pop(context, 'copy')),
          ListTile(leading: const Icon(Icons.format_quote_rounded, color: AppColors.accent), title: const Text('引用到输入框'), onTap: () => Navigator.pop(context, 'quote')),
          if (b.role == 'assistant' && perms.canChat)
            ListTile(leading: const Icon(Icons.refresh_rounded, color: AppColors.accent), title: const Text('从此条重新生成'), onTap: () => Navigator.pop(context, 'regen')),
          ListTile(leading: const Icon(Icons.save_alt_rounded, color: AppColors.accent), title: const Text('保存到知识库'), onTap: () => Navigator.pop(context, 'kb')),
          if (perms.canWrite || b.local)
            ListTile(leading: const Icon(Icons.delete_outline_rounded, color: AppColors.danger), title: const Text('删除该消息', style: TextStyle(color: AppColors.danger)), onTap: () => Navigator.pop(context, 'delete')),
        ],
      ),
    );
    if (act == null || !mounted) return;
    switch (act) {
      case 'copy':
        await Clipboard.setData(ClipboardData(text: b.content));
        _toast('已复制');
        break;
      case 'quote':
        setState(() {
          final c = b.content.trim();
          _quote = c.length > 1500 ? c.substring(0, 1500) : c;
        });
        break;
      case 'regen':
        await _regenerateFrom(b);
        break;
      case 'kb':
        await _saveToKb(b.content);
        break;
      case 'delete':
        final sure = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            backgroundColor: AppColors.card,
            title: const Text('删除消息'),
            content: const Text('删除这条消息？不可恢复。'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('取消')),
              FilledButton(style: FilledButton.styleFrom(backgroundColor: AppColors.danger), onPressed: () => Navigator.pop(ctx, true), child: const Text('删除')),
            ],
          ),
        );
        if (sure != true || !mounted) break;
        try {
          if (b.id.isNotEmpty) {
            await ref.read(apiProvider)!.deleteMessage(b.id);
          }
          setState(() => _bubbles.remove(b));
        } catch (e) {
          _toast('删除失败：${e is ApiException ? e.message : e}');
        }
        break;
    }
  }

  Future<void> _regenerateFrom(_Bubble assistantBubble) async {
    if (_streaming) return;
    final idx = _bubbles.indexOf(assistantBubble);
    // 找该条之前最近一条有服务端 id 的 user 消息
    for (var i = idx - 1; i >= 0; i--) {
      final b = _bubbles[i];
      if (b.role == 'user') {
        if (b.id.isNotEmpty) {
          await _send(overrideText: b.content, regenerate: true, fromMessageId: b.id);
        } else {
          await _send(overrideText: b.content);
        }
        return;
      }
    }
    _toast('找不到对应的用户消息');
  }

  Future<void> _saveToKb(String content) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    List<KbBase> list;
    try {
      list = (await api.kbList()).map(KbBase.fromJson).toList();
    } catch (e) {
      _toast('读取知识库失败');
      return;
    }
    if (!mounted) return;
    if (list.isEmpty) {
      _toast('还没有知识库，请先到 创作 → 知识库 新建');
      return;
    }
    final kid = await showAppSheet<String>(
      context,
      title: '保存到哪个知识库？',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: list
            .map((k) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.library_books_outlined, color: AppColors.accent),
                  title: Text(k.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text('${k.docs} 篇文档', style: const TextStyle(fontSize: 11.5, color: AppColors.muted)),
                  onTap: () => Navigator.of(context).pop(k.id),
                ))
            .toList(),
      ),
    );
    if (kid == null || !mounted) return;
    try {
      final title = content.trim().replaceAll(RegExp(r'\s+'), ' ');
      final r = await api.saveChatToKb({
        'kb_id': kid,
        'content': content,
        'name': title.length > 28 ? title.substring(0, 28) : (title.isEmpty ? '对话摘录' : title),
        'mode': 'new',
        'kind': 'chat',
      });
      _toast('已保存到知识库：${asStr(r['name'])}');
    } catch (e) {
      _toast('保存失败：${e is ApiException ? e.message : e}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = ref.watch(permissionsProvider);
    final media = ref.watch(mediaProvider);
    final canSend = perms.canChat && !_booting && _projectId.isNotEmpty;
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 4,
        title: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: _pickProject,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.folder_special_rounded, size: 18, color: AppColors.accent),
              const SizedBox(width: 5),
              Flexible(child: Text(_projectName.isEmpty ? '选择项目' : _projectName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700))),
              const Icon(Icons.expand_more_rounded, size: 18, color: AppColors.muted),
            ]),
          ),
        ),
        actions: [
          IconButton(tooltip: '会话列表', onPressed: _openConversations, icon: const Icon(Icons.forum_outlined)),
          TextButton.icon(
            onPressed: _openExperts,
            icon: const Icon(Icons.person_pin_circle_outlined, size: 18, color: AppColors.accent),
            label: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 74),
              child: Text(_expert?.name ?? '专家', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5)),
            ),
          ),
          IconButton(tooltip: '更多', onPressed: _openMore, icon: const Icon(Icons.more_horiz_rounded)),
        ],
      ),
      body: Column(
        children: [
          if (!perms.canChat)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.fromLTRB(14, 6, 14, 0),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(color: AppColors.warn.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.warn.withValues(alpha: 0.35))),
              child: const Row(children: [
                Icon(Icons.lock_outline_rounded, size: 15, color: AppColors.warn),
                SizedBox(width: 6),
                Expanded(child: Text('当前为查看者角色，仅可查看会话记录', style: TextStyle(fontSize: 12, color: AppColors.warn))),
              ]),
            ),
          Expanded(
            child: _booting
                ? ListView(padding: const EdgeInsets.all(16), children: const [SkeletonBox(height: 70, radius: 16), SizedBox(height: 10), SkeletonBox(height: 70, radius: 16), SizedBox(height: 10), SkeletonBox(height: 70, radius: 16)])
                : _err.isNotEmpty && _bubbles.isEmpty
                    ? ErrorRetry(message: _err, onRetry: _boot)
                    : _loadingMsgs
                        ? const Center(child: CircularProgressIndicator())
                        : _bubbles.isEmpty
                            ? ListView(
                                physics: const AlwaysScrollableScrollPhysics(),
                                padding: const EdgeInsets.fromLTRB(20, 40, 20, 20),
                                children: [
                                  Container(
                                    padding: const EdgeInsets.all(18),
                                    decoration: cardDecoration(radius: AppColors.radiusLarge),
                                    child: Column(children: [
                                      Container(width: 52, height: 52, decoration: BoxDecoration(gradient: AppColors.brandGradient, borderRadius: BorderRadius.circular(16)), alignment: Alignment.center, child: const Text('M', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: Colors.white))),
                                      const SizedBox(height: 12),
                                      const Text('AI 创作助手', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                      const SizedBox(height: 6),
                                      const Text('可聊剧本、分镜、提示词；支持挂载专家 / 知识库 / 联网搜索，也支持发图片。回复流式输出，长按气泡可复制、引用、重新生成或保存到知识库。', textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.55)),
                                    ]),
                                  ),
                                  const SizedBox(height: 14),
                                  Wrap(spacing: 8, runSpacing: 8, children: [
                                    for (final q in const ['帮我优化这一集的剧情节奏', '根据角色设定写一段分镜提示词', '把这段台词写得更口语化'])
                                      ActionChip(label: Text(q, style: const TextStyle(fontSize: 12)), onPressed: canSend ? () => _send(overrideText: q) : null),
                                  ]),
                                ],
                              )
                            : ListView.builder(
                                controller: _scrollCtrl,
                                padding: const EdgeInsets.fromLTRB(14, 10, 14, 16),
                                itemCount: _bubbles.length,
                                itemBuilder: (context, i) => _bubbleWidget(_bubbles[i], media),
                              ),
          ),
          if (_suggestions.isNotEmpty && !_streaming && perms.canChat)
            SizedBox(
              height: 42,
              child: ListView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                children: _suggestions
                    .map((s) => Padding(
                          padding: const EdgeInsets.only(right: 8),
                          child: ActionChip(
                            label: Text(s, style: const TextStyle(fontSize: 12)),
                            onPressed: () {
                              setState(() {
                                _inputCtrl.text = s;
                                _inputCtrl.selection = TextSelection.collapsed(offset: s.length);
                              });
                            },
                          ),
                        ))
                    .toList(),
              ),
            ),
          // 底部输入区
          Container(
            decoration: BoxDecoration(color: AppColors.surface, border: Border(top: BorderSide(color: AppColors.border))),
            child: SafeArea(
              top: false,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (_expert != null || _kb != null || _webSearch || _images.isNotEmpty || _quote.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Wrap(spacing: 6, runSpacing: 6, children: [
                            if (_expert != null)
                              InputChip(
                                avatar: const Icon(Icons.person_pin_circle_outlined, size: 16, color: AppColors.accent),
                                label: Text(_expert!.name, style: const TextStyle(fontSize: 11.5)),
                                onDeleted: () => setState(() => _expert = null),
                                visualDensity: VisualDensity.compact,
                              ),
                            if (_kb != null)
                              InputChip(
                                avatar: const Icon(Icons.menu_book_rounded, size: 15, color: AppColors.accent),
                                label: Text(_kb!.name, style: const TextStyle(fontSize: 11.5)),
                                onDeleted: () => setState(() => _kb = null),
                                visualDensity: VisualDensity.compact,
                              ),
                            if (_webSearch)
                              InputChip(
                                avatar: const Icon(Icons.public_rounded, size: 15, color: AppColors.ok),
                                label: const Text('联网搜索', style: TextStyle(fontSize: 11.5)),
                                onDeleted: () => setState(() => _webSearch = false),
                                visualDensity: VisualDensity.compact,
                              ),
                          ]),
                          if (_images.isNotEmpty)
                            SizedBox(
                              height: 58,
                              child: ListView.separated(
                                scrollDirection: Axis.horizontal,
                                padding: const EdgeInsets.only(top: 6),
                                itemCount: _images.length,
                                separatorBuilder: (_, __) => const SizedBox(width: 6),
                                itemBuilder: (context, i) {
                                  Uint8List? bytes;
                                  try {
                                    bytes = base64Decode(_images[i].split(',').last);
                                  } catch (_) {}
                                  return Stack(children: [
                                    ClipRRect(
                                      borderRadius: BorderRadius.circular(8),
                                      child: SizedBox(width: 54, height: 54, child: bytes != null ? Image.memory(bytes, fit: BoxFit.cover) : Container(color: AppColors.cardAlt, child: const Icon(Icons.image_rounded, color: AppColors.muted))),
                                    ),
                                    Positioned(
                                      right: 0,
                                      top: 0,
                                      child: GestureDetector(
                                        onTap: () => setState(() => _images.removeAt(i)),
                                        child: Container(padding: const EdgeInsets.all(1.5), decoration: const BoxDecoration(color: Colors.black54, shape: BoxShape.circle), child: const Icon(Icons.close_rounded, size: 13, color: Colors.white)),
                                      ),
                                    ),
                                  ]);
                                },
                              ),
                            ),
                          if (_quote.isNotEmpty)
                            Container(
                              margin: const EdgeInsets.only(top: 6),
                              padding: const EdgeInsets.fromLTRB(10, 6, 4, 6),
                              decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(9), border: Border.all(color: AppColors.border)),
                              child: Row(children: [
                                const Icon(Icons.format_quote_rounded, size: 15, color: AppColors.accent),
                                const SizedBox(width: 6),
                                Expanded(child: Text(_quote, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: AppColors.muted))),
                                IconButton(
                                  visualDensity: VisualDensity.compact,
                                  constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                                  onPressed: () => setState(() => _quote = ''),
                                  icon: const Icon(Icons.close_rounded, size: 16, color: AppColors.muted),
                                ),
                              ]),
                            ),
                        ],
                      ),
                    ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(6, 6, 8, 8),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        IconButton(
                          tooltip: '添加上下文',
                          onPressed: canSend && !_streaming ? _addContext : null,
                          icon: const Icon(Icons.add_circle_outline_rounded, size: 26),
                        ),
                        Expanded(
                          child: TextField(
                            controller: _inputCtrl,
                            enabled: canSend,
                            minLines: 1,
                            maxLines: 4,
                            textInputAction: TextInputAction.newline,
                            decoration: InputDecoration(
                              hintText: perms.canChat ? '给助手发消息…' : '查看者角色不可发送',
                              isDense: true,
                              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        SizedBox(
                          width: 46,
                          height: 46,
                          child: _streaming
                              ? FilledButton(
                                  onPressed: _stop,
                                  style: FilledButton.styleFrom(padding: EdgeInsets.zero, shape: const CircleBorder(), backgroundColor: AppColors.danger),
                                  child: const Icon(Icons.stop_rounded, size: 22),
                                )
                              : FilledButton(
                                  onPressed: canSend ? _send : null,
                                  style: FilledButton.styleFrom(padding: EdgeInsets.zero, shape: const CircleBorder()),
                                  child: const Icon(Icons.arrow_upward_rounded, size: 22),
                                ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _bubbleWidget(_Bubble b, dynamic media) {
    if (b.role == 'info') {
      return Align(
        alignment: Alignment.centerLeft,
        child: Container(
          margin: const EdgeInsets.only(bottom: 8, left: 4, right: 20),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(999), border: Border.all(color: AppColors.border)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.info_outline_rounded, size: 14, color: AppColors.muted),
            const SizedBox(width: 5),
            Flexible(child: Text(b.content, style: const TextStyle(fontSize: 11.5, color: AppColors.muted))),
          ]),
        ),
      );
    }
    if (b.role == 'task') {
      return Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: cardDecoration(radius: 14, borderColor: AppColors.accent.withValues(alpha: 0.4)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [
                const Icon(Icons.auto_awesome_rounded, size: 18, color: AppColors.accent),
                const SizedBox(width: 6),
                const Text('已触发创作任务', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
                const Spacer(),
                if (b.taskId.isNotEmpty)
                  Text(b.taskId, style: const TextStyle(fontSize: 10.5, color: AppColors.muted, fontFamily: 'monospace')),
              ]),
              if (b.content.trim().isNotEmpty) Padding(padding: const EdgeInsets.only(top: 5), child: Text(b.content, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.45))),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: () => context.push('/tasks'),
                icon: const Icon(Icons.task_alt_rounded, size: 16),
                label: const Text('查看任务', style: TextStyle(fontSize: 12.5)),
              ),
            ],
          ),
        ),
      );
    }
    final isUser = b.role == 'user';
    final maxW = MediaQuery.of(context).size.width * 0.82;
    final child = GestureDetector(
      onLongPress: () => _messageMenu(b),
      child: Container(
        margin: EdgeInsets.only(bottom: 10, left: isUser ? 36 : 0, right: isUser ? 0 : 24),
        padding: EdgeInsets.all(isUser ? 11 : 12),
        constraints: BoxConstraints(maxWidth: maxW),
        decoration: BoxDecoration(
          color: isUser ? AppColors.primary : AppColors.card,
          borderRadius: BorderRadius.circular(16),
          border: isUser ? null : Border.all(color: AppColors.border),
        ),
        child: isUser
            ? SelectableText(b.content, style: const TextStyle(fontSize: 13.5, height: 1.5, color: Colors.white))
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (b.reasoning.trim().isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Container(
                        decoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(10)),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            InkWell(
                              borderRadius: BorderRadius.circular(10),
                              onTap: () => setState(() => b.reasoningOpen = !b.reasoningOpen),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                child: Row(children: [
                                  Icon(b.streaming && !b.reasoningOpen ? Icons.psychology_rounded : Icons.psychology_outlined, size: 16, color: AppColors.accent),
                                  const SizedBox(width: 6),
                                  Text(b.streaming ? '正在思考…' : '思考过程', style: const TextStyle(fontSize: 12, color: AppColors.accent, fontWeight: FontWeight.w600)),
                                  const Spacer(),
                                  Icon(b.reasoningOpen ? Icons.expand_less_rounded : Icons.expand_more_rounded, size: 18, color: AppColors.muted),
                                ]),
                              ),
                            ),
                            if (b.reasoningOpen)
                              Padding(
                                padding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
                                child: Text(b.reasoning.trim(), style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.5)),
                              ),
                          ],
                        ),
                      ),
                    ),
                  if (b.content.trim().isNotEmpty)
                    MarkdownBody(
                      data: b.content,
                      selectable: true,
                      styleSheet: MarkdownStyleSheet(
                        p: const TextStyle(fontSize: 13.5, height: 1.6, color: AppColors.text),
                        code: const TextStyle(fontSize: 12, fontFamily: 'monospace', color: AppColors.accent),
                        codeblockDecoration: BoxDecoration(color: AppColors.cardAlt, borderRadius: BorderRadius.circular(8)),
                        blockquote: const TextStyle(fontSize: 13, color: AppColors.muted, height: 1.5),
                        listBullet: const TextStyle(fontSize: 13.5, height: 1.55, color: AppColors.text),
                      ),
                    )
                  else if (b.streaming)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 6),
                      child: Row(children: [
                        SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                        SizedBox(width: 8),
                        Text('生成中…', style: TextStyle(fontSize: 12, color: AppColors.muted)),
                      ]),
                    ),
                  if (b.error.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(color: AppColors.danger.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.danger.withValues(alpha: 0.4))),
                        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          const Icon(Icons.error_outline_rounded, size: 17, color: AppColors.danger),
                          const SizedBox(width: 6),
                          Expanded(child: Text(b.error, style: const TextStyle(fontSize: 12.5, color: Color(0xFFFFC2C7), height: 1.45))),
                          TextButton(
                            onPressed: _streaming ? null : () {
                              String lastUser = '';
                              for (final x in _bubbles.reversed) {
                                if (x.role == 'user' && x.content.trim().isNotEmpty) {
                                  lastUser = x.content;
                                  break;
                                }
                              }
                              if (lastUser.isNotEmpty) _send(overrideText: lastUser);
                            },
                            style: TextButton.styleFrom(visualDensity: VisualDensity.compact, padding: const EdgeInsets.symmetric(horizontal: 6)),
                            child: const Text('重试', style: TextStyle(fontSize: 12)),
                          ),
                        ]),
                      ),
                    ),
                ],
              ),
      ),
    );
    return Align(alignment: isUser ? Alignment.centerRight : Alignment.centerLeft, child: child);
  }
}
