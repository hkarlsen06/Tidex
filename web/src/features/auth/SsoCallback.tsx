import { HandleSSOCallback, useSignUp } from "@clerk/react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Splash } from "@/app/screens/Splash";
import { t } from "@/i18n";
import { clerkMessage, finalizeNavigate } from "./clerkErrors";
import { authNotice } from "./draft";

/**
 * Where Apple and Google send the person back. A new account only gets its legal consent
 * flag set here, as AuthService.finish does on iOS; the gate then shows the terms screen,
 * where the person accepts them.
 */
export function SsoCallback() {
  const navigate = useNavigate();
  const [continueSignUp, setContinueSignUp] = useState(false);
  if (continueSignUp) return <ContinueSignUp />;
  return (
    <>
      <Splash />
      <HandleSSOCallback
        navigateToApp={(params) => {
          finalizeNavigate(params);
          void navigate({ to: "/", replace: true });
        }}
        navigateToSignIn={() => {
          authNotice.set(t("auth.error.sessionMissing"));
          void navigate({ to: "/sign-in", replace: true });
        }}
        navigateToSignUp={() => setContinueSignUp(true)}
      />
    </>
  );
}

function ContinueSignUp() {
  const { signUp } = useSignUp();
  const navigate = useNavigate();
  useEffect(() => {
    (async () => {
      try {
        if (signUp.missingFields.includes("legal_accepted")) {
          const { error } = await signUp.update({ legalAccepted: true });
          if (error) throw error;
        }
        if (signUp.status === "complete") {
          const { error } = await signUp.finalize({ navigate: finalizeNavigate });
          if (error) throw error;
          void navigate({ to: "/", replace: true });
          return;
        }
      } catch (error) {
        // Without this the splash stays up. Create account shows why and starts the attempt again.
        authNotice.set(clerkMessage(error));
      }
      void navigate({ to: "/sign-up", replace: true });
    })();
  }, [signUp, navigate]);
  return <Splash />;
}
