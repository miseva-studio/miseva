/// 把后端返回的媒体地址统一归一到主站 origin：
/// - `http://127.0.0.1:6008/view?...`（ComfyUI）→ `<origin>/api/media/comfy-view?...`（手机绝不直连 6008）
/// - `/media/...`、相对路径 → `<origin>/media/...`
/// - 已是公网 http(s) 地址 → 原样
class MediaUrlResolver {
  final String origin;
  final String token;
  const MediaUrlResolver({required this.origin, this.token = ''});

  Map<String, String> get headers => token.isEmpty ? const <String, String>{} : {'Authorization': 'Bearer $token'};

  static bool _isLocalHost(String host) {
    final h = host.toLowerCase();
    return h == '127.0.0.1' || h == 'localhost' || h == '0.0.0.0' || h == '::1';
  }

  String resolve(String raw) {
    var s = raw.trim();
    if (s.isEmpty) return '';
    if (s.startsWith('data:') || s.startsWith('blob:')) return s;
    final uri = Uri.tryParse(s);
    if (uri != null && uri.hasScheme) {
      final scheme = uri.scheme.toLowerCase();
      if (scheme == 'http' || scheme == 'https') {
        if (_isLocalHost(uri.host)) {
          // 后端内部地址（ComfyUI 6008 / 本机 6006）一律改走主站代理
          if (uri.path.startsWith('/view') && uri.queryParameters.containsKey('filename')) {
            return comfyView(uri.queryParameters['filename'] ?? '', type: uri.queryParameters['type'] ?? 'output', subfolder: uri.queryParameters['subfolder'] ?? '');
          }
          if (uri.path.startsWith('/media/')) return '$origin${uri.path}${uri.hasQuery ? '?${uri.query}' : ''}';
          return '';
        }
        return s;
      }
      return '';
    }
    if (s.startsWith('/')) return '$origin$s';
    return '$origin/media/${s.replaceFirst(RegExp(r'^/+'), '')}';
  }

  String asset(String aid) => '$origin/api/media/asset/${Uri.encodeComponent(aid)}';

  String shotThumb(String sid, {String takeId = '', double t = 0}) {
    final q = <String, String>{};
    if (takeId.isNotEmpty) q['take_id'] = takeId;
    if (t > 0.01) q['t'] = t.toString();
    final qs = q.isEmpty ? '' : '?${q.entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value)}').join('&')}';
    return '$origin/api/media/shot-thumb/${Uri.encodeComponent(sid)}$qs';
  }

  String comfyView(String filename, {String type = 'output', String subfolder = ''}) {
    final q = <String, String>{'filename': filename, 'type': type};
    if (subfolder.isNotEmpty) q['subfolder'] = subfolder;
    return '$origin/api/media/comfy-view?${q.entries.map((e) => '${e.key}=${Uri.encodeQueryComponent(e.value)}').join('&')}';
  }
}
