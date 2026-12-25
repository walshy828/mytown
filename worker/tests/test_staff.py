import yaml

from towndigest import staff


def load():
    return yaml.safe_load((staff.ROOT / "towns" / "southborough-ma" / "staff.yaml").read_text())


def test_staff_file_is_clean():
    assert staff.check(load()) == []


def test_refuses_pay_and_named_casual_jobs():
    bad = {"departments": [{"name": "Library", "roles": [
        {"title": "Library pages", "people": ["A B"]},
        {"title": "Library Director", "people": ["C D"], "salary": 1},
    ]}]}
    errors = " ".join(staff.check(bad))
    assert "never by name" in errors and "salary" in errors
