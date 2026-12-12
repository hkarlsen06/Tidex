import { Eye, EyeOff } from "lucide-react";
import { t } from "@/i18n";

export function PasswordToggle({ visible, onToggle }: { visible: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      // A fixed name with aria-pressed; a name that flips as well reads "Hide password, pressed".
      aria-label={t("auth.password.show")}
      aria-pressed={visible}
      className="press-control -me-3 grid size-11 shrink-0 place-items-center rounded-full text-text-2 hover:bg-text/6 hover:text-text focus-visible:-outline-offset-2"
    >
      {visible ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
    </button>
  );
}
