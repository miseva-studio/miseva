import 'dart:io';

import 'package:dio/dio.dart';

/// 流式下载到本地文件（带进度回调与取消令牌）。返回下载后的文件。
Future<File> downloadToFile({
  required String url,
  required String savePath,
  Map<String, String> headers = const {},
  required CancelToken cancelToken,
  void Function(int received, int total)? onProgress,
}) async {
  final dio = Dio(BaseOptions(
    connectTimeout: const Duration(seconds: 20),
    receiveTimeout: const Duration(minutes: 30),
  ));
  final f = File(savePath);
  if (await f.exists()) {
    try {
      await f.delete();
    } catch (_) {}
  }
  await dio.download(
    url,
    savePath,
    cancelToken: cancelToken,
    options: Options(headers: headers, followRedirects: true),
    onReceiveProgress: onProgress,
  );
  return File(savePath);
}

/// 给文件名做路径穿越保护：只保留 basename，过滤非法字符。
String safeFileName(String name) {
  var n = name.replaceAll('\\', '/').split('/').last.trim();
  n = n.replaceAll(RegExp(r'[^A-Za-z0-9._\-\u4e00-\u9fff]'), '_');
  if (n.isEmpty || n == '.' || n == '..') n = 'download.bin';
  return n;
}
