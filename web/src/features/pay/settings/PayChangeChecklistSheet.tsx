import { Square, SquareCheck } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { SheetActions } from "@/ui/Sheet";
import { itemAccessibilityId, itemTitleKey, type PayChangeItem } from "../model/changeItems";
import { PaySheet } from "../PaySheet";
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
  const [ticked, setTicked] = useState<{ generation: number; items: Set<PayChangeItem> }>({ generation, items: new Set() });
  const checked = ticked.generation === generation ? ticked.items : new Set<PayChangeItem>();
  const toggle = (item: PayChangeItem) => {
    const next = new Set(checked);
    if (!next.delete(item)) next.add(item);
    setTicked({ generation, items: next });
  };
  return (
    <PaySheet
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={t("settings.pay.addChange.question")}
      footer={
        <SheetActions onCancel={onCancel}>
          <Button disabled={checked.size === 0} onClick={() => onContinue(checked)} data-testid="pay-change.continue">
            {t("common.continue")}
          </Button>
        </SheetActions>
      }
    >
      <PaySettingsSection className="mt-2">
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
    </PaySheet>
  );
}
