/**
 * Whether the Profile tab's Details form has unsaved changes, so the tab bar can warn before switching away.
 * The form registers itself while mounted; the tab bar only reads.
 */
let form: { dirty: boolean; discard: () => void } | null = null;

export function registerProfileForm(dirty: boolean, discard: () => void) {
  form = { dirty, discard };
  return () => { if (form?.discard === discard) form = null; };
}

export const profileHasUnsavedChanges = () => !!form?.dirty;

export function discardProfileChanges() {
  form?.discard();
}
