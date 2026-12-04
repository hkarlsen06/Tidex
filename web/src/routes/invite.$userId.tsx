import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useGate } from "@/app/gate";
import { Splash } from "@/app/screens/Splash";
import { pendingInvite } from "@/app/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A friend invite link. Stores the invite (it survives sign-in and onboarding) and opens Friends. */
export const Route = createFileRoute("/invite/$userId")({ component: Invite });

function Invite() {
  const { userId } = Route.useParams();
  const { gate } = useGate();
  const navigate = useNavigate();
  const loading = gate.kind === "loading";
  const viewerId = "viewer" in gate ? gate.viewer.id : null;

  useEffect(() => {
    if (loading) return;
    const valid = UUID.test(userId);
    if (valid) pendingInvite.save({ inviterId: userId.toLowerCase(), openedBy: viewerId });
    void navigate({ to: valid ? "/friends" : "/", replace: true });
  }, [loading, userId, viewerId, navigate]);

  return <Splash />;
}
