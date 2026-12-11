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
      className="-me-2 grid size-11 shrink-0 place-items-center rounded-full text-text-3 transition-[color,opacity] duration-100 hover:text-text-2 focus-visible:-outline-offset-2 active:opacity-60"
    >
      {visible ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
    </button>
  );
}
