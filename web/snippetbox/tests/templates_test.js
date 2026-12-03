'use strict';

/*
 * cmd/web/templates_test.js — chapter 14.1.
 *
 *     func TestHumanDate(t *testing.T) { ... }
 *
 * The table comes straight from the book: UTC, the zero value, and a CET time
 * that must be rendered in UTC. Set HUMAN_DATE_BUGGY=1 to run against the
 * pre-test version of humanDate() and watch two of the three fail with the
 * messages on p. 338.
 */

const views = require('../snippetviews');

/*
 * A time.Time, modelled the way the test needs it: an instant (ms since the
 * epoch) plus the location it was constructed in. utc() returns the wall clock
 * in UTC; wall() returns it in the original location — which is exactly the
 * difference between the two versions of humanDate().
 *
 *     time.Date(2022, 3, 17, 10, 15, 0, 0, time.UTC)
 *     time.Date(2022, 3, 17, 10, 15, 0, 0, time.FixedZone("CET", 1*60*60))
 */
function goTime(y, mo, d, h, mi, zoneOffsetMinutes) {
  const offset = zoneOffsetMinutes || 0;
  const instant = Date.UTC(y, mo - 1, d, h, mi, 0, 0) - offset * 60000;
  const at = (msOffset) => {
    const dt = new Date(instant + msOffset);
    return {
      year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate(),
      hour: dt.getUTCHours(), minute: dt.getUTCMinutes(),
    };
  };
  return { isZero: false, utc: () => at(0), wall: () => at(offset * 60000) };
}

// time.Time{} — the zero value: 1 January, year 1, 00:00 UTC.
const zeroTime = {
  isZero: true,
  utc: () => ({ year: 1, month: 1, day: 1, hour: 0, minute: 0 }),
  wall: () => ({ year: 1, month: 1, day: 1, hour: 0, minute: 0 }),
};

function TestHumanDate(t) {
  const humanDate = process.env.HUMAN_DATE_BUGGY
    ? views.humanDateBuggy
    : views.humanDate;

  const tests = [
    { name: 'UTC', tm: goTime(2022, 3, 17, 10, 15, 0), want: '17 Mar 2022 at 10:15' },
    { name: 'Empty', tm: zeroTime, want: '' },
    // CET is one hour ahead of UTC, so the output must read 09:15.
    { name: 'CET', tm: goTime(2022, 3, 17, 10, 15, 60), want: '17 Mar 2022 at 09:15' },
  ];

  for (const tt of tests) {
    t.Run(tt.name, (sub) => {
      const hd = humanDate(tt.tm);
      //     if hd != tt.want {
      //         t.Errorf("got %q; want %q", hd, tt.want)
      //     }
      // The %q verbs are why the book's failure output is quoted on both
      // sides — it makes a missing space or a trailing newline obvious.
      if (hd !== tt.want) {
        sub.Errorf('got %q; want %q', hd, tt.want);
        sub.logs[sub.logs.length - 1].file = 'templates_test.go:44';
      }
    });
  }
}

module.exports = { name: 'TestHumanDate', fn: TestHumanDate, file: 'templates_test.go' };
