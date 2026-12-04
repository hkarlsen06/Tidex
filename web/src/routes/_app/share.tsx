import { createFileRoute } from "@tanstack/react-router";
import { ShareImage } from "@/features/share";

/** Where the Web Share Target lands: public/sw.js stores the shared image and redirects here. */
export const Route = createFileRoute("/_app/share")({ component: ShareImage });
