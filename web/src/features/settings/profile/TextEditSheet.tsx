import { type ReactNode, useState } from "react";
import { t } from "@/i18n";
import { Button } from "@/ui/Button";
import { TextField } from "@/ui/Field";
import { Sheet } from "@/ui/Sheet";

/** The edit prompt iOS shows as an alert: one text field, Cancel and Save. Stays open on an error. */
export function TextEditSheet({
  open,
  onOpenChange,
  title,
  label,
  placeholder,
  initial,
  sanitize,
  save,
  hint,
  inputProps,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  label: string;
  placeholder: string;
  initial: string;
  /** Applied as the person types. */
  sanitize?: (value: string) => string;
  /** Resolves to an error message, or null when saved. */
  save: (value: string) => Promise<string | null>;
  hint?: ReactNode;
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
}) {
  // A sheet closed mid-save would lose the error, and the late success would close whichever sheet is open by then.
  const [saving, setSaving] = useState(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title} size="sm" dismissible={!saving} hideClose>
      {open && (
        <Editor
          label={label}
          placeholder={placeholder}
          initial={initial}
          sanitize={sanitize}
          save={save}
          hint={hint}
          inputProps={inputProps}
          saving={saving}
          setSaving={setSaving}
          close={() => onOpenChange(false)}
        />
      )}
    </Sheet>
  );
}

function Editor({
  label,
  placeholder,
  initial,
  sanitize,
  save,
  hint,
  inputProps,
  saving,
  setSaving,
  close,
}: {
  label: string;
  placeholder: string;
  initial: string;
  sanitize?: (value: string) => string;
  save: (value: string) => Promise<string | null>;
  hint?: ReactNode;
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  close: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSaving(true);
    const failure = await save(value);
    setSaving(false);
    if (failure) setError(failure);
    else close();
  };

  return (
    <form
      className="flex flex-col gap-4 pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextField
        label={label}
        hideLabel
        placeholder={placeholder}
        value={value}
        error={error}
        hint={hint}
        autoFocus
        onChange={(event) => {
          setValue(sanitize ? sanitize(event.target.value) : event.target.value);
          setError(null);
        }}
        {...inputProps}
      />
      <div className="flex flex-col gap-2">
        <Button type="submit" block loading={saving}>
          {t("common.save")}
        </Button>
        <Button variant="secondary" block disabled={saving} onClick={close}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
