// The stream starts at 12:30 p.m. in Dhaka (06:30 UTC), except on Tuesday.
(function (root) {
  const WEEKDAY_ORDER = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

  function getSchedule(timeZone, date = new Date(), locale) {
    const dhakaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(date);
    const part = (name) => Number(dhakaDate.find(({ type }) => type === name).value);
    const orderFormatter = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone });
    const dayFormatter = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone });
    const shortDayFormatter = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone });
    const timeFormatter = new Intl.DateTimeFormat(locale, {
      hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone,
    });
    const todayOrder = WEEKDAY_ORDER[orderFormatter.format(date)];
    const start = part("day");
    const year = part("year");
    const month = part("month") - 1;

    const slots = Array.from({ length: 7 }, (_, offset) => {
      const instant = new Date(Date.UTC(year, month, start + offset, 6, 30));
      const order = WEEKDAY_ORDER[orderFormatter.format(instant)];
      return {
        order,
        dateTime: instant.toISOString(),
        day: dayFormatter.format(instant),
        shortDay: shortDayFormatter.format(instant),
        time: instant.getUTCDay() === 2 ? null : timeFormatter.format(instant),
        isToday: order === todayOrder,
      };
    });

    return slots.sort((a, b) => a.order - b.order);
  }

  function getScheduleSummary(timeZone, date = new Date(), locale) {
    const slots = getSchedule(timeZone, date, locale);
    const offIndex = slots.findIndex((slot) => !slot.time);
    const startSlot = slots[(offIndex + 1) % 7];
    const endSlot = slots[(offIndex + 6) % 7];
    const offSlot = slots[offIndex];
    const time = startSlot.time.replace(/\s+/g, " ");
    return {
      time,
      range: `${startSlot.shortDay} to ${endSlot.shortDay}`,
      offDay: `${offSlot.shortDay} off`,
      text: `${time} \u00b7 ${startSlot.shortDay} to ${endSlot.shortDay} \u00b7 ${offSlot.shortDay} off`,
      slots,
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { getSchedule, getScheduleSummary };
  } else {
    root.getSchedule = getSchedule;
    root.getScheduleSummary = getScheduleSummary;
  }
})(globalThis);
