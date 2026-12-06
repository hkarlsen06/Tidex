import { createFileRoute } from "@tanstack/react-router";
import { ChatThread } from "@/features/chat";

/**
 * A direct chat as a full page: the screen between the impersonation banner, when an admin has one,
 * and the tab bar on phones, the content area beside the sidebar.
 */
export const Route = createFileRoute("/_app/friends/chat/$threadId")({
  component: function ChatPage() {
    const { threadId } = Route.useParams();
    return (
      <div className="h-[calc(100dvh-var(--banner-h,0px)-var(--tab-bar-space)-var(--dock-gap))] md:h-[calc(100dvh-var(--banner-h,0px))]">
        <ChatThread key={threadId} threadId={threadId} />
      </div>
    );
  },
});
