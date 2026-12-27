import 'dart:convert';

/// 一条 SSE 事件：`event: <name>\ndata: <json>\n\n`
class SseEvent {
  final String event;
  final String data;
  const SseEvent(this.event, this.data);

  Map<String, dynamic> get json {
    try {
      final j = jsonDecode(data);
      if (j is Map) return j.map((k, v) => MapEntry(k.toString(), v));
    } catch (_) {}
    return <String, dynamic>{'text': data};
  }
}

/// 流式 SSE 解析器：按字节喂入，内部用流式 UTF-8 解码（中文 / emoji 被拆在 chunk 边界也不会乱码），
/// 按空行切事件块，支持跨 chunk 断行、多行 data 拼接、`:` 注释心跳。
class SseParser {
  final void Function(SseEvent event) onEvent;
  final StringBuffer _buf = StringBuffer();
  late final _Utf8Sink _sink;
  late final ByteConversionSink _decoder;

  SseParser(this.onEvent) {
    _sink = _Utf8Sink(_handleText);
    _decoder = const Utf8Decoder(allowMalformed: true).startChunkedConversion(_sink);
  }

  void addBytes(List<int> bytes) {
    if (bytes.isEmpty) return;
    _decoder.add(bytes);
  }

  void addString(String text) => _handleText(text);

  void close() {
    try {
      _decoder.close();
    } catch (_) {}
    _flush();
  }

  void _handleText(String text) {
    final norm = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
    _buf.write(norm);
    var s = _buf.toString();
    while (true) {
      final idx = s.indexOf('\n\n');
      if (idx < 0) break;
      final chunk = s.substring(0, idx);
      s = s.substring(idx + 2);
      _emit(chunk);
    }
    _buf
      ..clear()
      ..write(s);
  }

  void _flush() {
    final rest = _buf.toString();
    _buf.clear();
    if (rest.trim().isNotEmpty) _emit(rest);
  }

  void _emit(String chunk) {
    var ev = 'message';
    final dataLines = <String>[];
    var sawField = false;
    for (final raw in chunk.split('\n')) {
      final line = raw.endsWith('\r') ? raw.substring(0, raw.length - 1) : raw;
      if (line.isEmpty) continue;
      if (line.startsWith(':')) continue; // 心跳 / 注释
      if (line.startsWith('event:')) {
        ev = line.substring(6).trim();
        sawField = true;
      } else if (line.startsWith('data:')) {
        var d = line.substring(5);
        if (d.startsWith(' ')) d = d.substring(1);
        dataLines.add(d);
        sawField = true;
      }
    }
    if (!sawField) return;
    onEvent(SseEvent(ev, dataLines.join('\n')));
  }
}

class _Utf8Sink implements Sink<String> {
  final void Function(String) onText;
  _Utf8Sink(this.onText);
  @override
  void add(String data) => onText(data);
  @override
  void close() {}
}
