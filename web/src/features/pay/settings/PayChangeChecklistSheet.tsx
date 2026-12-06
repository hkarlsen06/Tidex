import { Square, SquareCheck } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { Sheet } from "@/ui/Sheet";
import { itemAccessibilityId, itemTitleKey, type PayChangeItem } from "../model/changeItems";
import { useOpenGeneration } from "../sections/controls";
import { PaySettingsSection } from "./PaySettingsSection";

export type PayChangeChecklistSheetProps = {
  open: boolean;
  items: PayChangeItem[];
  /** Every checked item opens in one editor. */
  onContinue: (items: Set<PayChangeItem>) => void;
  onCancel: () => void;
};

/** "What changed?" A checklist of the parts of pay that can change (PayChangeChecklistSheet.swift). */
export function PayChangeChecklistSheet({ open, items, onContinue, onCancel }: PayChangeChecklistSheetProps) {
  // A fresh checklist each time the sheet opens, without cutting off its closing animation.
  const generation = useOpenGeneration(open);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onCancel()} title={t("settings.pay.addChange.question")}>
      <Checklist key={generation} items={items} onContinue={onContinue} onCancel={onCancel} />
    </Sheet>
  );
}

function Checklist({ items, onContinue, onCancel }: Omit<PayChangeChecklistSheetProps, "open">) {
  const [checked, setChecked] = useState<Set<PayChangeItem>>(new Set());
  const toggle = (item: PayChangeItem) =>
    setChecked((current) => {
      const next = new Set(current);
      if (!next.delete(item)) next.add(item);
      return next;
    });
  return (
    <div className="flex flex-col gap-4 pt-2">
      <PaySettingsSection>
        {items.map((item) => {
          const isChecked = checked.has(item);
          const Icon = isChecked ? SquareCheck : Square;
          return (
            <button
              key={item}
              type="button"
              role="checkbox"
              aria-checked={isChecked}
              onClick={() => toggle(item)}
              data-testid={`pay-change.${itemAccessibilityId[item]}`}
              className="flex min-h-13 w-full items-center gap-3 px-4 py-2 text-start transition-colors hover:bg-surface-2/60 active:bg-surface-2 focus-visible:-outline-offset-2"
            >
              <Icon className={cn("size-6 shrink-0", isChecked ? "text-link" : "text-text-2")} aria-hidden />
              <span className="text-body text-text">{t(itemTitleKey[item])}</span>
            </button>
          );
        })}
      </PaySettingsSection>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button className="flex-1" disabled={checked.size === 0} onClick={() => onContinue(checked)} data-testid="pay-change.continue">
          {t("common.continue")}
        </Button>
      </div>
    </div>
  );
}
