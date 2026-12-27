"""Miseva Core —— 觅映自己的核心引擎入口。

覆盖：写作规则 / 统一写作规格 / 预设检查 / 写法配方 / 写稿技能 / 故事档案 / 自动走查与修正。
所有接口都通过 core.run(op, payload) 调用；status() 校验 manifest.json 的版本与文件哈希。
"""
from .runtime import (CORE_ABI, CORE_NAME, CORE_SURFACE, CORE_VERSION, CoreError,
                      MANIFEST_PATH, load_manifest, run, status, summary, verify_manifest)

core_status = status
core_run = run

__all__ = [
    "CORE_NAME", "CORE_VERSION", "CORE_ABI", "CORE_SURFACE", "MANIFEST_PATH",
    "CoreError", "load_manifest", "verify_manifest", "status", "summary", "run",
    "core_status", "core_run",
]
