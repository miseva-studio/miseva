import 'dart:convert';

import 'package:dio/dio.dart';

import '../models/models.dart';
import 'api_client.dart';

/// P4 新增接口（调度 / 运维 / 服务商 / 配置 / 预算 / 联网 / APP 更新），
/// 全部复用 [ApiClient] 现有 get/post/postConfirmed/delete 与鉴权头。
extension P4Api on ApiClient {
  // ---------------- 智能调度中心 ----------------
  Future<Map<String, dynamic>> p4DispatchRules() async => asMap(await get('/api/dispatch/rules'));
  Future<Map<String, dynamic>> p4SaveDispatchRules(Map<String, dynamic> body) async => asMap(await post('/api/dispatch/rules', body));
  Future<Map<String, dynamic>> p4CancelQueue({String taskId = '', bool pending = false}) async =>
      asMap(await post('/api/dispatch/queue/cancel', {if (taskId.isNotEmpty) 'task_id': taskId, if (pending) 'pending': true}));
  Future<Map<String, dynamic>> p4DispatchAutocheck({String projectId = ''}) async =>
      asMap(await post('/api/dispatch/autocheck', {if (projectId.isNotEmpty) 'project_id': projectId}));
  Future<Map<String, dynamic>> p4DispatchAutocheckLast() async => asMap(await get('/api/dispatch/autocheck/last'));
  Future<Map<String, dynamic>> p4DispatchFixPlan(String pid) async => asMap(await get('/api/dispatch/fix/plan', query: {'project_id': pid}));
  Future<Map<String, dynamic>> p4DispatchFixRun(String pid, List<String> actions) async =>
      asMap(await post('/api/dispatch/fix', {'project_id': pid, 'actions': actions}));
  Future<Map<String, dynamic>> p4DispatchSkillSuggestions({String projectId = ''}) async =>
      asMap(await get('/api/dispatch/skill-suggestions', query: projectId.isEmpty ? null : {'project_id': projectId}));

  // ---------------- 运行状态 / 运维 ----------------
  Future<Map<String, dynamic>> p4SystemStatus() async => asMap(await get('/api/system/status'));
  Future<Map<String, dynamic>> p4LocalAiStatus() async => asMap(await get('/api/local-ai/status'));
  Future<Map<String, dynamic>> p4LocalAiUnload() async => asMap(await post('/api/local-ai/unload', {}));
  Future<Map<String, dynamic>> p4ComfyLive() async => asMap(await get('/api/comfy/live'));
  Future<Map<String, dynamic>> p4CoreStatus() async => asMap(await get('/api/core/status'));
  Future<Map<String, dynamic>> p4Services() async => asMap(await get('/api/services'));
  Future<Map<String, dynamic>> p4ServicesExport() async {
    final bytes = await getBytes('/api/services/export');
    return asMap(jsonDecode(utf8.decode(bytes)));
  }

  Future<Map<String, dynamic>> p4ServicesExportBytes() async {
    final bytes = await getBytes('/api/services/export');
    return {'bytes': bytes};
  }

  // 存储空间
  Future<Map<String, dynamic>> p4SpaceStatus() async => asMap(await get('/api/space/status'));
  Future<Map<String, dynamic>> p4SpaceScan() async => asMap(await get('/api/space/scan'));
  Future<Map<String, dynamic>> p4SpaceClean({List<String>? items, List<String>? kinds}) async =>
      asMap(await postConfirmed('/api/space/clean', {if (items != null) 'items': items, if (kinds != null) 'kinds': kinds}));

  // 备份
  Future<Map<String, dynamic>> p4BackupSettings() async => asMap(await get('/api/backup/settings'));
  Future<Map<String, dynamic>> p4SaveBackupSettings(Map<String, dynamic> body) async => asMap(await post('/api/backup/settings', body));
  Future<Map<String, dynamic>> p4BackupList() async => asMap(await get('/api/backup/list'));
  Future<Map<String, dynamic>> p4BackupRun({bool? includeMedia, bool? includeKey, String note = ''}) async => asMap(await post('/api/backup/run', {
        if (includeMedia != null) 'include_media': includeMedia,
        if (includeKey != null) 'include_key': includeKey,
        if (note.isNotEmpty) 'note': note,
      }));
  Future<Map<String, dynamic>> p4BackupRestore(String name) async => asMap(await postConfirmed('/api/backup/restore', {'name': name}));

  // 升级回滚 / 重启 / 更新
  Future<Map<String, dynamic>> p4UpdateBackups() async => asMap(await get('/api/update/backups'));
  Future<Map<String, dynamic>> p4UpdateRollback(String id) async => asMap(await postConfirmed('/api/update/rollback', {'id': id}));
  Future<Map<String, dynamic>> p4UpdateCheck({bool force = false}) async => asMap(await get('/api/update/check', query: force ? {'force': '1'} : null));
  Future<Map<String, dynamic>> p4UpdateApply({String manifest = ''}) async =>
      asMap(await postConfirmed('/api/update/apply', {if (manifest.isNotEmpty) 'manifest': manifest}));
  Future<Map<String, dynamic>> p4SystemRestart() async => asMap(await postConfirmed('/api/system/restart', {}));

