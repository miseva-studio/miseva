import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:image_picker/image_picker.dart';

class PickedMedia {
  final Uint8List bytes;
  final String name;
  const PickedMedia(this.bytes, this.name);
}

/// 相册多选图片（原生压缩到最长边 ≤ 2048px / 质量 88，避免超大原图 base64）
Future<List<PickedMedia>> pickImagesFromGallery({int limit = 9}) async {
  final files = await ImagePicker().pickMultiImage(maxWidth: 2048, maxHeight: 2048, imageQuality: 88, limit: limit);
  final out = <PickedMedia>[];
  for (final f in files) {
    if (out.length >= limit) break;
    final b = await f.readAsBytes();
    out.add(PickedMedia(b, f.name.isEmpty ? 'image_${out.length + 1}.jpg' : f.name));
  }
  return out;
}

Future<PickedMedia?> pickImageCamera() async {
  final f = await ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 2048, maxHeight: 2048, imageQuality: 88);
  if (f == null) return null;
  final b = await f.readAsBytes();
  return PickedMedia(b, f.name.isEmpty ? 'camera.jpg' : f.name);
}

Future<PickedMedia?> pickAnyFile({List<String> exts = const []}) async {
  final f = await FilePicker.pickFile(
    type: exts.isEmpty ? FileType.any : FileType.custom,
    allowedExtensions: exts.isEmpty ? null : exts,
  );
  if (f == null) return null;
  final b = await f.readAsBytes();
  return PickedMedia(b, f.name);
}

String mimeForName(String name) {
  final n = name.toLowerCase();
  if (n.endsWith('.png')) return 'image/png';
  if (n.endsWith('.webp')) return 'image/webp';
  if (n.endsWith('.gif')) return 'image/gif';
  if (n.endsWith('.mp4')) return 'video/mp4';
  if (n.endsWith('.webm')) return 'video/webm';
  if (n.endsWith('.mov')) return 'video/quicktime';
  if (n.endsWith('.mp3')) return 'audio/mpeg';
  if (n.endsWith('.wav')) return 'audio/wav';
  if (n.endsWith('.m4a')) return 'audio/mp4';
  return 'image/jpeg';
}

String toDataUrl(PickedMedia p) => 'data:${mimeForName(p.name)};base64,${base64Encode(p.bytes)}';

String dataUrlFromBytes(List<int> bytes, String name) => 'data:${mimeForName(name)};base64,${base64Encode(bytes)}';
