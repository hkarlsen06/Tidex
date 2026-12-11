import { Link, Outlet, useLocation, useRouter } from "@tanstack/react-router";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { NotFound } from "@/app/screens/NotFound";
import { useViewer } from "@/data/viewer";
import { fade, RISE, spring } from "@/ui/motion";
import { PageHeader } from "@/ui/PageHeader";
import { DetailBack, type DetailBackLink } from "./components";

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

/** How wide the strip's edges fade where more tabs scroll out of view, in px. */
const EDGE_FADE = 24;

/**
 * The admin area. Only admins get it: everyone else sees the not-found page, and while an
 * admin impersonates, the viewer is the target, so it hides like the Admin row does on iOS.
 */
export function AdminLayout() {
  const viewer = useViewer();
  const { pathname } = useLocation();
  const section = pathname.replace(/\/+$/, "");
  const [detail, setDetail] = useState<DetailBackLink | null>(null);
  const tabs = useRef<HTMLElement>(null);

  // The section the admin area opened on shows at once; the shell already slid the page in.
  const opened = useRef(section);
  const moved = useRef(false);
  const reduce = useReducedMotion();
  if (section !== opened.current) moved.current = true;

  // The tabs scroll sideways when they don't fit, so keep the open one in view, clear of the faded edges.
  // The router puts the strip's scroll back once a navigation renders, which would cut short a glide
  // started before then, so each one starts after that.
  const router = useRouter();
  useEffect(() => {
    let smooth = false;
    const reveal = () => {
      const active = tabs.current?.querySelector("[data-status=active]");
      active?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: smooth && !reduce ? "smooth" : "instant" });
      smooth = true;
    };
    reveal();
    return router.subscribe("onRendered", reveal);
  }, [router, reduce]);

  // Fade an edge only while tabs hide past it, as far as they do, up to EDGE_FADE.
  useEffect(() => {
    const strip = tabs.current;
    if (!strip) return;
    const update = () => {
      const start = Math.abs(strip.scrollLeft);
      const end = strip.scrollWidth - strip.clientWidth - start;
      strip.style.setProperty("--fade-start", `${Math.min(Math.max(start, 0), EDGE_FADE)}px`);
      strip.style.setProperty("--fade-end", `${Math.min(Math.max(end, 0), EDGE_FADE)}px`);
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(strip);
    strip.addEventListener("scroll", update, { passive: true });
    return () => {
      resize.disconnect();
      strip.removeEventListener("scroll", update);
    };
  }, [viewer.role, viewer.is_impersonating]);

  if (viewer.role !== "admin" || viewer.is_impersonating) return <NotFound />;
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-10 md:px-8">
      <PageHeader title="Admin" back={detail ? { to: ".", search: {} } : { to: "/settings" }} onBack={detail?.onBack} backOnNarrowOnly />
      {/* layoutScroll: the pill measures itself against the strip's scroll, which moves as a tab scrolls into view. */}
      <motion.nav
        ref={tabs}
        layoutScroll
        aria-label="Admin sections"
        className="-mx-4 mb-5 scroll-px-12 overflow-x-auto px-4 [mask-image:linear-gradient(to_right,transparent,black_var(--fade-start,0px),black_calc(100%-var(--fade-end,0px)),transparent)] [scrollbar-width:none] md:-mx-8 md:px-8"
      >
        <ul className="flex w-max gap-1.5">
          {TABS.map((tab) => (
            <li key={tab.to}>
              <Link
                to={tab.to}
                // A tab stays active on its detail views, such as ?user= under Users.
                activeOptions={{ exact: true, includeSearch: false }}
                className="group relative flex min-h-11 items-center rounded-full bg-surface px-4 text-subheadline font-medium whitespace-nowrap [transition:scale_250ms_var(--ease-spring),background-color_250ms_var(--ease-spring)] hover:bg-surface-2 active:scale-[0.97] active:duration-100 active:ease-out motion-reduce:active:scale-100"
              >
                {section === tab.to && (
                  // One pill that slides from the tab that was open to the new one, under the labels.
                  <motion.span layoutId="admin-tab" className="absolute inset-0 z-[1] bg-brand" style={{ borderRadius: 9999 }} transition={spring.size} aria-hidden />
                )}
                {/* The active label sits on the brand pill, not on the tab's surface. */}
                <span className="relative z-[2] text-text-2 [transition:color_var(--spring-size)] group-data-[status=active]:text-on-brand">{tab.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </motion.nav>
      <DetailBack.Provider value={setDetail}>
        <motion.div
          key={section}
          initial={moved.current ? { opacity: 0, y: reduce ? 0 : RISE } : false}
          animate={{ opacity: 1, y: 0, transition: { opacity: fade.in, y: spring.page } }}
        >
          <Outlet />
        </motion.div>
      </DetailBack.Provider>
    </div>
  );
}
