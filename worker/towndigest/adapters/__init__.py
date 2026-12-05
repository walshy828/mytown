"""Source adapters. Each adapter collects one kind of source for one town.

Adapters keep parsing in pure functions (tested against recorded fixtures, no network)
and do I/O in `collect()`, which writes through the RunContext.
"""
from __future__ import annotations

from typing import Protocol

from ..config import Source
from ..runctx import RunContext


class Adapter(Protocol):
    type: str

    def collect(self, ctx: RunContext, source: Source) -> None: ...


def registry() -> dict[str, Adapter]:
    from .civicplus_agendacenter import AgendaCenterAdapter
    from .ma_databank_import import DatabankImportAdapter
    from .pdf_watch import PdfWatchAdapter

    adapters = [AgendaCenterAdapter(), PdfWatchAdapter(), DatabankImportAdapter()]
    return {a.type: a for a in adapters}
