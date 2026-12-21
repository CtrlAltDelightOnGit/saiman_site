import assert from "node:assert/strict";
import schedule from "../schedule.js";

const { getSchedule, getScheduleSummary } = schedule;
const winter = new Date("2026-12-16T00:00:00Z"); // Wed in UTC/Dhaka, Tue 6 PM in Chicago, Wed 1 PM in Auckland
const summer = new Date("2026-07-01T00:00:00Z");

// Fixed Mon-Sun order in every zone
const chicagoWinter = getSchedule("America/Chicago", winter, "en-US");
assert.deepEqual(
  chicagoWinter.map(({ shortDay }) => shortDay),
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
);
assert.equal(chicagoWinter.filter(({ isToday }) => isToday).length, 1);
assert.equal(chicagoWinter.find(({ isToday }) => isToday).shortDay, "Tue");

// Summary lines across zones, DST, and day shifts
assert.equal(
  getScheduleSummary("America/Chicago", winter, "en-US").text,
  "12:30 AM CST · Wed to Mon · Tue off",
);
assert.equal(
  getScheduleSummary("America/Chicago", summer, "en-US").text,
  "1:30 AM CDT · Wed to Mon · Tue off",
);
assert.equal(
  getScheduleSummary("America/Los_Angeles", winter, "en-US").text,
  "10:30 PM PST · Tue to Sun · Mon off",
);
assert.equal(
  getScheduleSummary("America/Los_Angeles", summer, "en-US").text,
  "11:30 PM PDT · Tue to Sun · Mon off",
);
assert.equal(
  getScheduleSummary("Asia/Dhaka", winter, "en-US").text,
  "12:30 PM GMT+6 · Wed to Mon · Tue off",
);
assert.equal(
  getScheduleSummary("Europe/London", winter, "en-US").text,
  "6:30 AM GMT · Wed to Mon · Tue off",
);

// Pacific/Auckland (UTC+13 in December): 06:30 UTC -> 7:30 PM GMT+13, Tue off, Today is Wed
const aucklandWinter = getScheduleSummary("Pacific/Auckland", winter, "en-US");
assert.equal(aucklandWinter.slots.filter(({ time }) => time).length, 6);
assert.equal(aucklandWinter.offDay, "Tue off");
assert.equal(aucklandWinter.range, "Wed to Mon");
assert.equal(aucklandWinter.slots.find(({ isToday }) => isToday).shortDay, "Wed");
assert.match(aucklandWinter.time, /^7:30 PM /);

console.log("Schedule checks passed (Mon-Sun order, Today badge, five zones, DST, day shift, and summary).");
