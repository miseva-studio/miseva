#!/bin/bash
# AutoDL 有卡 / 无卡模式检测（被 start.sh / run_local_ai.sh source）
# 有卡模式：容器挂载了 /dev/nvidia0..N（GPU 可用，正常启动 ComfyUI / local-ai）；
# 无卡模式（CPU-only 实例）：没有 NVIDIA 设备与驱动，ComfyUI / 本机模型服务起不来，不要启动。
# AISTUDIO_FORCE_NO_GPU=1 可强制当作无卡模式（调试用）。

gpu_mode() {
  case "${AISTUDIO_FORCE_NO_GPU:-0}" in 1|true|True) return 1 ;; esac
  ls /dev/nvidia[0-9]* >/dev/null 2>&1
}

# 生成无卡模式用的 supervisor 配置：把 [program:comfyui] / [program:local-ai] 的 autostart 改成 false
# 用法：make_supervisor_cfg <源 supervisor.ini> <输出 supervisor.nogpu.ini>
make_supervisor_cfg() {
  local src="$1" dst="$2"
  local py="${AISTUDIO_PYTHON:-/root/miniconda3/bin/python}"
  [ -x "$py" ] || py=python3
  "$py" - "$src" "$dst" <<'PY'
import re, sys
src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding="utf-8").read()
for prog in ("comfyui", "local-ai"):
    def _rep(m):
        body = m.group(0)
        if re.search(r"(?m)^autostart\s*=", body):
            body = re.sub(r"(?m)^autostart\s*=.*$", "autostart=false", body)
        else:
            body = body.rstrip("\n") + "\nautostart=false\n\n"
        return body
    s = re.sub(r"(?ms)^\[program:%s\][^\n]*\n.*?(?=^\[|\Z)" % re.escape(prog), _rep, s)
open(dst, "w", encoding="utf-8").write(s)
PY
}
