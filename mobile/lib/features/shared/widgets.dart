import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:just_audio/just_audio.dart';
import 'package:video_player/video_player.dart';

import '../../app/theme.dart';

/// 带鉴权 Header 的网络图片（漏带 Header 在 strict 模式会黑屏）
class AuthImage extends StatelessWidget {
  final String url;
  final Map<String, String> headers;
  final BoxFit fit;
  final double? width;
  final double? height;
  final double radius;

  const AuthImage({super.key, required this.url, this.headers = const {}, this.fit = BoxFit.cover, this.width, this.height, this.radius = 0});

  @override
  Widget build(BuildContext context) {
    final child = url.trim().isEmpty
        ? _placeholder()
        : CachedNetworkImage(
            imageUrl: url,
            httpHeaders: headers,
            fit: fit,
            width: width,
            height: height,
            fadeInDuration: const Duration(milliseconds: 120),
            placeholder: (_, __) => _placeholder(),
            errorWidget: (_, __, ___) => Container(
              color: AppColors.cardAlt,
              alignment: Alignment.center,
              child: const Icon(Icons.broken_image_outlined, color: AppColors.muted, size: 26),
            ),
          );
    if (radius > 0) {
      return ClipRRect(borderRadius: BorderRadius.circular(radius), child: child);
    }
    return child;
  }

  Widget _placeholder() => Container(
        width: width,
        height: height,
        color: AppColors.cardAlt,
        alignment: Alignment.center,
        child: const Icon(Icons.image_outlined, color: AppColors.muted, size: 26),
      );
}

/// 原生视频播放器：暂停 / 拖动进度条 / 全屏横屏 / 静音，支持 httpHeaders 与 HTTP Range 拖动
class VideoCard extends StatefulWidget {
  final String url;
  final Map<String, String> headers;
  final double? aspectRatio;
  final bool autoPlay;
  final bool showControls;
  final double radius;

  const VideoCard({
    super.key,
    required this.url,
    this.headers = const {},
    this.aspectRatio = 16 / 9,
    this.autoPlay = false,
    this.showControls = true,
    this.radius = 12,
  });

  @override
  State<VideoCard> createState() => _VideoCardState();
}

class _VideoCardState extends State<VideoCard> {
  VideoPlayerController? _ctrl;
  bool _init = false;
  String _err = '';
  bool _muted = false;

  @override
  void initState() {
    super.initState();
    _open();
  }

  Future<void> _open() async {
    final url = widget.url.trim();
    if (url.isEmpty) return;
    try {
      final c = VideoPlayerController.networkUrl(Uri.parse(url), httpHeaders: widget.headers);
      _ctrl = c;
      await c.initialize();
      await c.setLooping(false);
      if (widget.autoPlay) await c.play();
      if (mounted) {
        setState(() => _init = true);
        c.addListener(_tick);
      }
    } catch (e) {
      if (mounted) setState(() => _err = '视频加载失败');
    }
  }

  void _tick() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _ctrl?.removeListener(_tick);
    _ctrl?.dispose();
    super.dispose();
  }

  Future<void> _fullscreen() async {
    final c = _ctrl;
    if (c == null) return;
    await SystemChrome.setPreferredOrientations([DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]);
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    if (!mounted) return;
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => Scaffold(
        backgroundColor: Colors.black,
        body: Center(
          child: AspectRatio(
            aspectRatio: c.value.aspectRatio == 0 ? 16 / 9 : c.value.aspectRatio,
            child: Stack(
              alignment: Alignment.center,
              children: [
                VideoPlayer(c),
                Positioned(
                  right: 10,
                  top: 30,
                  child: IconButton(
                    icon: const Icon(Icons.fullscreen_exit_rounded, color: Colors.white, size: 30),
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ),
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 16,
                  child: _FullscreenControls(controller: c, url: widget.url, headers: widget.headers, muted: _muted),
                ),
              ],
            ),
          ),
        ),
      ),
    ));
    await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp, DeviceOrientation.portraitDown]);
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  }

  @override
  Widget build(BuildContext context) {
    final ar = (_ctrl != null && _ctrl!.value.isInitialized && _ctrl!.value.aspectRatio > 0) ? _ctrl!.value.aspectRatio : (widget.aspectRatio ?? 16 / 9);
    Widget body;
    if (_err.isNotEmpty) {
      body = Container(color: Colors.black87, alignment: Alignment.center, child: Text(_err, style: const TextStyle(color: AppColors.muted, fontSize: 12)));
    } else if (!_init || _ctrl == null) {
      body = Container(color: AppColors.cardAlt, alignment: Alignment.center, child: const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)));
    } else {
      final v = _ctrl!;
      final dur = v.value.duration.inMilliseconds;
      final pos = v.value.position.inMilliseconds.clamp(0, dur <= 0 ? 1 : dur);
      body = Stack(
        fit: StackFit.expand,
        children: [
          VideoPlayer(v),
          if (!v.value.isPlaying)
            Center(
              child: GestureDetector(
                onTap: () async {
                  await v.play();
                  setState(() {});
                },
                child: Container(
                  width: 52,
                  height: 52,
                  decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.55), shape: BoxShape.circle),
                  child: const Icon(Icons.play_arrow_rounded, color: Colors.white, size: 34),
                ),
              ),
            ),
          if (widget.showControls)
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Colors.transparent, Colors.black.withValues(alpha: 0.65)])),
                child: Row(
                  children: [
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                      icon: Icon(v.value.isPlaying ? Icons.pause_rounded : Icons.play_arrow_rounded, color: Colors.white, size: 24),
                      onPressed: () async {
                        if (v.value.isPlaying) {
                          await v.pause();
                        } else {
                          await v.play();
                        }
                        setState(() {});
                      },
                    ),
                    Expanded(
                      child: SliderTheme(
                        data: SliderTheme.of(context).copyWith(trackHeight: 2.5, thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6), overlayShape: const RoundSliderOverlayShape(overlayRadius: 12)),
                        child: Slider(
                          value: dur <= 0 ? 0 : (pos / dur).clamp(0.0, 1.0),
                          activeColor: AppColors.accent,
                          inactiveColor: Colors.white30,
                          onChanged: dur <= 0
                              ? null
                              : (x) async {
                                  await v.seekTo(Duration(milliseconds: (x * dur).round()));
                                  setState(() {});
                                },
                        ),
                      ),
                    ),
                    Text(
                      '${_fmt(v.value.position)} / ${_fmt(v.value.duration)}',
                      style: const TextStyle(color: Colors.white70, fontSize: 10),
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                      icon: Icon(_muted ? Icons.volume_off_rounded : Icons.volume_up_rounded, color: Colors.white, size: 20),
                      onPressed: () async {
                        final next = !_muted;
                        await v.setVolume(next ? 0 : 1);
                        setState(() => _muted = next);
                      },
                    ),
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                      icon: const Icon(Icons.fullscreen_rounded, color: Colors.white, size: 22),
                      onPressed: _fullscreen,
                    ),
                  ],
                ),
              ),
            ),
        ],
      );
    }
    final content = AspectRatio(aspectRatio: ar, child: body);
    if (widget.radius > 0) {
      return ClipRRect(borderRadius: BorderRadius.circular(widget.radius), child: content);
    }
    return content;
  }
}

