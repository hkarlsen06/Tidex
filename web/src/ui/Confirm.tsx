import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/react/alert-dialog";
import { t } from "@/i18n";
import { buttonClass } from "./Button";
import { useBackCloses } from "./useBackCloses";

export type ConfirmRequest = {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button for actions that delete or sign out. */
  destructive?: boolean;
};

const controller = createConfirm<ConfirmRequest>();

/** Asks a yes/no question and resolves true when the person confirms. Needs <ConfirmHost /> mounted. */
export const confirm = (request: ConfirmRequest): Promise<boolean> => controller(request);

/** Mounted while a question shows. */
function BackCloses() {
  useBackCloses(true);
  return null;
}

export function ConfirmHost() {
  return (
    <AlertDialog controller={controller.controller}>
      <AlertDialogBackdrop className="fixed inset-0 z-50 bg-scrim transition-opacity duration-200 data-ending-style:opacity-0 data-ending-style:duration-150 data-ending-style:ease-in data-starting-style:opacity-0" />
      <AlertDialogContent className="w-[min(22rem,calc(100%-2rem))] gap-0 rounded-card border-0 bg-surface p-6 text-center shadow-floating dark:ring-1 dark:ring-separator dark:ring-inset transition-[opacity,scale] duration-200 data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-ending-style:duration-150 data-ending-style:ease-in data-starting-style:scale-95 data-starting-style:opacity-0">
        {(state) => {
          const request = state.payload as ConfirmRequest | undefined;
          if (!request) return null;
          return (
            <>
              <BackCloses />
              <AlertDialogTitle className="text-headline font-semibold text-balance wrap-anywhere text-text">{request.title}</AlertDialogTitle>
              {request.message && (
                <AlertDialogDescription className="mt-2 text-subheadline whitespace-pre-line text-pretty wrap-anywhere text-text-2">
                  {request.message}
                </AlertDialogDescription>
              )}
              <div className="mt-6 flex flex-col gap-2">
                <AlertDialogClose value="confirm" className={buttonClass(request.destructive ? "destructive" : "primary", { block: true })}>
                  {request.confirmLabel}
                </AlertDialogClose>
                <AlertDialogClose className={buttonClass("secondary", { block: true })}>
                  {request.cancelLabel ?? t("common.cancel")}
                </AlertDialogClose>
              </div>
            </>
          );
        }}
      </AlertDialogContent>
    </AlertDialog>
  );
}
