"""표준 라이브러리만으로 실행: cd Backend/python && python -m unittest discover -s tests -v"""
import unittest

from modules.days import DEFAULT_DAYS, MAX_DAYS, MISSING, parse_days


class ParseDaysTest(unittest.TestCase):

    def test_missing_uses_default(self):
        self.assertEqual(parse_days(MISSING), DEFAULT_DAYS)
        self.assertEqual(DEFAULT_DAYS, 1)

    def test_upper_bound_matches_spring(self):
        self.assertEqual(MAX_DAYS, 10)

    def test_valid_range(self):
        for value in (1, 5, 10):
            self.assertEqual(parse_days(value), value)

    def test_out_of_range_is_rejected(self):
        for value in (0, -1, 11, 10 ** 12):
            with self.subTest(value=value), self.assertRaises(ValueError):
                parse_days(value)

    def test_non_integer_is_rejected(self):
        for value in ("3", "abc", 2.5, 3.0, None, True, False, [], {}):
            with self.subTest(value=value), self.assertRaises(ValueError):
                parse_days(value)


if __name__ == "__main__":
    unittest.main()
