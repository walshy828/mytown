"""Two clients in one process share the per-host pace (the catalog run beside the daily collection)."""
import time

from towndigest.http import PoliteClient


def test_two_clients_share_the_pace():
    a, b = PoliteClient(min_interval=0.15), PoliteClient(min_interval=0.15)
    host = "pace-test.example"
    t0 = time.monotonic()
    for c in (a, b, a, b):
        c._wait_turn(host)
    # Four request starts to one host, 0.15 s apart, whichever client asks: at least 0.45 s.
    assert time.monotonic() - t0 >= 0.44
    a.close(), b.close()
