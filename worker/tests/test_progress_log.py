from towndigest.ai import events
from towndigest.runctx import Progress


def test_queue_items_log_and_provider_events():
    p = Progress(None, 1, ["summaries"])
    p.attach()
    try:
        p.start("summaries")
        p.queue(2, "meetings", more=5)
        p.item("Select Board 2026-12-01")
        assert p.state["detail"] == "1 of 2: Select Board 2026-12-01"
        events.emit("wait", "Rate limited; waiting 30s", seconds=30)
        events.emit("quota", "Account a is out of quota")
        assert p.state["wait"]["why"].startswith("Rate limited")
        assert p.state["stats"] == {"retries": 1, "quota": 1, "waits": 1}
        p.done_item("✓ done")
        e = p.state["sources"][0]
        assert (e["queue"], e["processed"], e["more"]) == (2, 1, 5)
        p.finish("summaries", "ok", note="1 summarized")
    finally:
        p.detach()
    events.emit("retry", "ignored once detached")
    assert p.state["stats"]["retries"] == 1
    assert [l["level"] for l in p.state["log"]][-1] == "info"
    assert len(p.state["log"]) <= Progress.LOG_MAX
