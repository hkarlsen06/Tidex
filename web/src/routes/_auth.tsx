import { createFileRoute, Outlet } from "@tanstack/react-router";

/** Signed-out screens: one centered column, like the iOS auth flow on iPad. */
export const Route = createFileRoute("/_auth")({ component: AuthLayout });

function AuthLayout() {
  return (
    <main id="main" className="min-h-dvh bg-background px-5 pt-[max(3rem,env(safe-area-inset-top))] pb-12 sm:grid sm:place-items-center sm:py-12">
      <div className="mx-auto w-full max-w-[420px]">
        <Outlet />
      </div>
    </main>
  );
}
