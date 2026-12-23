from towndigest import tm_money as m


def test_plain_cases_read_by_rules():
    got = m.read_rules("transfer", "To see if the Town will vote to transfer from Free Cash a sum of money.",
                       "MOTION MADE: That the Town vote to transfer from Free Cash the sum of $25,000 for a study.\nMOTION PASSED.")
    assert [(l["use"], l["source"], l["amount"]) for l in got] == [("spend", "free_cash", 25000)]
    got = m.read_rules("routine", "To see if the Town will vote to raise and appropriate the sum of $500,000 into the OPEB Trust Fund.", "")
    assert [(l["use"], l["source"]) for l in got] == [("save", "levy")]
    assert m.read_rules("general_bylaw", "To see if the Town will vote to amend the dog bylaw.", "MOTION PASSED.") == []


def test_either_source_is_not_taxes():
    got = m.read_rules("routine", "To see if the Town will vote to raise and appropriate or transfer from any available funds "
                       "the sum of $17,000 for retirees.", "")
    assert [(l["source"], l["amount"]) for l in got] == [("unstated", 17000)]


def test_anything_unclear_goes_to_an_agent():
    warrant = "To see if the Town will vote to raise and appropriate a sum of money."
    two = "MOTION MADE: That the Town raise and appropriate $10,000 for a and $20,000 for b.\nMOTION PASSED."
    amended = "MOTION MADE: That the Town raise and appropriate $10,000.\nAMENDMENT MADE: make it $5,000.\nMOTION PASSED."
    either = "To see if the Town will vote to raise and appropriate, or transfer from Free Cash, the sum of $5,000."
    assert m.read_rules("capital", warrant, two) is None
    assert m.read_rules("capital", warrant, amended) is None
    assert m.read_rules("capital", either, "") is None
    assert m.read_rules("operating_budget", warrant, "") is None


def test_an_agents_lines_must_quote_and_print_the_figure():
    text = "Transfer from Free Cash 1,155,194\nAND raise 48, 484,384"
    ok = {"recurring": True, "lines": [{"use": "spend", "source": "free_cash", "amount": 1155194,
                                        "quote": "Transfer from Free Cash 1,155,194"}]}
    assert m.check_entry(ok, text) == []
    assert m.printed(48484384, text)
    bad = {"lines": [{"use": "spend", "source": "free_cash", "amount": 155194, "quote": "Transfer from Free Cash 1,155,194"}]}
    assert "does not print" in m.check_entry(bad, text)[0]
    made_up = {"lines": [{"use": "spend", "source": "levy", "amount": 5, "quote": "raise $5"}]}
    assert "not in the article" in m.check_entry(made_up, text)[0]
