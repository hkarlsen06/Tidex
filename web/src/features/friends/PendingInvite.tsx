import { useState } from "react";
import { pendingInvite } from "@/app/storage";
import { useViewer } from "@/data/viewer";
import { InviteSheet } from "./InviteSheet";

/** Shows the invite a link left behind, once per invite, on whichever tab is open (MainTabView.presentPendingInvite). */
export function PendingInvite() {
  const viewer = useViewer();
  const [inviterId, setInviterId] = useState(() => (viewer.is_impersonating ? null : (pendingInvite.for(viewer.id)?.inviterId ?? null)));
  if (!inviterId) return null;
  return (
    <InviteSheet
      key={inviterId}
      inviterId={inviterId}
      viewerId={viewer.id}
      onShared={() => {}}
      onClose={() => {
        // A newer link opened while this one was up stays for next time.
        if (pendingInvite.for(viewer.id)?.inviterId === inviterId) pendingInvite.clear();
        setInviterId(pendingInvite.for(viewer.id)?.inviterId ?? null);
      }}
    />
  );
}
