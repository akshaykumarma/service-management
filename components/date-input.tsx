"use client";

import { useEffect, useRef, useState } from "react";

/** yyyy-mm-dd → dd/mm/yyyy ("" stays ""). */
export function isoToDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** dd/mm/yyyy (or ddmmyyyy) → yyyy-mm-dd, or null if it isn't a real calendar date. */
export function displayToIso(text: string): string | null {
  const digits = text.replace(/\D/g, "");
  if (digits.length !== 8) return null;
  const dd = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const yyyy = Number(digits.slice(4, 8));
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (d.getUTCFullYear() !== yyyy || d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) return null;
  return `${digits.slice(4, 8)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`;
}

/** Inserts the slashes while typing: "2312" → "23/12", "23122026" → "23/12/2026". */
function maskDigits(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * A date field that always shows dd/mm/yyyy, whatever the browser's or computer's locale
 * (a native <input type="date"> follows the OS, e.g. mm/dd/yyyy on a US-set computer).
 * Type the date, or pick it from the calendar button. Its value in and out is still
 * yyyy-mm-dd, so it drops in where <input type="date"> was: onChange receives
 * { target: { value } } with "" when cleared and only complete, valid dates otherwise.
 */
export default function DateInput({
  id,
  value,
  onChange,
  min,
  max,
  required,
  disabled,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(isoToDisplay(value));
  const [invalid, setInvalid] = useState(false);
  const pickerRef = useRef<HTMLInputElement>(null);

  // Follow outside changes (e.g. a "clear filters" button or a loaded record).
  useEffect(() => {
    if (displayToIso(text) !== value) {
      setText(isoToDisplay(value));
      setInvalid(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  function outOfRange(iso: string): boolean {
    return Boolean((min && iso < min) || (max && iso > max));
  }

  function handleType(e: React.ChangeEvent<HTMLInputElement>) {
    const masked = maskDigits(e.target.value);
    setText(masked);
    if (masked === "") {
      setInvalid(false);
      if (value !== "") onChange({ target: { value: "" } });
      return;
    }
    const iso = displayToIso(masked);
    if (iso && !outOfRange(iso)) {
      setInvalid(false);
      if (iso !== value) onChange({ target: { value: iso } });
    }
  }

  function handleBlur() {
    if (text === "") return;
    const iso = displayToIso(text);
    setInvalid(!iso || outOfRange(iso));
  }

  function openPicker() {
    const picker = pickerRef.current;
    if (!picker) return;
    try {
      picker.showPicker();
    } catch {
      picker.focus();
      picker.click();
    }
  }

  return (
    <span className={invalid ? "date-input date-input--invalid" : "date-input"}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        autoComplete="off"
        maxLength={10}
        value={text}
        onChange={handleType}
        onBlur={handleBlur}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        title={invalid ? "Enter a valid date as dd/mm/yyyy" : undefined}
      />
      <button
        type="button"
        className="date-input__button"
        onClick={openPicker}
        disabled={disabled}
        aria-label="Open calendar"
        title="Open calendar"
        tabIndex={-1}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>
      {/* The browser's own calendar, used only as a picker; never shown as a field. */}
      <input
        ref={pickerRef}
        type="date"
        className="date-input__native"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => {
          setText(isoToDisplay(e.target.value));
          setInvalid(false);
          onChange({ target: { value: e.target.value } });
        }}
      />
    </span>
  );
}
