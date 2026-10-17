/** Ask the phone app to re-pull and reschedule reminders now. No-op in a normal browser. */
export function refreshPhoneReminders() {
  if (typeof window === "undefined") return;
  try {
    (window as unknown as { TrkrAndroid?: { refreshReminders?: () => void } }).TrkrAndroid?.refreshReminders?.();
  } catch {
    /* the phone also picks changes up on its next sync */
  }
}
