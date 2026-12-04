import { createFileRoute } from "@tanstack/react-router";
import { ChatInboxList } from "@/features/chat";
import { t } from "@/i18n";
import { Page } from "@/ui/Page";
import { PageHeader } from "@/ui/PageHeader";

/** Every direct conversation, newest first. */
export const Route = createFileRoute("/_app/friends/chat/")({
  component: () => (
    <Page width="content">
      <PageHeader title={t("web.chat.messages")} back={{ to: "/friends" }} />
      <ChatInboxList />
    </Page>
  ),
});