  // ComfyUI 环境
  Future<Map<String, dynamic>> p4ComfyVersions({bool refresh = false}) async =>
      asMap(await get('/api/comfy/versions', query: refresh ? {'refresh': '1'} : null));
  Future<Map<String, dynamic>> p4ComfyOfficial({bool refresh = false}) async =>
      asMap(await get('/api/comfy/official', query: refresh ? {'refresh': '1'} : null));
  Future<Map<String, dynamic>> p4ComfySwitch(String version) async => asMap(await postConfirmed('/api/comfy/switch', {'version': version}));
  Future<Map<String, dynamic>> p4ComfyInstall(String version) async => asMap(await postConfirmed('/api/comfy/install', {'version': version}));
  Future<Map<String, dynamic>> p4ComfyInstallStatus() async => asMap(await get('/api/comfy/install/status'));

  // ---------------- 服务商 / 设置 ----------------
  Future<List<Map<String, dynamic>>> p4Providers() async => asMapList(await get('/api/providers'));
  Future<Map<String, dynamic>> p4SaveProvider(Map<String, dynamic> body) async => asMap(await post('/api/providers', body));
  Future<void> p4DeleteProvider(String pid) async {
    await delete('/api/providers/$pid');
  }

  Future<Map<String, dynamic>> p4TestProvider(String pid) async => asMap(await post('/api/providers/$pid/test', {}));
  Future<Map<String, dynamic>> p4ChatTestProvider(String pid) async => asMap(await post('/api/providers/$pid/chat-test', {}));
  Future<Map<String, dynamic>> p4FetchProviderModels(String pid) async => asMap(await post('/api/providers/fetch-models', {'id': pid}));

  Future<Map<String, dynamic>> p4Settings() async => asMap(await get('/api/settings'));
  Future<Map<String, dynamic>> p4SaveSetting(String key, Map<String, dynamic> body) async => asMap(await post('/api/settings/$key', body));
  Future<Map<String, dynamic>> p4RulesModels() async => asMap(await get('/api/rules/models'));
  Future<Map<String, dynamic>> p4RulesPreview({String task = 'prompt', String pid = '', String scriptId = '', String shotId = ''}) async =>
      asMap(await get('/api/rules/preview', query: {
        'task': task,
        if (pid.isNotEmpty) 'pid': pid,
        if (scriptId.isNotEmpty) 'script_id': scriptId,
        if (shotId.isNotEmpty) 'shot_id': shotId,
      }));

  // ---------------- 方案配方 ----------------
  Future<Map<String, dynamic>> p4Recipes() async => asMap(await get('/api/recipes'));
  Future<Map<String, dynamic>> p4RecipesManage() async => asMap(await get('/api/recipes/manage'));
  Future<Map<String, dynamic>> p4RecipeToggle(String kind, dynamic id, bool enabled) async =>
      asMap(await post('/api/recipes/manage/enabled', {'kind': kind, 'id': id, 'enabled': enabled}));
  Future<Map<String, dynamic>> p4RecipeCompat() async => asMap(await get('/api/recipes/compat'));
  Future<Map<String, dynamic>> p4RecipeCompatSave(Map<String, dynamic> body) async => asMap(await post('/api/recipes/compat', body));
  Future<Map<String, dynamic>> p4RecipeRoute(Map<String, dynamic> body) async => asMap(await post('/api/recipes/route', body));
  Future<Map<String, dynamic>> p4RecipeRaw(String kind, dynamic id) async =>
      asMap(await get('/api/recipes/manage/raw', query: {'kind': kind, 'id': '$id'}));
  Future<Map<String, dynamic>> p4RecipeSave(String kind, Map<String, dynamic> raw, {bool createOnly = false}) async =>
      asMap(await post('/api/recipes/manage/save', {'kind': kind, 'recipe': raw, if (createOnly) 'create_only': true}));
  Future<Map<String, dynamic>> p4RecipeDelete(String kind, dynamic id) async => asMap(await post('/api/recipes/manage/delete', {'kind': kind, 'id': id}));
  Future<Map<String, dynamic>> p4RecipeImport(dynamic payload) async => asMap(await post('/api/recipes/manage/import', {'payload': payload}));
  Future<Map<String, dynamic>> p4RecipeExport(String kind) async => asMap(await get('/api/recipes/manage/export', query: {'kind': kind}));
  Future<Map<String, dynamic>> p4RecipeRestore(String kind, dynamic id) async => asMap(await post('/api/recipes/manage/restore', {'kind': kind, 'id': id}));

