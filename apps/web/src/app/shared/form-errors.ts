import { AbstractControl, FormGroup } from '@angular/forms';
import { ApiError } from '../core/api/api-error';

/**
 * Copies `VALIDATION_FAILED` field errors onto matching controls (`{ server: message }`).
 * Returns the message to show at form level when nothing could be attributed to a field.
 */
/**
 * Moves focus to the first invalid form field inside `root`, so a failed submit lands the user on
 * what needs fixing instead of leaving them on the button. Returns whether a field was focused.
 */
export function focusFirstInvalid(form: FormGroup, root: HTMLElement): boolean {
  // Ask the form, not the ng-invalid classes: those only update on the next change detection.
  const field = Array.from(root.querySelectorAll<HTMLElement>('[formControlName]')).find(
    (el) => form.get(el.getAttribute('formControlName') ?? '')?.invalid,
  );
  field?.focus();
  return !!field;
}

export function applyServerErrors(form: FormGroup, error: ApiError): string | null {
  let attributed = 0;
  for (const fieldError of error.fieldErrors) {
    const control: AbstractControl | null = form.get(fieldError.field);
    if (control) {
      control.setErrors({ ...control.errors, server: fieldError.message });
      control.markAsTouched();
      attributed++;
    }
  }
  return attributed > 0 && error.hasCode('VALIDATION_FAILED') ? null : error.userMessage;
}

export function serverError(control: AbstractControl | null): string | null {
  const message: unknown = control?.errors?.['server'];
  return typeof message === 'string' ? message : null;
}
