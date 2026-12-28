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
flutter build apk --release
# 产物：build/app/outputs/flutter-apk/app-release.apk
```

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
- `apkUrl`：APK 下载地址；相对路径会基于 `version.json` 所在 origin 解析为绝对地址。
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

   - `manifest_url`：固定公网 HTTPS 地址的 `version.json`。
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