  // ---------------- 写作规则 write-skills ----------------
  Future<Map<String, dynamic>> p4WriteSkills() async => asMap(await get('/api/write-skills'));
  Future<Map<String, dynamic>> p4WriteSkillsEffective({String projectId = ''}) async =>
      asMap(await get('/api/write-skills/effective', query: projectId.isEmpty ? null : {'project_id': projectId}));
  Future<Map<String, dynamic>> p4WriteSkillsPreview(Map<String, dynamic> body) async => asMap(await post('/api/write-skills/preview', body));
  Future<Map<String, dynamic>> p4WriteSkillsOverride(Map<String, dynamic> body) async => asMap(await post('/api/write-skills/override', body));
  Future<Map<String, dynamic>> p4WriteSkillSave(Map<String, dynamic> body) async => asMap(await post('/api/write-skills', body));
  Future<Map<String, dynamic>> p4WriteSkillImport(String markdown) async => asMap(await post('/api/write-skills/import', {'markdown': markdown}));
  Future<void> p4WriteSkillDelete(String sid) async {
    await delete('/api/write-skills/${Uri.encodeComponent(sid)}');
  }

  Future<Map<String, dynamic>> p4WriteSkillExport(String sid) async => asMap(await get('/api/write-skills/${Uri.encodeComponent(sid)}/export'));

  // ---------------- 专家与技能 ----------------
  Future<Map<String, dynamic>> p4CreateExpert(Map<String, dynamic> body) async => asMap(await post('/api/experts', body));
  Future<Map<String, dynamic>> p4PatchExpert(String eid, Map<String, dynamic> body) async => asMap(await patch('/api/experts/$eid', body));
  Future<void> p4DeleteExpert(String eid) async {
    await delete('/api/experts/$eid');
  }

  Future<Map<String, dynamic>> p4SeedExperts() async => asMap(await post('/api/experts/seed', {}));
  Future<Map<String, dynamic>> p4CreateExpertSkill(String eid, Map<String, dynamic> body) async => asMap(await post('/api/experts/$eid/skills', body));
  Future<Map<String, dynamic>> p4ImportExpertSkill(String eid, dynamic payload) async => asMap(await post('/api/experts/$eid/skills/import', payload is Map ? payload : {'payload': payload}));
  Future<Map<String, dynamic>> p4ExportExpert(String eid) async => asMap(await get('/api/experts/$eid/export'));
  Future<Map<String, dynamic>> p4SkillGet(String sid) async => asMap(await get('/api/skills/$sid'));
  Future<Map<String, dynamic>> p4SkillPatch(String sid, Map<String, dynamic> body) async => asMap(await patch('/api/skills/$sid', body));
  Future<void> p4SkillDelete(String sid) async {
    await delete('/api/skills/$sid');
  }

  Future<Map<String, dynamic>> p4SkillDownload(String sid) async {
    final bytes = await getBytes('/api/skills/$sid/download');
    return {'bytes': bytes};
  }

  // ---------------- 预算 / 联网搜索 / 学术网络 ----------------
  Future<Map<String, dynamic>> p4BudgetSaveSettings(Map<String, dynamic> body) async => asMap(await post('/api/budget/settings', body));
  Future<Map<String, dynamic>> p4BudgetLedger({int limit = 120}) async => asMap(await get('/api/budget/ledger', query: {'limit': limit}));
  Future<Map<String, dynamic>> p4BudgetClear() async => asMap(await post('/api/budget/ledger/clear', {}));
  Future<Map<String, dynamic>> p4WebSearchSettings() async => asMap(await get('/api/web-search/settings'));
  Future<Map<String, dynamic>> p4WebSearchSettingsSave(Map<String, dynamic> body) async => asMap(await post('/api/web-search/settings', body));
  Future<Map<String, dynamic>> p4WebSearchTest() async => asMap(await post('/api/web-search/test', {}));
  Future<Map<String, dynamic>> p4AcademicNetwork() async => asMap(await get('/api/academic-network'));
  Future<Map<String, dynamic>> p4SetAcademicNetwork(bool enabled) async => asMap(await post('/api/academic-network', {'enabled': enabled}));

  // ---------------- APP 在线更新配置 ----------------
  Future<Map<String, dynamic>> p4AppUpdateGet() async => asMap(await get('/api/mobile/app-update'));
  Future<Map<String, dynamic>> p4AppUpdateSave(Map<String, dynamic> body) async => asMap(await post('/api/mobile/app-update', body));
}

/// 从更新源拉取 `version.json`（公开地址，不带实例 Token）。
Future<dynamic> fetchUpdateManifest(String url, {Duration timeout = const Duration(seconds: 20)}) async {
  final dio = Dio(BaseOptions(connectTimeout: timeout, receiveTimeout: timeout));
  final resp = await dio.get(url);
  final data = resp.data;
  if (data is String) {
    try {
      return jsonDecode(data);
    } catch (_) {
      return <String, dynamic>{};
    }
  }
  return data;
}
