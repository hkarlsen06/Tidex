import type { ReactNode } from "react";
import { ErrorBanner } from "@/ui/Banner";
import { Collapse } from "@/ui/Collapse";
import { Page } from "@/ui/Page";
import { PageHeader } from "@/ui/PageHeader";

/** A pushed settings screen: its title, and a link back to the Settings list. */
export function SettingsPage({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <Page width="content">
      <PageHeader title={title} back={{ to: "/settings" }} />
      {children}
    </Page>
  );
}

/** A screen's error above its sections. The sections slide down as it opens, and back up as it closes. */
export function SettingsError({ error, onDismiss }: { error: string | null; onDismiss: () => void }) {
  return (
    <Collapse open={error !== null}>
      <div className="pb-4">
        <ErrorBanner onDismiss={onDismiss}>{error}</ErrorBanner>
      </div>
    </Collapse>
  );
}
