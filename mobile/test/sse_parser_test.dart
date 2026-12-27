import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:miseva_mobile/core/network/sse.dart';

const _stream = 'event: start\n'
    'data: {"conversation_id":"c1"}\n'
    '\n'
    ': keepalive\n'
    '\n'
    'event: reasoning\n'
    'data: {"text":"先分析一下中文和 emoji 🎬 的边界"}\n'
    '\n'
    'event: delta\n'
    'data: {"text":"你好，世界！🎬 这是第一段"}\n'
    '\n'
    'event: info\n'
    'data: {"message":"已切换备用接口"}\n'
    '\n'
    'event: delta\n'
    'data: {"text":"第二段中文"}\n'
    '\n'
    'event: error\n'
    'data: {"message":"上游超时"}\n'
    '\n'
    'event: generate_task\n'
    'data: {"task_id":"t1","kind":"video"}\n'
    '\n'
    'event: done\n'
    'data: {"conversation_id":"c1"}\n'
    '\n';

List<SseEvent> _parseWithChunkSizes(List<int> bytes, List<int> sizes) {
  final out = <SseEvent>[];
  final parser = SseParser(out.add);
  var i = 0;
  var k = 0;
  while (i < bytes.length) {
    final n = sizes[k % sizes.length];
    final end = (i + n).clamp(0, bytes.length);
    parser.addBytes(bytes.sublist(i, end));
    i = end;
    k++;
  }
  parser.close();
  return out;
}

void main() {
  test('整包输入解析全部事件（start/reasoning/delta/info/error/未知事件/done）', () {
    final events = _parseWithChunkSizes(utf8.encode(_stream), [1 << 20]);
    expect(events.map((e) => e.event).toList(), ['start', 'reasoning', 'delta', 'info', 'delta', 'error', 'generate_task', 'done']);
    expect(events[0].json['conversation_id'], 'c1');
    expect(events[1].json['text'], '先分析一下中文和 emoji 🎬 的边界');
    expect(events[2].json['text'], '你好，世界！🎬 这是第一段');
    expect(events[3].json['message'], '已切换备用接口');
    expect(events[5].json['message'], '上游超时');
    expect(events[6].event, 'generate_task');
    expect(events[6].json['task_id'], 't1');
    expect(events[7].json['conversation_id'], 'c1');
  });

  test('任意字节分片（含中文 / emoji 被拆在 chunk 边界）仍能正确拼出完整事件', () {
    final bytes = utf8.encode(_stream);
    // 3 字节 + 2 字节 + 1 字节循环切割：必然把多字节 UTF-8 字符拆开
    final events = _parseWithChunkSizes(bytes, [3, 2, 1, 5]);
    expect(events.length, 8);
    expect(events[1].json['text'], '先分析一下中文和 emoji 🎬 的边界');
    expect(events[2].json['text'], '你好，世界！🎬 这是第一段');
    expect(events[4].json['text'], '第二段中文');
    expect(events.last.event, 'done');
    // 逐字节喂入也不能乱码
    final oneByte = _parseWithChunkSizes(bytes, [1]);
    expect(oneByte.length, 8);
    expect(oneByte[2].json['text'], '你好，世界！🎬 这是第一段');
    expect(oneByte[7].json['conversation_id'], 'c1');
  });

  test('支持跨 chunk 断行与多行 data 拼接、忽略注释心跳', () {
    const raw = 'event: delta\ndata: {"text":"第一行"}\n\nevent: note\ndata: line1\ndata: line2\n\n: keepalive\n\n';
    final bytes = utf8.encode(raw);
    final events = _parseWithChunkSizes(bytes, [2, 3, 1]);
    expect(events.length, 2);
    expect(events[0].event, 'delta');
    expect(events[0].json['text'], '第一行');
    expect(events[1].event, 'note');
    expect(events[1].data, 'line1\nline2');
  });

  test('未知事件不抛异常，data 非 JSON 时回退为 text 字段', () {
    const raw = 'event: weird_event\ndata: not-json-at-all\n\n';
    final events = _parseWithChunkSizes(utf8.encode(raw), [4]);
    expect(events.length, 1);
    expect(events.first.event, 'weird_event');
    expect(events.first.json['text'], 'not-json-at-all');
  });
}
