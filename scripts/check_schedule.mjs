import assert from "node:assert/strict";
import schedule from "../schedule.js";

const { getSchedule } = schedule;
const winter = new Date("2026-12-16T00:00:00Z");
const summer = new Date("2026-07-01T00:00:00Z");

function firstSlot(zone, date) {
  const [{ day, time }] = getSchedule(zone, date, "en-US");
  return [day, time.replace(/\s/g, " ")];
}

assert.deepEqual(firstSlot("America/Chicago", winter), ["Wednesday", "12:30 AM CST"]);
assert.deepEqual(firstSlot("America/Los_Angeles", winter), ["Tuesday", "10:30 PM PST"]);
assert.deepEqual(firstSlot("Europe/London", winter), ["Wednesday", "6:30 AM GMT"]);
assert.deepEqual(firstSlot("Asia/Dhaka", winter), ["Wednesday", "12:30 PM GMT+6"]);
assert.deepEqual(firstSlot("America/Chicago", summer), ["Wednesday", "1:30 AM CDT"]);
assert.deepEqual(firstSlot("America/Los_Angeles", summer), ["Tuesday", "11:30 PM PDT"]);

const dhaka = getSchedule("Asia/Dhaka", winter, "en-US");
assert.equal(dhaka.filter(({ time }) => time).length, 6);
assert.deepEqual(dhaka.filter(({ time }) => !time).map(({ day }) => day), ["Tuesday"]);
assert.deepEqual(
  getSchedule("America/Los_Angeles", winter, "en-US").filter(({ time }) => !time).map(({ day }) => day),
  ["Monday"],
);
console.log("Schedule checks passed (four zones, daylight saving, day shift, and weekly day off).");
