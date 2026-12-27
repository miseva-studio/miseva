import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/features/pairing/pairing_uri.dart';

void main() {
  test('解析合法配对 URI（含中文实例名）', () {
    const raw = 'miseva://pair?u=https%3A%2F%2Fu127.example.com%3A8443&c=mva_paircode123&n=%E8%A7%85%E6%98%A0';
    final p = PairingUri.parse(raw);
    expect(p, isNotNull);
    expect(p!.origin, 'https://u127.example.com:8443');
    expect(p.code, 'mva_paircode123');
    expect(p.instanceName, '觅映');
  });

  test('拒绝非法地址 / 缺少字段', () {
    expect(PairingUri.parse('https://evil.com/pair?u=x&c=y'), isNull, reason: '非 miseva scheme');
    expect(PairingUri.parse('miseva://other?u=https%3A%2F%2Fa.com&c=abc'), isNull, reason: 'host 不是 pair');
    expect(PairingUri.parse('miseva://pair?u=https%3A%2F%2Fa.com&c='), isNull, reason: '缺少配对码');
    expect(PairingUri.parse('miseva://pair?c=abc'), isNull, reason: '缺少实例地址');
    expect(PairingUri.parse('miseva://pair?u=http%3A%2F%2Fexample.com&c=abc'), isNull, reason: '公网 http 必须拒绝');
    expect(PairingUri.parse('miseva://pair?u=ftp%3A%2F%2Fexample.com&c=abc'), isNull, reason: '非 http(s) 协议');
    expect(PairingUri.parse('garbage'), isNull);
    expect(PairingUri.parse(''), isNull);
  });

  test('本机回环地址允许 http（调试）', () {
    final p = PairingUri.parse('miseva://pair?u=http%3A%2F%2F127.0.0.1%3A6006&c=abc');
    expect(p, isNotNull);
    expect(p!.origin, 'http://127.0.0.1:6006');
  });

  test('normalizeOrigin 规则', () {
    expect(PairingUri.normalizeOrigin('example.com'), 'https://example.com');
    expect(PairingUri.normalizeOrigin('https://example.com/'), 'https://example.com');
    expect(PairingUri.normalizeOrigin('  https://Example.COM:8443/path?x=1 '), 'https://example.com:8443');
    expect(PairingUri.normalizeOrigin('http://example.com'), isNull, reason: '公网必须 https');
    expect(PairingUri.normalizeOrigin('ftp://example.com'), isNull);
    expect(PairingUri.normalizeOrigin(''), isNull);
  });
}
