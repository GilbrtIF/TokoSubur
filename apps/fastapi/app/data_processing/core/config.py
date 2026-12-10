"""Filesystem configuration for local batch processing.

Paths are environment-driven so the service does not depend on a developer's
current working directory or machine-specific absolute paths.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True, slots=True)
class DataPaths:
    repository_root: Path
    data_root: Path

    @property
    def raw(self) -> Path:
        return self.data_root / "raw"

    @property
    def interim(self) -> Path:
        return self.data_root / "interim"

    @property
    def processed(self) -> Path:
        return self.data_root / "processed"

    @classmethod
    def from_environment(cls) -> "DataPaths":
        # config.py -> core -> app -> data-processing -> apps -> repo root
        default_repo_root = Path(__file__).resolve().parents[4]
        repository_root = Path(os.getenv("TOKOSUBUR_REPO_ROOT", default_repo_root)).resolve()
        data_root = Path(os.getenv("DATA_PROCESSING_DATA_DIR", repository_root / "data")).resolve()
        return cls(repository_root=repository_root, data_root=data_root)

    def ensure_output_directories(self) -> None:
        self.interim.mkdir(parents=True, exist_ok=True)
        self.processed.mkdir(parents=True, exist_ok=True)
