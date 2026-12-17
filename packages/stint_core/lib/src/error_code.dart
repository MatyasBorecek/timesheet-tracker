/// Stable machine-readable error codes of the API (`ErrorCode` in the contract).
enum ErrorCode {
  validationFailed('VALIDATION_FAILED'),
  rangeTooLarge('RANGE_TOO_LARGE'),
  unauthorized('UNAUTHORIZED'),
  invalidCredentials('INVALID_CREDENTIALS'),
  tokenExpired('TOKEN_EXPIRED'),
  notFound('NOT_FOUND'),
  emailTaken('EMAIL_TAKEN'),
  projectNameTaken('PROJECT_NAME_TAKEN'),
  projectHasEntries('PROJECT_HAS_ENTRIES'),
  projectArchived('PROJECT_ARCHIVED'),
  entryOverlap('ENTRY_OVERLAP'),
  timerAlreadyRunning('TIMER_ALREADY_RUNNING'),
  timerNotRunning('TIMER_NOT_RUNNING'),
  internal('INTERNAL');

  const ErrorCode(this.value);

  /// Wire value, e.g. `ENTRY_OVERLAP`.
  final String value;

  static ErrorCode? tryParse(String value) {
    for (final code in values) {
      if (code.value == value) return code;
    }
    return null;
  }
}