String _fmt(Duration d) {
  final m = d.inMinutes.remainder(60).toString().padLeft(2, '0');
  final s = d.inSeconds.remainder(60).toString().padLeft(2, '0');
  return '$m:$s';
}

class _FullscreenControls extends StatefulWidget {
  final VideoPlayerController controller;
  final String url;
  final Map<String, String> headers;
  final bool muted;
  const _FullscreenControls({required this.controller, required this.url, required this.headers, required this.muted});

  @override
  State<_FullscreenControls> createState() => _FullscreenControlsState();
}

class _FullscreenControlsState extends State<_FullscreenControls> {
  bool _muted = false;
  bool _paused = false;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onTick);
  }

  void _onTick() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onTick);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final v = widget.controller;
    final dur = v.value.duration.inMilliseconds;
    final pos = v.value.position.inMilliseconds.clamp(0, dur <= 0 ? 1 : dur);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12),
      child: Row(children: [
        IconButton(
          icon: Icon((_paused || !v.value.isPlaying) ? Icons.play_arrow_rounded : Icons.pause_rounded, color: Colors.white, size: 30),
          onPressed: () async {
            if (v.value.isPlaying) {
              await v.pause();
            } else {
              await v.play();
            }
            setState(() => _paused = !v.value.isPlaying);
          },
        ),
        Expanded(child: Slider(value: dur <= 0 ? 0 : (pos / dur).clamp(0.0, 1.0), activeColor: AppColors.accent, onChanged: dur <= 0 ? null : (x) => v.seekTo(Duration(milliseconds: (x * dur).round())))),
        Text('${_fmt(v.value.position)} / ${_fmt(v.value.duration)}', style: const TextStyle(color: Colors.white70, fontSize: 11)),
        IconButton(
          icon: Icon(_muted ? Icons.volume_off_rounded : Icons.volume_up_rounded, color: Colors.white),
          onPressed: () async {
            final n = !_muted;
            await v.setVolume(n ? 0 : 1);
            setState(() => _muted = n);
          },
        ),
      ]),
    );
  }
}

class SkeletonBox extends StatelessWidget {
  final double height;
  final double? width;
  final double radius;
  const SkeletonBox({super.key, this.height = 16, this.width, this.radius = 10});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(color: AppColors.cardAlt.withValues(alpha: 0.75), borderRadius: BorderRadius.circular(radius)),
    );
  }
}

class ErrorRetry extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const ErrorRetry({super.key, required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.cloud_off_rounded, color: AppColors.muted, size: 42),
            const SizedBox(height: 10),
            Text(message, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.muted, fontSize: 13, height: 1.5)),
            const SizedBox(height: 14),
            FilledButton.tonal(onPressed: onRetry, child: const Text('重试')),
          ],
        ),
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String desc;
  final String? actionLabel;
  final VoidCallback? onAction;
  const EmptyState({super.key, this.icon = Icons.inbox_outlined, required this.title, this.desc = '', this.actionLabel, this.onAction});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(26),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 46, color: AppColors.muted.withValues(alpha: 0.8)),
            const SizedBox(height: 12),
            Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
            if (desc.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(desc, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.5))),
            if (actionLabel != null && onAction != null) Padding(padding: const EdgeInsets.only(top: 16), child: FilledButton(onPressed: onAction, child: Text(actionLabel!))),
          ],
        ),
      ),
    );
  }
}

