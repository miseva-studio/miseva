import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/core/discovery/discovery_client.dart';
import 'package:miseva_mobile/core/models/models.dart';

void main() {
  group('Discovery 跨语言 HMAC 验签一致性', () {
    test('Python 端固定标准向量（verify_key=HMAC(secret) 后的 hex 字符串再作 key）验签通过', () {
      const vk = '8c9b6ce38a63b8a1911bd231fea9f0f87811d7bc518b6d798c2c82a257dee980';
      expect(computeDiscoverySig(vk, 'instA', 'https://new.example', 1900000000),
          'a5da84ed365a0f67ea97bd4d043327d15079ec82f42addcc0152e7dbe7a32d6f');
      expect(computeDiscoverySig(vk, 'instA', 'https://new.example/', 1900000000),
          'a5da84ed365a0f67ea97bd4d043327d15079ec82f42addcc0152e7dbe7a32d6f', reason: '尾斜杠归一化后签名一致');
      final origin = verifyDiscoveryOrigin(
        {'instance_id': 'instA', 'origin': 'https://new.example/', 'ts': 1900000000, 'sig': 'a5da84ed365a0f67ea97bd4d043327d15079ec82f42addcc0152e7dbe7a32d6f'},
        instanceId: 'instA',
        verifyKey: vk,
        nowSec: 1900000100,
      );
      expect(origin, 'https://new.example');
    });

    test('拒绝跨实例地址簿、过期时间戳、http 非加密地址、内网地址与篡改 origin', () {
      final ts = DateTime.now().millisecondsSinceEpoch ~/ 1000;
      const vk = 'key123';
      final sig = computeDiscoverySig(vk, 'instA', 'https://new.example', ts);
      final base = {'instance_id': 'instA', 'origin': 'https://new.example', 'ts': ts, 'sig': sig};
      expect(verifyDiscoveryOrigin(base, instanceId: 'OTHER', verifyKey: vk), isNull);
      expect(verifyDiscoveryOrigin({...base, 'origin': 'https://evil.example'}, instanceId: 'instA', verifyKey: vk), isNull);
      expect(verifyDiscoveryOrigin({...base, 'ts': ts - 60 * 60 * 24 * 60}, instanceId: 'instA', verifyKey: vk), isNull);
      expect(verifyDiscoveryOrigin({...base, 'origin': 'http://new.example', 'sig': computeDiscoverySig(vk, 'instA', 'http://new.example', ts)}, instanceId: 'instA', verifyKey: vk), isNull);
      expect(verifyDiscoveryOrigin({...base, 'origin': 'https://192.168.1.5:8443', 'sig': computeDiscoverySig(vk, 'instA', 'https://192.168.1.5:8443', ts)}, instanceId: 'instA', verifyKey: vk), isNull);
    });

    test('AppSession 兼容旧存储无寻址字段，并支持 discovery 嵌套解析', () {
      final old = AppSession.fromJson({'origin': 'https://a.example', 'token': 't'});
      expect(old.discoveryOssUrl, '');
      expect(old.discoveryVerifyKey, '');
      final enriched = AppSession.fromJson({'origin': 'https://a.example', 'token': 't', 'discovery': {'oss_json_url': 'https://oss/x.json', 'verify_key': 'vk'}});
      expect(enriched.discoveryOssUrl, 'https://oss/x.json');
      expect(enriched.discoveryVerifyKey, 'vk');
      expect(AppSession.fromJson(enriched.toJson()).discoveryOssUrl, 'https://oss/x.json');
    });
  });
}
