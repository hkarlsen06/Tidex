import { createFileRoute } from "@tanstack/react-router";
import { ChatThread } from "@/features/chat";

/** A direct chat as a full page: the screen under the tab bar on phones, the content area beside the sidebar. */
export const Route = createFileRoute("/_app/friends/chat/$threadId")({
  component: function ChatPage() {
    const { threadId } = Route.useParams();
    return (
      <div className="h-[calc(100dvh-var(--tab-bar-space)-var(--dock-gap))] md:h-dvh">
        <ChatThread key={threadId} threadId={threadId} />
      </div>
    );
  },
});
