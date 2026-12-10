"""Load raw data inputs into an explicit batch context.

This helper exposes the notebook's Gathering phase as a small, testable unit.
The complete transformations and output construction live in
`app.pipelines.wrangling_pipeline`.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from app.data_processing.readers.source_loader import RawDataBundle, SourceLoader


@dataclass(slots=True)
class WranglingInput:
    source_root: Path
    raw_data: RawDataBundle


def load_wrangling_inputs(raw_root: str | Path) -> WranglingInput:
    """Load all required raw source tables for one batch wrangling run."""
    root = Path(raw_root).expanduser().resolve()
    bundle = SourceLoader(root).load_all()
    return WranglingInput(source_root=root, raw_data=bundle)
