/// 配对二维码 URI：`miseva://pair?u=<encodeURIComponent(origin)>&c=<pair_code>&n=<instance_name>`
class PairingUri {
  final String origin;
  final String code;
  final String instanceName;

  const PairingUri({required this.origin, required this.code, this.instanceName = ''});

  static bool isLocalHost(String h) {
    final x = h.toLowerCase();
    return x == '127.0.0.1' || x == 'localhost' || x == '::1' || x == '10.0.0.2';
  }

  /// 规范化实例地址：无协议默认 https；公网必须 https；仅本机回环允许 http（调试）。
  static String? normalizeOrigin(String raw) {
    var s = raw.trim();
    if (s.isEmpty) return null;
    if (!s.contains('://')) s = 'https://$s';
    final uri = Uri.tryParse(s);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) return null;
    final scheme = uri.scheme.toLowerCase();
    if (scheme != 'http' && scheme != 'https') return null;
    if (scheme == 'http' && !isLocalHost(uri.host)) return null;
    final port = uri.hasPort ? ':${uri.port}' : '';
    return '$scheme://${uri.host.toLowerCase()}$port';
  }

  static PairingUri? parse(String raw) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null) return null;
    if (uri.scheme.toLowerCase() != 'miseva') return null;
    if (uri.host.toLowerCase() != 'pair') return null;
    final q = uri.queryParameters;
    final origin = normalizeOrigin(q.containsKey('u') ? q['u']! : '');
    final code = (q.containsKey('c') ? q['c']! : '').trim();
    if (origin == null || code.isEmpty) return null;
    return PairingUri(origin: origin, code: code, instanceName: (q.containsKey('n') ? q['n']! : '').trim());
  }
}
