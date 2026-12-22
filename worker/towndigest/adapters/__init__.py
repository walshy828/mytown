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
    from .budget_documents import BudgetDocumentsAdapter
    from .census import CensusAdapter
    from .census_permits import CensusPermitsAdapter
    from .civicplus_agendacenter import AgendaCenterAdapter
    from .civicplus_documents import CivicPlusDocumentsAdapter
    from .civicplus_newsflash import CivicPlusNewsFlashAdapter
    from .cthru_payments import CthruPaymentsAdapter
    from .dese_open_data import DeseOpenDataAdapter
    from .dese_profiles import DeseProfilesAdapter
    from .drive_meeting_folders import DriveMeetingFoldersAdapter
    from .ma_databank_import import DatabankImportAdapter
    from .page_watch import PageWatchAdapter
    from .pdf_watch import PdfWatchAdapter
    from .police_logs import PoliceLogsAdapter
    from .rss import RssAdapter
    from .shi_import import ShiImportAdapter
    from .school_budgets import SchoolBudgetBooksAdapter
    from .school_expenditures import SchoolExpenditureReportsAdapter
    from .youtube_channel import YouTubeChannelAdapter
    from .zoom_meetings import ZoomMeetingsAdapter
    from .board_roster import BoardRosterAdapter
    from .roster_pdf import RosterPdfAdapter
    from .smartsite_feed import SmartSiteFeedAdapter

    adapters = [AgendaCenterAdapter(), PdfWatchAdapter(), DatabankImportAdapter(), YouTubeChannelAdapter(),
                PageWatchAdapter(), RssAdapter(), DriveMeetingFoldersAdapter(), BudgetDocumentsAdapter(),
                SchoolBudgetBooksAdapter(), SchoolExpenditureReportsAdapter(), DeseProfilesAdapter(), DeseOpenDataAdapter(), CthruPaymentsAdapter(), CensusAdapter(), CensusPermitsAdapter(), ShiImportAdapter(),
                CivicPlusDocumentsAdapter(), ZoomMeetingsAdapter(), BoardRosterAdapter(), RosterPdfAdapter(),
                SmartSiteFeedAdapter(), PoliceLogsAdapter(), CivicPlusNewsFlashAdapter()]
    return {a.type: a for a in adapters}
