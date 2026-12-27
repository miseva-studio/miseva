/// 当前设备角色的权限判断（后端中间件同时强制拦截，APP 只负责隐藏 / 禁用按钮）。
class Permissions {
  final String role;
  final Map<String, dynamic> scopes;

  const Permissions(this.role, [this.scopes = const {}]);

  static const String owner = 'owner';
  static const String operatorRole = 'operator';
  static const String viewer = 'viewer';

  bool get isOwner => role == owner;
  bool get isOperator => role == operatorRole;
  bool get isViewer => role == viewer;

  /// 可修改内容 / 提交生成（owner、operator）
  bool get canWrite => role == owner || role == operatorRole;

  /// 可对话（viewer 需 scopes.chat 开启）
  bool get canChat => role == owner || role == operatorRole || scopes['chat'] == true;

  /// 设置、服务商、运维、备份、重启、ComfyUI 切换、清理已结束任务 —— 仅机主
  bool get canManageSettings => isOwner;
  bool get canManageProviders => isOwner;
  bool get canRestart => isOwner;
  bool get canBackup => isOwner;
  bool get canClearTasks => isOwner;
  bool get canManageDevices => isOwner;
  bool get canDeleteProject => isOwner;
  bool get canManageDispatchRules => isOwner;

  /// 业务写：取消任务 / 暂停派发（owner、operator）
  bool get canCancelTasks => role == owner || role == operatorRole;
  bool get canToggleDispatch => role == owner || role == operatorRole;

  /// 审片（所有角色都可以批注 / 决定 / 星标 / 已看）
  bool get canReview => true;
  bool get canAdopt => role == owner || role == operatorRole;

  String get label {
    switch (role) {
      case owner:
        return '机主';
      case operatorRole:
        return '操作员';
      case viewer:
        return '查看者';
      default:
        return role;
    }
  }
}
