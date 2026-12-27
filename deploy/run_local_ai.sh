#!/usr/bin/env bash
set -e
# 无卡模式（未挂载 GPU）不启动本机模型服务（Qwen3 / Qwen4 / 识图都依赖 GPU）
# shellcheck source=/dev/null
. /opt/aistudio/deploy/gpu_detect.sh
if ! gpu_mode; then echo "$(date -Is) 无卡模式：跳过 local-ai"; exit 0; fi
exec "${AISTUDIO_PYTHON:-/root/miniconda3/bin/python}" /opt/aistudio/deploy/local_ai_server.py --port "${LOCAL_AI_PORT:-6010}"
