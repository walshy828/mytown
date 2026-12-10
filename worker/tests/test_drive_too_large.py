from collections import Counter
from datetime import date
from types import SimpleNamespace

from towndigest.adapters import drive_meeting_folders as dmf
from towndigest.http import FetchError


def test_oversized_drive_file_is_a_notice_not_an_error(monkeypatch):
    state, notices = {}, []
    monkeypatch.setattr(dmf.db, "get_state", lambda c, t, s, k: state.get(k))
    monkeypatch.setattr(dmf.db, "set_state", lambda c, t, s, k, v: state.__setitem__(k, v))

    class Conn:
        def execute(self, *a, **k):
            return SimpleNamespace(fetchone=lambda: None)

    def get(url, max_bytes=None):
        raise FetchError("GET x failed: too large: 63574745 bytes > 62914560")

    ctx = SimpleNamespace(conn=Conn(), town=SimpleNamespace(slug="t"), counts=Counter(), today=date(2026, 12, 10),
                          http=SimpleNamespace(get=get),
                          notice=lambda *a, **k: notices.append(a),
                          error=lambda *a, **k: (_ for _ in ()).throw(AssertionError("should be a notice")))
    f = dmf.Entry(id="abc", title="Packet.pdf", url="u", modified="m", is_folder=False, is_gdoc=False)
    source = SimpleNamespace(id="ssc-drive", options={})
    dmf.DriveMeetingFoldersAdapter()._file(ctx, source, f, "packet", 1, date(2026, 12, 9), "b", "B", 60 * 1024 * 1024)
    assert len(notices) == 1 and "too_large:drive:abc" in state
    # second time: not fetched again
    ctx.http = SimpleNamespace(get=lambda *a, **k: (_ for _ in ()).throw(AssertionError("refetched")))
    dmf.DriveMeetingFoldersAdapter()._file(ctx, source, f, "packet", 1, date(2026, 12, 9), "b", "B", 60 * 1024 * 1024)
