"use client";

import { useEffect } from "react";

/**
 * On a phone, tables are shown as stacked cards (app/globals.css, max-width 640px), with
 * each cell labelled by its column heading. This copies every table's column headings
 * onto its cells as data-label, and keeps doing so as rows load or change, so no page
 * has to label its cells by hand.
 */
function labelTables() {
  document.querySelectorAll("table").forEach((table) => {
    const headings = Array.from(table.querySelectorAll("thead tr:first-child th")).map((th) =>
      (th.textContent ?? "").replace(/[↑↓]/g, "").trim(),
    );
    if (headings.length === 0) return;
    table.querySelectorAll("tbody tr").forEach((row) => {
      let col = 0;
      Array.from(row.children).forEach((cell) => {
        const label = headings[col] ?? "";
        if (cell.getAttribute("data-label") !== label) cell.setAttribute("data-label", label);
        col += Number(cell.getAttribute("colspan") ?? 1);
      });
    });
  });
}

export default function TableCellLabels() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(labelTables);
    };
    labelTables();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
