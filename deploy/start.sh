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
# 数据盘模型目录初始化与额外模型映射（合规：不使用公共模型库软链接）
mkdir -p /root/autodl-tmp/models/{checkpoints,diffusion_models,unet,loras,vae,text_encoders,clip,clip_vision,controlnet,upscale_models,embeddings,style_models,model_patches,audio_encoders,vae_approx,ipadapter} 2>/dev/null || true
if [ ! -f /opt/ComfyUI-0.50.0/extra_model_paths.yaml ] && [ -f /opt/aistudio/deploy/extra_model_paths.yaml ]; then
  cp /opt/aistudio/deploy/extra_model_paths.yaml /opt/ComfyUI-0.50.0/extra_model_paths.yaml 2>/dev/null || true
fi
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
