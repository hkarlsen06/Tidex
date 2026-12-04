import { describe, expect, test } from "bun:test";
import { decodeICS, shiftsFromICS } from "./ics";

const OSLO = "Europe/Oslo";

/** A calendar with one event per entry, each entry the lines between BEGIN:VEVENT and END:VEVENT. */
const calendar = (...events: string[][]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");

const read = (lines: string[], zone = OSLO) => shiftsFromICS(calendar(lines), zone);
const summary = (shifts: ReturnType<typeof shiftsFromICS>) => shifts.map((s) => `${s.date} ${s.startTime}-${s.endTime}`);

describe("times", () => {
  test("UTC times are shown in the import zone, in winter and in summer", () => {
    const winter = read(["DTSTART:20250310T080000Z", "DTEND:20250310T160000Z"]);
    expect(summary(winter)).toEqual(["2025-03-10 09:00-17:00"]);
    const summer = read(["DTSTART:20250701T060000Z", "DTEND:20250701T140000Z"]);
    expect(summary(summer)).toEqual(["2025-07-01 08:00-16:00"]);
  });

  test("floating times are read in the import zone", () => {
    expect(summary(read(["DTSTART:20250310T090000", "DTEND:20250310T170000"], "Asia/Tokyo"))).toEqual(["2025-03-10 09:00-17:00"]);
  });

  test("a TZID is converted to the import zone, including the date", () => {
    const shifts = read([
      "DTSTART;TZID=America/New_York:20250115T090000",
      "DTEND;TZID=America/New_York:20250115T170000",
    ]);
    expect(summary(shifts)).toEqual(["2025-01-15 15:00-23:00"]);

    const evening = read([
      "DTSTART;TZID=America/New_York:20250115T200000",
      "DTEND;TZID=America/New_York:20250115T220000",
    ]);
    expect(summary(evening)).toEqual(["2025-01-16 02:00-04:00"]);
  });

  test("a vendor path before the TZID is trimmed to its last two parts", () => {
    const shifts = read([
      "DTSTART;TZID=/mozilla.org/20050126_1/America/New_York:20250115T090000",
      "DTEND;TZID=/mozilla.org/20050126_1/America/New_York:20250115T170000",
    ]);
    expect(summary(shifts)).toEqual(["2025-01-15 15:00-23:00"]);
  });

  test("a Windows zone name falls back to the import zone", () => {
    const shifts = read([
      'DTSTART;TZID="W. Europe Standard Time":20250115T090000',
      'DTEND;TZID="W. Europe Standard Time":20250115T170000',
    ]);
    expect(summary(shifts)).toEqual(["2025-01-15 09:00-17:00"]);
  });

  test("seconds are dropped", () => {
    expect(summary(read(["DTSTART:20250310T090059", "DTEND:20250310T170030"]))).toEqual(["2025-03-10 09:00-17:00"]);
  });

  test("a time like 0900 without seconds is read", () => {
    expect(summary(read(["DTSTART:20250310T0900", "DTEND:20250310T1700"]))).toEqual(["2025-03-10 09:00-17:00"]);
  });
});

describe("daylight saving time", () => {
  test("the clock change shows in a UTC shift that spans it", () => {
    // Oslo springs forward at 01:00 UTC on 2025-03-30: 22:00 CET to 07:00 CEST.
    const spring = read(["DTSTART:20250329T210000Z", "DTEND:20250330T050000Z"]);
    expect(summary(spring)).toEqual(["2025-03-29 22:00-07:00"]);
    // It falls back at 01:00 UTC on 2025-10-26: 22:00 CEST to 05:00 CET.
    const fall = read(["DTSTART:20251025T200000Z", "DTEND:20251026T040000Z"]);
    expect(summary(fall)).toEqual(["2025-10-25 22:00-05:00"]);
  });

  test("a floating shift across the change keeps the wall-clock times it was written with", () => {
    const spring = read(["DTSTART;TZID=Europe/Oslo:20250329T220000", "DTEND;TZID=Europe/Oslo:20250330T060000"]);
    expect(summary(spring)).toEqual(["2025-03-29 22:00-06:00"]);
    expect(spring[0].end - spring[0].start).toBe(7 * 3600_000);
    const fall = read(["DTSTART:20251025T220000", "DTEND:20251026T060000"]);
    expect(summary(fall)).toEqual(["2025-10-25 22:00-06:00"]);
    expect(fall[0].end - fall[0].start).toBe(9 * 3600_000);
  });

  test("a time that does not exist moves to after the gap, and one that happens twice takes the first", () => {
    const gap = read(["DTSTART:20250330T023000", "DTEND:20250330T040000"]);
    expect(summary(gap)).toEqual(["2025-03-30 03:30-04:00"]);
    const twice = read(["DTSTART:20251026T023000", "DTEND:20251026T030000"]);
    expect(twice[0].start).toBe(Date.UTC(2025, 9, 26, 0, 30));
    expect(summary(twice)).toEqual(["2025-10-26 02:30-03:00"]);
  });
});

describe("midnight", () => {
  test("an overnight shift keeps its start date", () => {
    expect(summary(read(["DTSTART:20250310T220000", "DTEND:20250311T060000"]))).toEqual(["2025-03-10 22:00-06:00"]);
  });

  test("a shift that ends at midnight ends at 24:00", () => {
    expect(summary(read(["DTSTART:20250310T180000", "DTEND:20250311T000000"]))).toEqual(["2025-03-10 18:00-24:00"]);
  });

  test("a shift that starts at midnight is an ordinary morning shift", () => {
    expect(summary(read(["DTSTART:20250310T000000", "DTEND:20250310T080000"]))).toEqual(["2025-03-10 00:00-08:00"]);
  });
});

describe("what is skipped", () => {
  test("all-day events", () => {
    expect(read(["DTSTART;VALUE=DATE:20250310", "DTEND;VALUE=DATE:20250311"])).toHaveLength(0);
  });

  test("cancelled events, whatever the case", () => {
    expect(read(["DTSTART:20250310T090000", "DTEND:20250310T170000", "STATUS:CANCELLED"])).toHaveLength(0);
    expect(read(["DTSTART:20250310T090000", "DTEND:20250310T170000", "STATUS:cancelled"])).toHaveLength(0);
    expect(read(["DTSTART:20250310T090000", "DTEND:20250310T170000", "STATUS:CONFIRMED"])).toHaveLength(1);
  });

  test("events without an end", () => {
    expect(read(["DTSTART:20250310T090000"])).toHaveLength(0);
    expect(read(["DTSTART:20250310T090000", "DURATION:PT8H"])).toHaveLength(0);
  });

  test("zero-length and backwards events", () => {
    expect(read(["DTSTART:20250310T090000", "DTEND:20250310T090000"])).toHaveLength(0);
    expect(read(["DTSTART:20250310T170000", "DTEND:20250310T090000"])).toHaveLength(0);
  });

  test("events of 24 hours or longer, but not 23 hours 59 minutes", () => {
    expect(read(["DTSTART:20250310T090000", "DTEND:20250311T090000"])).toHaveLength(0);
    expect(read(["DTSTART:20250310T090000", "DTEND:20250312T090000"])).toHaveLength(0);
    expect(summary(read(["DTSTART:20250310T090000", "DTEND:20250311T085900"]))).toEqual(["2025-03-10 09:00-08:59"]);
  });

  test("events whose start and end are the same minute", () => {
    expect(read(["DTSTART:20250310T090000", "DTEND:20250310T090030"])).toHaveLength(0);
  });

  test("values that are not dates", () => {
    expect(read(["DTSTART:tomorrow", "DTEND:later"])).toHaveLength(0);
    expect(read(["DTSTART:20250310", "DTEND:20250310"])).toHaveLength(0);
    expect(read(["DTSTART:20250310T09", "DTEND:20250310T17"])).toHaveLength(0);
  });

  test("an RRULE adds nothing: only the first occurrence is read", () => {
    const shifts = read(["DTSTART:20250310T090000", "DTEND:20250310T170000", "RRULE:FREQ=DAILY;COUNT=5"]);
    expect(summary(shifts)).toEqual(["2025-03-10 09:00-17:00"]);
  });

  test("anything that is not a VEVENT", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VTODO",
      "DTSTART:20250310T090000",
      "DTEND:20250310T170000",
      "END:VTODO",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(shiftsFromICS(text, OSLO)).toHaveLength(0);
  });
});

