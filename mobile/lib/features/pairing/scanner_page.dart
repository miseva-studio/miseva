import 'package:material_ui/material_ui.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../app/theme.dart';
import 'pairing_uri.dart';

/// 原生扫码页：取景框 + 闪光灯开关 + 相册识码兜底
class ScannerPage extends StatefulWidget {
  const ScannerPage({super.key});

  @override
  State<ScannerPage> createState() => _ScannerPageState();
}

class _ScannerPageState extends State<ScannerPage> {
  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [BarcodeFormat.qrCode],
  );
  bool _handled = false;
  bool _torch = false;
  String _hint = '';

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _onRaw(String? raw) {
    if (_handled || raw == null || raw.isEmpty) return;
    final uri = PairingUri.parse(raw);
    if (uri == null) {
      if (mounted) setState(() => _hint = '不是觅映配对二维码，请对准桌面端「手机连接」的二维码');
      return;
    }
    _handled = true;
    try {
      _controller.stop();
    } catch (_) {}
    if (mounted) Navigator.of(context).pop(uri);
  }

  Future<void> _pickFromGallery() async {
    try {
      final file = await ImagePicker().pickImage(source: ImageSource.gallery);
      if (file == null) return;
      final cap = await _controller.analyzeImage(file.path);
      final codes = cap?.barcodes ?? const <Barcode>[];
      for (final b in codes) {
        if (b.rawValue != null) {
          _onRaw(b.rawValue);
          if (_handled) return;
        }
      }
      if (mounted) setState(() => _hint = '相册图片里没有识别到配对二维码');
    } catch (e) {
      if (mounted) setState(() => _hint = '相册识码失败：$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        fit: StackFit.expand,
        children: [
          MobileScanner(
            controller: _controller,
            onDetect: (capture) {
              for (final b in capture.barcodes) {
                _onRaw(b.rawValue);
                if (_handled) break;
              }
            },
          ),
          // 取景框
          Center(
            child: Container(
              width: 264,
              height: 264,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(24),
                border: Border.all(color: AppColors.accent, width: 2.5),
                boxShadow: [BoxShadow(color: AppColors.accent.withValues(alpha: 0.25), blurRadius: 24, spreadRadius: 2)],
              ),
              alignment: Alignment.center,
              child: const Text('将二维码放入框内', style: TextStyle(color: Colors.white70, fontSize: 13)),
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Column(
                children: [
                  Row(
                    children: [
                      IconButton(
                        tooltip: '返回',
                        onPressed: () => Navigator.of(context).pop(),
                        icon: const Icon(Icons.close_rounded, color: Colors.white, size: 28),
                      ),
                      const Spacer(),
                      TextButton.icon(
                        onPressed: () async {
                          try {
                            await _controller.toggleTorch();
                            if (mounted) setState(() => _torch = !_torch);
                          } catch (_) {}
                        },
                        icon: Icon(_torch ? Icons.flash_on_rounded : Icons.flash_off_rounded, color: Colors.white),
                        label: Text(_torch ? '闪光灯 开' : '闪光灯 关', style: const TextStyle(color: Colors.white)),
                      ),
                      const SizedBox(width: 4),
                      TextButton.icon(
                        onPressed: _pickFromGallery,
                        icon: const Icon(Icons.photo_library_outlined, color: Colors.white),
                        label: const Text('相册识码', style: TextStyle(color: Colors.white)),
                      ),
                    ],
                  ),
                  const Spacer(),
                  if (_hint.isNotEmpty)
                    Container(
                      margin: const EdgeInsets.only(bottom: 16),
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.65), borderRadius: BorderRadius.circular(12)),
                      child: Text(_hint, style: const TextStyle(color: AppColors.warn, fontSize: 12.5)),
                    ),
                  const Text('打开桌面端 设置 → 手机连接 → 生成配对二维码', style: TextStyle(color: Colors.white70, fontSize: 12)),
                  const SizedBox(height: 18),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
