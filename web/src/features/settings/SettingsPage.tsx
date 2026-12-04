import type { ReactNode } from "react";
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
