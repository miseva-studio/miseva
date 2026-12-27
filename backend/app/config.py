"""集中配置：所有路径 / 端口 / 解释器位置从这里读取，可通过环境变量覆盖。"""
import os


def _int(k, d):
    try:
        return int(os.environ.get(k, d))
    except Exception:
        return d


APP_DIR = os.environ.get("AISTUDIO_HOME", "/opt/aistudio")
DATA_DIR = os.environ.get("AISTUDIO_DATA", os.path.join(APP_DIR, "data"))
FRONTEND_DIST = os.environ.get("AISTUDIO_FRONTEND_DIST", os.path.join(APP_DIR, "frontend", "dist"))
ASSET_DIR = os.path.join(DATA_DIR, "assets")
LOG_DIR = os.environ.get("AISTUDIO_LOG_DIR", os.path.join(APP_DIR, "logs"))

APP_HOST = os.environ.get("AISTUDIO_HOST", "0.0.0.0")
APP_PORT = _int("AISTUDIO_PORT", 6006)

COMFY_PORT = _int("COMFY_PORT", 6008)
COMFY_URL = os.environ.get("COMFY_URL", "http://127.0.0.1:%d" % COMFY_PORT)

LOCAL_AI_PORT = _int("LOCAL_AI_PORT", 6010)
LOCAL_AI_BASE = os.environ.get("LOCAL_AI_BASE", "http://127.0.0.1:%d" % LOCAL_AI_PORT).rstrip("/")
LOCAL_AI_URL = LOCAL_AI_BASE + "/v1"

PYTHON_BIN = os.environ.get("AISTUDIO_PYTHON", "/root/miniconda3/bin/python")
SUPERVISORCTL = os.environ.get("SUPERVISORCTL", "/root/miniconda3/bin/supervisorctl")
SUPERVISOR_INI = os.environ.get("SUPERVISOR_INI", os.path.join(APP_DIR, "deploy", "supervisor.ini"))

# 默认值（数据库首次初始化 / 可被设置覆盖）
DEFAULT_COMFY_URL = COMFY_URL


def gpu_available():
    """本机是否挂载了 GPU（AutoDL「无卡模式」返回 False）。

    无卡模式：容器里没有 /dev/nvidia0..N 设备，也没有 NVIDIA 驱动；
    此时 ComfyUI / 本机模型服务（local-ai）/ 本机 Whisper 都不应该启动或报可用。
    可用 AISTUDIO_FORCE_NO_GPU=1 强制当作无卡模式（调试用）。
    """
    if str(os.environ.get("AISTUDIO_FORCE_NO_GPU", "")).strip() in ("1", "true", "True"):
        return False
    try:
        import glob
        return bool(glob.glob("/dev/nvidia[0-9]*"))
    except Exception:
        return False
