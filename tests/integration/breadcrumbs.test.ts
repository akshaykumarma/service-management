import { describe, expect, it } from "vitest";
import { crumbsForPath } from "@/components/breadcrumbs";

describe("Breadcrumb trails", () => {
  it("names every logged-in page", () => {
    const pages = [
      "/board",
      "/demo-board",
      "/tickets/new",
      "/reports",
      "/team",
      "/admin/stores",
      "/admin/machine-models",
      "/admin/catalogue",
      "/admin/activity",
      "/admin/templates",
      "/tickets/abc",
      "/demo-tickets/abc",
    ];
    for (const page of pages) expect(crumbsForPath(page, null).length, page).toBeGreaterThan(0);
  });

  it("links back to the parent page, and only the parent", () => {
    expect(crumbsForPath("/tickets/new", null)).toEqual([
      { label: "Service Board", href: "/board" },
      { label: "New ticket" },
    ]);
    expect(crumbsForPath("/admin/stores/", null)).toEqual([{ label: "Admin" }, { label: "Stores" }]);
    expect(crumbsForPath("/admin/templates", null)).toEqual([{ label: "Super Admin" }, { label: "Message templates" }]);
  });

  it("uses the ticket number once the page knows it", () => {
    expect(crumbsForPath("/tickets/123", null)).toEqual([{ label: "Service Board", href: "/board" }, { label: "Ticket" }]);
    expect(crumbsForPath("/tickets/123", "BLP-2026-00031")[1]).toEqual({ label: "Ticket BLP-2026-00031" });
    expect(crumbsForPath("/demo-tickets/9", "BLP-DEMO-2026-00012")).toEqual([
      { label: "Demo Board", href: "/demo-board" },
      { label: "Demo ticket BLP-DEMO-2026-00012" },
    ]);
  });
});
