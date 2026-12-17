/// Pure-Dart domain of Stint: contract models, the 15-minute grid and timer booking.
///
/// This library has no IO and no dependency on shelf/drift so that the API server and a
/// future Flutter client share exactly the same rules.
library;

export 'src/booking.dart';
export 'src/error_code.dart';
export 'src/grid.dart';
export 'src/local_date.dart';
export 'src/models.dart';
export 'src/realtime.dart';
