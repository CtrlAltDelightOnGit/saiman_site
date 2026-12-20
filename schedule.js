// The stream starts at 12:30 p.m. in Dhaka (06:30 UTC), except on Tuesday.
(function (root) {
  function getSchedule(timeZone, date = new Date(), locale) {
    const dhakaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(date);
    const part = (name) => Number(dhakaDate.find(({ type }) => type === name).value);
    const dayFormatter = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone });
    const timeFormatter = new Intl.DateTimeFormat(locale, {
      hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone,
    });
    const start = part("day");
    const year = part("year");
    const month = part("month") - 1;

    return Array.from({ length: 7 }, (_, offset) => {
      const instant = new Date(Date.UTC(year, month, start + offset, 6, 30));
      return {
        dateTime: instant.toISOString(),
        day: dayFormatter.format(instant),
        time: instant.getUTCDay() === 2 ? null : timeFormatter.format(instant),
      };
    });
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { getSchedule };
  } else {
    root.getSchedule = getSchedule;
  }
})(globalThis);
