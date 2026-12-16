"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export interface Crumb {
  label: string;
  /** Omitted for the current page, and for a grouping with no page of its own (e.g. "Admin"). */
  href?: string;
}

/** Renders a trail; the last crumb is the current page. */
export function Breadcrumbs({ items, wide }: { items: Crumb[]; wide?: boolean }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className={wide ? "breadcrumbs breadcrumbs--wide" : "breadcrumbs"}>
      <ol>
        {items.map((crumb, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${i}-${crumb.label}`}>
              {last ? (
                <span aria-current="page">{crumb.label}</span>
              ) : crumb.href ? (
                <a href={crumb.href}>{crumb.label}</a>
              ) : (
                <span>{crumb.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * A detail page (e.g. a ticket) can name itself more precisely than the URL can — its
 * ticket number — by calling useBreadcrumbLabel once its data has loaded.
 */
const CurrentLabelContext = createContext<{
  label: string | null;
  setLabel: (label: string | null) => void;
}>({
  label: null,
  setLabel: () => {},
});

export function BreadcrumbProvider({ children }: { children: React.ReactNode }) {
  const [label, setLabel] = useState<string | null>(null);
  return (
    <CurrentLabelContext.Provider value={{ label, setLabel }}>
      {children}
    </CurrentLabelContext.Provider>
  );
}

export function useBreadcrumbLabel(label: string | null | undefined) {
  const { setLabel } = useContext(CurrentLabelContext);
  useEffect(() => {
    setLabel(label ?? null);
    return () => setLabel(null);
  }, [label, setLabel]);
}

const SERVICE_BOARD: Crumb = { label: "Service Board", href: "/board" };
const DEMO_BOARD: Crumb = { label: "Demo Board", href: "/demo-board" };
const ADMIN: Crumb = { label: "Admin" };
const SUPER_ADMIN: Crumb = { label: "Super Admin" };

/** The trail for a logged-in page, worked out from its address. */
export function crumbsForPath(pathname: string, currentLabel: string | null): Crumb[] {
  const fixed: Record<string, Crumb[]> = {
    "/board": [{ label: "Service Board" }],
    "/demo-board": [{ label: "Demo Board" }],
    "/tickets/new": [SERVICE_BOARD, { label: "New ticket" }],
    "/reports": [{ label: "Reports" }],
    "/team": [ADMIN, { label: "Team" }],
    "/admin/stores": [ADMIN, { label: "Stores" }],
    "/admin/machine-models": [ADMIN, { label: "Machine models" }],
    "/admin/catalogue": [ADMIN, { label: "Catalogue" }],
    "/admin/activity": [SUPER_ADMIN, { label: "Login & activity" }],
    "/admin/templates": [SUPER_ADMIN, { label: "Message templates" }],
  };
  const path = pathname.replace(/\/+$/, "") || "/";
  if (fixed[path]) return fixed[path];
  if (path.startsWith("/tickets/"))
    return [SERVICE_BOARD, { label: currentLabel ? `Ticket ${currentLabel}` : "Ticket" }];
  if (path.startsWith("/demo-tickets/")) {
    return [DEMO_BOARD, { label: currentLabel ? `Demo ticket ${currentLabel}` : "Demo ticket" }];
  }
  return [];
}

/** The breadcrumb bar shown above every logged-in page (app/(dashboard)/layout.tsx). */
export function AppBreadcrumbs() {
  const pathname = usePathname() ?? "/";
  const { label } = useContext(CurrentLabelContext);
  const wide = pathname === "/board" || pathname === "/demo-board";
  return <Breadcrumbs items={crumbsForPath(pathname, label)} wide={wide} />;
}
