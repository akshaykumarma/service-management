/**
 * Icon-only buttons for row actions in tables (edit, remove, deactivate…). Each keeps its
 * text as the accessible name (aria-label) and as a hover tooltip (title), so screen
 * readers and tests still find "Edit", "Deactivate" and so on.
 */

type IconName = "edit" | "trash" | "deactivate" | "activate" | "remove-person" | "check" | "close";

const PATHS: Record<IconName, React.ReactNode> = {
  // pencil
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ),
  // trash can
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  // circle with a slash ("switch off")
  deactivate: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m5.6 5.6 12.8 12.8" />
    </>
  ),
  // circle with a tick ("switch on")
  activate: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  // tick (save)
  check: <path d="m5 12 5 5L20 7" />,
  // cross (cancel)
  close: <path d="M6 6l12 12M18 6 6 18" />,
  // person with a minus
  "remove-person": (
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0" />
      <path d="M17 11h6" />
    </>
  ),
};

export function ActionIcon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  disabled,
  danger,
  primary,
  submitForm,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  /** Red on hover — for removing/deleting. */
  danger?: boolean;
  /** Filled — for the confirming action (e.g. save). */
  primary?: boolean;
  /** Submits the form with this id (the button can sit outside the form). */
  submitForm?: string;
}) {
  const className = ["icon-button", danger && "icon-button--danger", primary && "icon-button--primary"].filter(Boolean).join(" ");
  return (
    <button
      type={submitForm ? "submit" : "button"}
      form={submitForm}
      className={className}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      <ActionIcon name={icon} />
    </button>
  );
}