/// 吸底主按钮（安全区上方）
class BottomPrimaryBar extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final Widget? leading;
  const BottomPrimaryBar({super.key, required this.label, required this.onPressed, this.loading = false, this.leading});

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
        child: Row(
          children: [
            if (leading != null) Padding(padding: const EdgeInsets.only(right: 8), child: leading!),
            Expanded(
              child: SizedBox(
                height: AppColors.buttonHeight,
                child: FilledButton(
                  onPressed: loading ? null : onPressed,
                  child: loading
                      ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : Text(label),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// 轻量音频播放器（带鉴权 Header，支持从指定秒数开始试听；素材库音频卡 / MV 试听）
class MiniAudioPlayer extends StatefulWidget {
  final String url;
  final Map<String, String> headers;
  final double startAt;
  final bool compact;
  const MiniAudioPlayer({super.key, required this.url, this.headers = const {}, this.startAt = 0, this.compact = true});

  @override
  State<MiniAudioPlayer> createState() => _MiniAudioPlayerState();
}

class _MiniAudioPlayerState extends State<MiniAudioPlayer> {
  AudioPlayer? _p;
  bool _loading = false;
  bool _playing = false;
  String _err = '';

  Future<void> _toggle() async {
    if (_loading) return;
    try {
      if (_p == null) {
        setState(() {
          _loading = true;
          _err = '';
        });
        final p = AudioPlayer();
        _p = p;
        await p.setUrl(widget.url, headers: widget.headers);
        if (widget.startAt > 0) {
          await p.seek(Duration(milliseconds: (widget.startAt * 1000).round()));
        }
        p.playerStateStream.listen((s) {
          if (!mounted) return;
          final playing = s.playing && s.processingState != ProcessingState.completed;
          if (playing != _playing) setState(() => _playing = playing);
        });
        p.processingStateStream.listen((s) {
          if (!mounted) return;
          if (s == ProcessingState.completed) {
            setState(() {
              _playing = false;
              _loading = false;
            });
          }
        });
      }
      final p = _p!;
      if (p.playing) {
        await p.pause();
      } else {
        await p.play();
      }
      if (mounted) setState(() => _loading = false);
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _err = '音频加载失败';
        });
      }
    }
  }

  @override
  void dispose() {
    _p?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: widget.compact ? MainAxisSize.min : MainAxisSize.max,
      children: [
        IconButton(
          tooltip: _playing ? '暂停' : '播放',
          constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
          onPressed: _toggle,
          icon: _loading
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
              : Icon(_playing ? Icons.pause_circle_filled_rounded : Icons.play_circle_fill_rounded, color: AppColors.accent, size: 30),
        ),
        if (!widget.compact)
          Expanded(
            child: Text(_err.isNotEmpty ? _err : (_playing ? '正在试听…' : '点按试听'), style: TextStyle(fontSize: 11.5, color: _err.isNotEmpty ? AppColors.danger : AppColors.muted)),
          ),
      ],
    );
  }
}

/// 全屏媒体查看：图片支持双指缩放 + 左右翻页；视频用原生播放器
class MediaGalleryPage extends StatefulWidget {
  final List<({String url, bool isVideo})> items;
  final int initialIndex;
  final Map<String, String> headers;
  const MediaGalleryPage({super.key, required this.items, this.initialIndex = 0, this.headers = const {}});

  @override
  State<MediaGalleryPage> createState() => _MediaGalleryPageState();
}

class _MediaGalleryPageState extends State<MediaGalleryPage> {
  late PageController _pc;
  late int _idx;

  @override
  void initState() {
    super.initState();
    _idx = widget.initialIndex;
    _pc = PageController(initialPage: _idx);
  }

  @override
  void dispose() {
    _pc.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text('${_idx + 1} / ${widget.items.length}', style: const TextStyle(color: Colors.white, fontSize: 15)),
      ),
      body: PageView.builder(
        controller: _pc,
        itemCount: widget.items.length,
        onPageChanged: (i) => setState(() => _idx = i),
        itemBuilder: (context, i) {
          final it = widget.items[i];
          if (it.isVideo) {
            return Center(child: VideoCard(url: it.url, headers: widget.headers, autoPlay: true, aspectRatio: 16 / 9));
          }
          return InteractiveViewer(
            minScale: 1,
            maxScale: 5,
            child: Center(
              child: CachedNetworkImage(
                imageUrl: it.url,
                httpHeaders: widget.headers,
                fit: BoxFit.contain,
                placeholder: (_, __) => const CircularProgressIndicator(color: Colors.white54),
                errorWidget: (_, __, ___) => const Icon(Icons.broken_image_outlined, color: Colors.white38, size: 46),
              ),
            ),
          );
        },
      ),
    );
  }
}
