import { Link, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { NotFound } from "@/app/screens/NotFound";
import { useViewer } from "@/data/viewer";
import { PageHeader } from "@/ui/PageHeader";
import { DetailBack } from "./components";

const TABS = [
  { to: "/settings/admin", label: "Overview" },
  { to: "/settings/admin/feedback", label: "Feedback" },
  { to: "/settings/admin/reports", label: "Reports" },
  { to: "/settings/admin/stats", label: "Stats" },
  { to: "/settings/admin/users", label: "Users" },
  { to: "/settings/admin/shares", label: "Shares" },
  { to: "/settings/admin/broadcast", label: "Broadcast" },
  { to: "/settings/admin/audit", label: "Audit log" },
] as const;

/**
 * The admin area. Only admins get it: everyone else sees the not-found page, and while an
 * admin impersonates, the viewer is the target, so it hides like the Admin row does on iOS.
 */
export function AdminLayout() {
  const viewer = useViewer();
  const { pathname } = useLocation();
  const [detail, setDetail] = useState<{ onBack: () => void } | null>(null);
  const tabs = useRef<HTMLElement>(null);

  // The tabs scroll sideways when they don't fit, so keep the open one in view.
  useEffect(() => {
    tabs.current?.querySelector("[data-status=active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  if (viewer.role !== "admin" || viewer.is_impersonating) return <NotFound />;
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-10 md:px-8">
      <PageHeader title="Admin" back={detail ? { to: ".", search: {} } : { to: "/settings" }} onBack={detail?.onBack} backOnNarrowOnly />
      <nav ref={tabs} aria-label="Admin sections" className="-mx-4 mb-5 overflow-x-auto px-4 [scrollbar-width:none] md:-mx-8 md:px-8">
        <ul className="flex w-max gap-1.5">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <Link
                to={tab.to}
                activeOptions={{ exact: true }}
                className="flex min-h-11 items-center rounded-full bg-surface px-4 text-subheadline font-medium whitespace-nowrap text-text-2 transition-colors hover:bg-surface-2 data-[status=active]:bg-brand data-[status=active]:text-on-brand"
              >
                {tab.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <DetailBack.Provider value={setDetail}>
        <Outlet />
      </DetailBack.Provider>
    </div>
  );
}
