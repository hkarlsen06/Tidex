import { Eye, EyeOff } from "lucide-react";
import { t } from "@/i18n";

export function PasswordToggle({ visible, onToggle }: { visible: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={t(visible ? "auth.password.hide" : "auth.password.show")}
      aria-pressed={visible}
      className="-me-2 grid size-11 shrink-0 place-items-center rounded-full text-text-3"
    >
      {visible ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
    </button>
  );
}
