import type { ReactNode } from "react";
import { Page } from "@/ui/Page";
import { PageHeader } from "@/ui/PageHeader";

/** A route that its feature has not built yet: the screen's title only. */
export function Placeholder({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Page width="content">
      <PageHeader title={title} />
      {children}
    </Page>
  );
}