describe("file format", () => {
  test("folded lines are joined, with CRLF, LF or CR line ends", () => {
    const lines = ["DTSTART:2025", " 0310T0900", "\t00", "DTEND:20250310T170000", "SUMMARY:Closing sh", " ift"];
    for (const eol of ["\r\n", "\n", "\r"]) {
      const text = ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join(eol);
      const shifts = shiftsFromICS(text, OSLO);
      expect(summary(shifts)).toEqual(["2025-03-10 09:00-17:00"]);
      expect(shifts[0].title).toBe("Closing shift");
    }
  });

  test("a blank line between a line and its fold does not break the fold", () => {
    const text = ["BEGIN:VEVENT", "DTSTART:20250310T090000", "", " ", "DTEND:20250310T170000", "END:VEVENT"].join("\r\n");
    expect(shiftsFromICS(text, OSLO)).toHaveLength(1);
  });

  test("property names and the BEGIN/END markers are case-insensitive", () => {
    const text = ["begin:vevent", "dtstart:20250310T090000", "dtend:20250310T170000", "end:vevent"].join("\n");
    expect(shiftsFromICS(text, OSLO)).toHaveLength(1);
  });

  test("a colon inside a quoted parameter does not end the name", () => {
    const shifts = read([
      'DTSTART;X-NOTE="a:b";TZID=America/New_York:20250115T090000',
      "DTEND;TZID=America/New_York:20250115T170000",
    ]);
    expect(summary(shifts)).toEqual(["2025-01-15 15:00-23:00"]);
  });

  test("properties of a nested VALARM are ignored and the first occurrence of a property wins", () => {
    const shifts = read([
      "BEGIN:VALARM",
      "TRIGGER:-PT15M",
      "SUMMARY:Alarm text",
      "DTSTART:20250101T000000",
      "END:VALARM",
      "DTSTART:20250310T090000",
      "DTEND:20250310T170000",
      "SUMMARY:Morning",
      "SUMMARY:Second summary",
    ]);
    expect(summary(shifts)).toEqual(["2025-03-10 09:00-17:00"]);
    expect(shifts[0].title).toBe("Morning");
  });

  test("a summary is unescaped", () => {
    const shifts = read([
      "DTSTART:20250310T090000",
      "DTEND:20250310T170000",
      "SUMMARY:Bar\\, kitchen\; early\\nshift \\\\ team",
    ]);
    expect(shifts[0].title).toBe("Bar, kitchen; early shift \\ team");
  });

  test("a missing or blank summary gives no title", () => {
    expect(read(["DTSTART:20250310T090000", "DTEND:20250310T170000"])[0].title).toBeNull();
    expect(read(["DTSTART:20250310T090000", "DTEND:20250310T170000", "SUMMARY:  "])[0].title).toBeNull();
  });

  test("text that is not UTF-8 is read as Latin-1", () => {
    const latin1 = Uint8Array.from([..."Vakt på kjøkken"].map((c) => c.charCodeAt(0)));
    expect(decodeICS(latin1.buffer)).toBe("Vakt på kjøkken");
    expect(decodeICS(new TextEncoder().encode("Vakt på kjøkken").buffer as ArrayBuffer)).toBe("Vakt på kjøkken");
  });
});

describe("the result", () => {
  test("is sorted by start and has each date and time pair once", () => {
    const shifts = shiftsFromICS(
      calendar(
        ["DTSTART:20250312T090000", "DTEND:20250312T170000", "SUMMARY:C"],
        ["DTSTART:20250310T090000", "DTEND:20250310T170000", "SUMMARY:A"],
        ["DTSTART:20250310T090000", "DTEND:20250310T170000", "SUMMARY:A again"],
        ["DTSTART:20250311T180000", "DTEND:20250311T230000", "SUMMARY:B"],
      ),
      OSLO,
    );
    expect(summary(shifts)).toEqual(["2025-03-10 09:00-17:00", "2025-03-11 18:00-23:00", "2025-03-12 09:00-17:00"]);
    expect(shifts.map((s) => s.title)).toEqual(["A", "B", "C"]);
    expect(shifts.map((s) => s.id)).toEqual(["2025-03-10 09:00 17:00", "2025-03-11 18:00 23:00", "2025-03-12 09:00 17:00"]);
  });

  test("an empty file gives no shifts", () => {
    expect(shiftsFromICS("", OSLO)).toHaveLength(0);
  });
});
