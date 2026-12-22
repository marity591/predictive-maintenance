import unittest
from math import isclose
from evaluate import compare, load_rows, scores, select

class Check(unittest.TestCase):
    def setUp(self):
        self.rows = load_rows()

    def test_totals(self):
        a = compare(self.rows)
        self.assertEqual((a["reviewed"], a["errors"], a["caught"], a["missed"]), (75, 58, 37, 21))
        self.assertEqual((a["fixed_reviewed"], a["fixed_caught"]), (127, 49))
        self.assertEqual(a["disagreement_first"], 32)
        self.assertTrue(isclose(a["random_expectation"], 16.931, abs_tol=0.001))

    def test_no_labels_or_input_order_needed(self):
        masked = [{k:v for k,v in row.items() if k!="actual"} for row in self.rows]
        self.assertEqual(select(masked), select(self.rows[::-1]))

    def test_limits(self):
        self.assertEqual(select(self.rows, 0), set())
        self.assertEqual(len(select(self.rows, 100)), 257)
        with self.assertRaises(ValueError):
            select(self.rows, 110)
        prev=set()
        for pct in range(101):
            ids=select(self.rows,pct)
            self.assertTrue(prev <= ids)
            prev=ids

    def test_integer_tie_break(self):
        batch=[dict(id=i,period="a",margin=.1) for i in (12,3,1,14)]
        self.assertEqual(select(batch,50), {1,3})

    def test_model_scores(self):
        self.assertEqual(scores(self.rows,"pred")[0],199)
        self.assertEqual(scores(self.rows,"tfidf")[0],162)
        self.assertAlmostEqual(scores(self.rows,"pred")[2],.7550,places=4)

if __name__=="__main__":
    unittest.main()

