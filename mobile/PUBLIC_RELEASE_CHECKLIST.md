# 对外发布 / 上架镜像公网安全清单（P6）

## 1. 只暴露主站 6006
- 桌面网页与手机 APP **只通过主站 6006**（AutoDL 自定义服务 6006 / 公网地址）。
- 在 AutoDL 控制台：**只开放 6006 对应的公网自定义服务；不要对外映射 6008（ComfyUI）、6010（本地写作/识图）、6012 等端口**。
- 代码层第一道保险：ComfyUI 启动参数已改为 `--listen 127.0.0.1 --port 6008`（见 `deploy/supervisor.ini`），即使平台映射了 6008 也无法从公网直连；`--enable-cors-header *` 通配 CORS 已移除（同源反代无需 CORS）。
- 主后端 6006 必须保持 `--host 0.0.0.0`，供桌面网页与手机 APP 公网访问。
- 若需要从实例内访问 ComfyUI 界面：仅本机 `http://127.0.0.1:6008` 可用；桌面「实时预览 / 队列 / 切换版本」全部走主站后端接口（`/api/comfy/*`），不依赖浏览器直连 6008。

## 2. 强制鉴权（strict）建议
- 对外分享镜像前，先让镜像里的用户（或你自己）在桌面「设置 → 手机连接 → 安全模式」设置管理员口令（≥8 位）并开启 **strict**。
- strict 下：所有 `/api/*`（除 `/api/health`、`/api/auth/pair`、`/api/auth/login-web`、`/api/auth/security` GET）都要求有效 Token；浏览器登录后由后端种 `HttpOnly; SameSite=Lax` 会话 Cookie，同源 `<img>/<video>/SSE/上传` 自动携带。
- Cookie 写请求做同源 `Origin/Referer/Sec-Fetch-Site` 校验（防 CSRF）；登录 `/api/auth/login-web` 按 IP 限流（1 分钟内连续错 10 次返回 429）。
- 忘记口令：在实例终端执行 `python3 scripts/reset_web_password.py`（打印一次性新口令，仅存 PBKDF2 哈希，权限 0600）。

## 3. 纯净镜像三步（防作者密钥/私有项目泄露给买家）
数据盘 `/root/autodl-tmp` 不会进入 AutoDL 镜像；系统盘 `/opt/aistudio/data` 会。

1. 保存镜像前（请先停掉任务，ComfyUI 队列忙时脚本会拒绝）：
   ```bash
   cd /opt/aistudio   # 或 /root/miseva-studio
   python3 scripts/mirror_release_data.py apply-for-image-save \
     --live-dir /opt/aistudio/data \
     --backup-root /root/autodl-tmp \
     --wipe-projects \
     --yes-i-have-backup
   ```
   脚本会：备份作者数据到 `/root/autodl-tmp/miseva_release_backup_<时间戳>/`（SQLite 在线一致性备份 + `PRAGMA integrity_check=ok`）→ 原地净化系统盘数据（清空设备/配对码/通知/个人项目与媒体、删除 `instance_id`/`.enc_key`/`desktop_admin.key`/`web_admin.hash`、清空外部 provider 与全库 `enc:v1:` 密文、清理 settings 中明文密钥、保留 `assets/mobile` 安装包与 `fonts`）。
2. 去 AutoDL 控制台点击【保存镜像】（并确认只开放 6006 公网服务）。
3. 镜像保存完成后，立刻恢复作者本机数据：
   ```bash
   python3 scripts/mirror_release_data.py restore-from \
     /root/autodl-tmp/miseva_release_backup_<时间戳> \
     --live-dir /opt/aistudio/data
   /root/miniconda3/bin/supervisorctl -c /opt/aistudio/deploy/supervisor.ini restart aistudio
   ```

买家拿到干净镜像首次开机：自动生成全新 `instance_id` / `.enc_key`（0600）；桌面「手机连接」生成第一个配对码时，**首个配对设备自动成为机主（owner）**；随后在「安全模式」设置自己的管理员口令并按需开启 strict。

## 4. 只在副本净化（调试/预演）
```bash
python3 scripts/mirror_release_data.py clean-copy \
  --source-dir /opt/aistudio/data --target-dir /tmp/clean_preview --wipe-projects
```
`clean-copy` 绝不修改源目录；`--target-dir` 为 `/opt/aistudio/data`、等于源目录、或非空目录时直接拒绝执行。
