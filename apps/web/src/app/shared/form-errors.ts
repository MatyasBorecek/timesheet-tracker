import { AbstractControl, FormGroup } from '@angular/forms';
import { ApiError } from '../core/api/api-error';

/**
 * Copies `VALIDATION_FAILED` field errors onto matching controls (`{ server: message }`).
 * Returns the message to show at form level when nothing could be attributed to a field.
 */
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
