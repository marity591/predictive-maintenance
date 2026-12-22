import unittest
from event_lab import Display,initial,current,past,fresh,replace,demo,permutations_check

class Events(unittest.TestCase):
    def test_oracle(self):
        # Expected final action counts and monitored state, based on the written acceptance rules.
        targets=[(0,0,3,'正常'),(0,0,3,'正常'),(0,0,3,'正常'),(0,0,3,'正常'),
          (0,1,2,'正常'),(0,1,2,'正常'),(0,1,3,'正常'),(0,1,3,'正常'),
          (1,0,3,'异常'),(1,0,3,'异常'),(1,0,3,'异常'),(0,1,1,'正常'),(0,1,3,'正常')]
        cases=demo()
        self.assertEqual(len(cases),len(targets))
        for row,expected in zip(cases,targets):
            with self.subTest(row['title']):
                self.assertEqual((row['alarms'],row['review'],row['written'],row['steps'][-1]['current']),expected)
    def test_no_transient_false_alerts(self):
        checks=permutations_check()
        self.assertEqual(len(checks),3)
        self.assertEqual(sum(v['naive'] for v in checks),2)
        self.assertEqual(sum(v['new'] for v in checks),0)
    def test_conflict_does_not_overwrite(self):
        s=Display();s.accept(initial);s.accept(current);s.accept(replace(current,value='异常'))
        self.assertEqual(s.log[current.key],current);self.assertEqual(s.current['A'],current)
        self.assertEqual(len(s.review),1)
    def test_ambiguous_anomaly_remains_visible(self):
        s=Display();s.accept(initial);e=replace(fresh,source=None)
        self.assertIn('待核对',s.accept(e));self.assertEqual(s.review,[e])
        self.assertEqual(s.current['A'],initial)
    def test_real_alert_once(self):
        s=Display()
        for e in (initial,current,fresh,past,fresh):s.accept(e)
        self.assertEqual(s.flags,[fresh.key]);self.assertEqual(s.current['A'],fresh)

