#!/bin/bash
set -eu
export PATH="/usr/local/bin:/root/miniconda3/bin:/usr/bin:/bin:${PATH:-}"
cd /opt/aistudio
mkdir -p logs data
exec 9>/tmp/aistudio-boot.lock
flock -n 9 || exit 0
cfg=/opt/aistudio/deploy/supervisor.ini
ctl=/root/miniconda3/bin/supervisorctl
sup=/usr/bin/supervisord
[ -x "$sup" ] || sup=/init/bin/supervisord
# 有卡 / 无卡模式：无卡模式（未挂载 GPU）不启动 ComfyUI 与本机模型服务（local-ai），只启动 aistudio
# shellcheck source=/dev/null
. /opt/aistudio/deploy/gpu_detect.sh
if gpu_mode; then
  echo "$(date -Is) 有卡模式：启动 aistudio + comfyui + local-ai"
else
  cfg=/opt/aistudio/deploy/supervisor.nogpu.ini
  make_supervisor_cfg /opt/aistudio/deploy/supervisor.ini "$cfg"
  echo "$(date -Is) 无卡模式（未检测到 GPU）：跳过 comfyui / local-ai，仅启动 aistudio"
fi
# 同步补齐公共模型软链接（幂等，确保 ComfyUI 启动前模型就位）
python3 /opt/aistudio/deploy/link_models.py > /tmp/link_models_boot.log 2>&1 || true
if ! "$ctl" -c "$cfg" pid >/dev/null 2>&1; then
  echo "$(date -Is) starting supervisor ($cfg)"
nohup "$sup" -c "$cfg" </dev/null >>logs/start.out 2>&1 9>&- &
fi
for i in {1..45}; do
  if curl -fsS --max-time 2 http://127.0.0.1:6006/api/health >/dev/null 2>&1; then
    echo "$(date -Is) 6006 healthy"; exit 0
  fi
  if [ "$i" = 12 ]; then "$ctl" -c "$cfg" start aistudio || true; fi
  sleep 1
done
echo "$(date -Is) 6006 health check failed"; exit 1
