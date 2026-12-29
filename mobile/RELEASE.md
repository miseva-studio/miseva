# 觅映 Miseva Android 发布与 APP 在线更新说明

> 目标：以后 APP 升级时，安卓用户可以在 APP 内直接检查更新、下载并覆盖安装新版 APK，不用手动传包；
> 当镜像升级不再兼容旧 APP 时，可通过 `min_app_version` 提示用户更新。

## 一、正式签名 keystore

1. 生成正式签名 keystore（只做一次，保管好）：

```bash
keytool -genkey -v -keystore ~/miseva-release.jks -keyalg RSA -keysize 2048 -validity 36500 -alias miseva
```

2. 在 `mobile/android/key.properties` 写入（**不要提交进 Git**）：

```properties
storePassword=你的keystore密码
keyPassword=你的key密码
keyAlias=miseva
storeFile=/root/keys/miseva-release.jks
```

3. `key.properties`、`*.keystore`、`*.jks` 必须加入 `.gitignore`（仓库根 `.gitignore` 已包含）。
   **keystore 文件与密码必须多处备份（离线 + 云端），丢失将无法覆盖升级旧版本 APP。**

4. 没有 `key.properties` 时，`android/app/build.gradle.kts` 的 release 构建会临时回退 debug 签名，
   仅用于本地验证构建；**正式分发前必须配置 key.properties**。

## 二、每次发布

1. 递增 `mobile/pubspec.yaml` 里的版本号：`1.1.0+2` → 下一版 `1.1.1+3` / `1.2.0+4`。
   **`+` 后的 versionCode 每次必须递增**（否则系统安装器不会视为升级，无法覆盖安装）。
2. 构建：

```bash
export PATH=/opt/flutter/bin:$PATH
cd /root/miseva-studio/mobile
flutter build apk --release --target-platform android-arm64
# 产物：build/app/outputs/flutter-apk/app-release.apk（仅 arm64-v8a，约 40MB）
```

> 说明：自 1.1.3+5 起发布包只保留 `arm64-v8a`（主流安卓真机），`android/app/build.gradle.kts` 的 release 构建已加 `abiFilters` 限制；不再打包 `armeabi-v7a` / `x86_64`，APK 从 ~80MB 降到 ~40MB；模拟器调试请用 `flutter build apk --debug`。

3. 把 APK 上传到固定发布源（例如 GitHub Releases 或任意可公网 HTTPS 访问的空间），
   同时更新同目录下的 `version.json`。
4. 桌面端扫码下载的调试包路径：把 debug APK 复制到 `/opt/aistudio/data/assets/mobile/miseva-android-debug.apk`，
   桌面「设置 → 手机连接」会自动生成下载二维码。

## 三、`version.json` 模板

把下面的 `version.json` 与 APK 放在同一目录（或把 `apkUrl` 写成绝对 HTTPS 地址）：

```json
{
  "versionName": "1.2.0",
  "versionCode": 3,
  "apkUrl": "miseva-1.2.0.apk",
  "apkSize": 233000000,
  "sha256": "可选：APK 的 sha256 十六进制小写值",
  "releaseNotes": "1. 修复...\n2. 新增...",
  "minAppVersion": "1.0.0",
  "iosUrl": ""
}
```

字段说明：
- `versionName` / `versionCode`：新版本的版本名与版本号（与 `pubspec.yaml` 一致）。
- `apkUrl`：APK 下载地址；相对路径会基于 `version.json` 所在 origin 解析为绝对地址（推荐直接写 `/media/mobile/miseva-latest.apk`，跟随实例地址）。
- `apkSize`（可选）：字节数；提供后会校验文件大小。
- `sha256`（可选）：提供后 APP 下载完会校验 sha256，不匹配拒绝安装。
- `releaseNotes`：更新日志（换行文本，展示在更新弹窗）。
- `minAppVersion`（可选）：低于此版本的 APP 会被提示版本过低。
- `iosUrl`（可选）：iOS 更新链接（App Store / TestFlight）；iOS 不下载 IPA，只引导打开链接。

所有字段都宽容解析：缺 `releaseNotes` 等可选字段不会崩溃。

## 四、更新源配置（运营侧）

1. 服务端设置项（仅机主可写，登录设备可读）：

```bash
curl -X POST http://127.0.0.1:6006/api/mobile/app-update \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <owner设备Token>' \
  -d '{"manifest_url":"https://example.com/miseva/version.json","min_app_version":"1.0.0","ios_url":""}'
```

   - `manifest_url`：更新源地址，可为公网 HTTPS 地址，也可写站内相对路径（如 `/media/mobile/version.json`，APP 会按当前实例地址解析，实例重启换域名后自动跟随、无需重配）。
   - `min_app_version`：镜像要求的最低 APP 版本（默认 `0.0.0`）；`/api/auth/me` 与 `/api/mobile/bootstrap` 会返回它。
   - APP 端「我的 → 关于与应用」里也可以由机主直接设置。

2. APP 行为：
   - 冷启动后延迟 3 秒静默检查一次更新源；一天内最多自动弹一次更新提示（已按版本+日期记录）。
   - 发现新版：弹窗显示版本与更新日志 → 点「立即下载更新」→ 流式下载（进度条 / MB / 取消）→ 校验大小与 sha256 →
     调起系统安装器覆盖安装（Android 8+ 若未允许「安装未知应用」，会引导去设置，授权返回后无需重新下载）。
   - 安装器覆盖升级时**本地已配对 Token 保留，无需重新扫码**。
   - 当前 APP 低于 `min_app_version` 时，顶部常驻提示可点击「立即更新」（非阻断可关闭，避免配置失误锁死用户）。

