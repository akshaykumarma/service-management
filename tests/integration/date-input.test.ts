import { describe, expect, it } from "vitest";
import { displayToIso, isoToDisplay } from "@/components/date-input";
import { formatDate } from "@/lib/format/date";

describe("dd/mm/yyyy date field conversions", () => {
  it("shows yyyy-mm-dd values as dd/mm/yyyy", () => {
    expect(isoToDisplay("2026-12-05")).toBe("05/12/2026");
    expect(isoToDisplay("")).toBe("");
  });

  it("reads dd/mm/yyyy (with or without slashes) back as yyyy-mm-dd", () => {
    expect(displayToIso("05/12/2026")).toBe("2026-12-05");
    expect(displayToIso("05122026")).toBe("2026-12-05");
    expect(displayToIso("29/02/2028")).toBe("2028-02-29");
  });

  it("refuses incomplete or impossible dates", () => {
    expect(displayToIso("05/12/26")).toBeNull();
    expect(displayToIso("31/02/2026")).toBeNull();
    expect(displayToIso("29/02/2027")).toBeNull();
    expect(displayToIso("12/13/2026")).toBeNull(); // mm/dd typed by mistake
  });

  it("formatDate is dd/mm/yyyy", () => {
    expect(formatDate(new Date(2026, 0, 7))).toBe("07/01/2026");
  });
});
