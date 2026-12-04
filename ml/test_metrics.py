from convert_annotations import to_bio
from metrics import bio_to_spans, skill_set_prf, span_prf


def test_bio_to_spans():
    assert bio_to_spans(["O", "B-SKILL", "I-SKILL", "O", "B-SKILL"]) == {(1, 3), (4, 5)}
    assert bio_to_spans(["I-SKILL", "I-SKILL"]) == {(0, 2)}


def test_strict_vs_lenient():
    gold, pred = [{(0, 2)}], [{(0, 1)}]
    assert span_prf(gold, pred).f1 == 0.0
    assert span_prf(gold, pred, lenient=True).f1 == 1.0


def test_skill_set():
    r = skill_set_prf([{"a", "b"}], [{"a", "c"}])
    assert (r.tp, r.fp, r.fn) == (1, 1, 1) and abs(r.f1 - 0.5) < 1e-9


def test_to_bio():
    text = "I know Machine Learning and SQL"
    tokens, tags = to_bio(text, [(7, 23), (28, 31)])
    assert tags == ["O", "O", "B-SKILL", "I-SKILL", "O", "B-SKILL"]
