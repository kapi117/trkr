import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cn } from "./cn";

const control =
  "w-full rounded-md border-2 border-line bg-surface px-4 text-base text-ink shadow-nb-sm transition-shadow duration-150 focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--canvas),0_0_0_6px_var(--focus)] disabled:opacity-50 aria-[invalid=true]:border-danger";

type FieldProps = {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  hideLabel?: boolean;
};

function Field({
  id,
  label,
  hint,
  error,
  hideLabel,
  children,
}: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={cn("label-caps text-ink", hideLabel && "sr-only")}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-msg`} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-msg`} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> &
  FieldProps & { id?: string };

/** Single-line input with a persistent label. 16px text so iOS does not zoom. */
export function Input({ label, hint, error, hideLabel, id, className, ...rest }: InputProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <input
        {...rest}
        id={fid}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        className={cn(control, "min-h-12", className)}
      />
    </Field>
  );
}

export type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> &
  FieldProps & { id?: string };

export function Textarea({ label, hint, error, hideLabel, id, className, rows = 3, ...rest }: TextareaProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field id={fid} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <textarea
        {...rest}
        id={fid}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        className={cn(control, "min-h-24 resize-y py-3", className)}
      />
    </Field>
  );
}