## 五、iOS

iOS 不下载 IPA 安装（遵守苹果规则）：若 `version.json` 提供 `iosUrl`，则展示更新日志与「前往更新」按钮（外部链接打开）；
未提供则提示「iOS 请通过 TestFlight 或电脑 Xcode 安装新版」。

## 六、P6 正式发布流程（签名 keystore / 桌面下载 / 在线更新 / 纯净镜像）

### 1) 正式签名（固定同一个 keystore，永远不要换）
- 服务器安全目录：`/root/secure-keys/`（权限 0700）内存放：
  - `miseva-release.jks`（RSA 2048，有效期 10000 天，alias `miseva`，只读权限 0600）
  - `key.properties`（权限 0600，指向上述 keystore；**不显示、不入 Git**）
- 构建时把 `/root/secure-keys/key.properties` 复制到 `mobile/android/key.properties`（已被 `.gitignore` 忽略；`storeFile` 写绝对路径 `/root/secure-keys/miseva-release.jks`），`flutter build apk --release` 即使用正式 release 签名。
- **务必立刻把 `/root/secure-keys/` 整个目录下载到你自己的电脑离线保存（U盘 + 密码管理器 + 云盘多处备份）**。弄丢 keystore 就永远无法给老用户发覆盖升级包，只能换包名 `applicationId` 重新推广。
- 验证签名（指纹可公开）：`/opt/android-sdk/build-tools/36.0.0/apksigner verify --print-certs build/app/outputs/flutter-apk/app-release.apk`

### 2) 每次发版步骤
1. `mobile/pubspec.yaml` 递增版本：`1.1.1+3` → 下一版（`+` 后 versionCode 必须递增）。
2. 构建：
   ```bash
   export PATH=/opt/flutter/bin:$PATH
   cd /root/miseva-studio/mobile
   flutter build apk --release --target-platform android-arm64
   # 产物：build/app/outputs/flutter-apk/app-release.apk（仅 arm64-v8a）
   ```
3. 把 APK 上传到固定 HTTPS 发布源（例如 GitHub Releases / 自己的 OSS / 服务器静态目录）。本地镜像示例：复制到 `/opt/aistudio/data/assets/mobile/miseva-latest.apk`（桌面「手机连接」扫码下载会自动列出最新 APK）。
4. 生成 `version.json` 并上传到同目录：
   ```bash
   python3 mobile/tool/make_version_manifest.py \
     --apk build/app/outputs/flutter-apk/app-release.apk \
     --apk-url https://你的发布源/miseva-latest.apk \
     --notes "1. 修复...\n2. 新增..." \
     --min-app-version 1.0.0 \
     --out version.json
   ```
   输出字段与 APP 端解析对齐：`versionName/versionCode/apkUrl/apkSize(sizeBytes)/sha256/releaseNotes/minAppVersion/iosUrl`。
5. 在 APP「我的 → 关于与应用 → 设置更新源」填入这个 `version.json` 的固定 URL 一次（所有已安装用户自动检查更新）；也可以在编译时内置默认更新源，新用户装完首次打开即可检查：
   ```bash
   flutter build apk --release --dart-define=MISEVA_UPDATE_MANIFEST_URL=https://你的发布源/version.json
   ```

### 3) AutoDL 镜像上架 / 分享前的完整流程
1. 保存镜像前，在实例终端运行（备份到数据盘 + 净化系统盘数据）：
   ```bash
   cd /opt/aistudio && python3 scripts/mirror_release_data.py apply-for-image-save \
     --live-dir /opt/aistudio/data --backup-root /root/autodl-tmp --wipe-projects --yes-i-have-backup
   ```
   （数据盘 `/root/autodl-tmp` 不会进 AutoDL 镜像；脚本会先做 SQLite 一致性备份并校验，再清空设备/配对码/项目/媒体/密钥并删除 `.enc_key`、`instance_id`、管理员口令哈希。）
2. 去 AutoDL 控制台点击【保存镜像】，并**只开放主站 6006 公网服务**，不要公开映射 6008 / 6010 / 6012（详见 `mobile/PUBLIC_RELEASE_CHECKLIST.md`；ComfyUI 启动参数已固定 `--listen 127.0.0.1`）。
3. 镜像保存完成后，立刻恢复作者本机数据：
   ```bash
   cd /opt/aistudio && python3 scripts/mirror_release_data.py restore-from \
     /root/autodl-tmp/miseva_release_backup_<时间戳> --live-dir /opt/aistudio/data
   /root/miniconda3/bin/supervisorctl -c /opt/aistudio/deploy/supervisor.ini restart aistudio
   ```
4. 购买者拿到干净镜像后：首次打开桌面「手机连接」生成配对码 → 第一个扫码配对的手机自动成为机主（owner）→ 在「安全模式」设置管理员口令（≥8 位）并按需开启「强制鉴权（strict）」，之后对外使用。

### 4) 纯副本预演（不改源数据）
```bash
python3 scripts/mirror_release_data.py clean-copy \
  --source-dir /opt/aistudio/data --target-dir /tmp/clean_preview --wipe-projects
```
