import 'dart:convert';
import 'dart:isolate';
import 'dart:math';
import 'dart:typed_data';

import 'package:pointycastle/export.dart';

/// PBKDF2-HMAC-SHA256 password hashing. The expensive derivation runs in a
/// short-lived isolate so it never blocks the event loop.
///
/// Stored format: `pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>`.
class PasswordHasher {
  PasswordHasher({required this.iterations});

  final int iterations;
  static const _saltBytes = 16;
  static const _hashBytes = 32;
  static const _scheme = 'pbkdf2-sha256';

  Future<String> hash(String password) {
    final salt = _randomBytes(_saltBytes);
    final iterations = this.iterations;
    return Isolate.run(() {
      final derived = _derive(password, salt, iterations);
      return '$_scheme\$$iterations\$${base64.encode(salt)}\$${base64.encode(derived)}';
    });
  }

  Future<bool> verify(String password, String stored) {
    final parts = stored.split(r'$');
    if (parts.length != 4 || parts[0] != _scheme) return Future.value(false);
    final iterations = int.tryParse(parts[1]);
    if (iterations == null || iterations <= 0) return Future.value(false);
    final Uint8List salt;
    final Uint8List expected;
    try {
      salt = base64.decode(parts[2]);
      expected = base64.decode(parts[3]);
    } on FormatException {
      return Future.value(false);
    }
    return Isolate.run(
      () => _constantTimeEquals(_derive(password, salt, iterations), expected),
    );
  }

  static Uint8List _derive(String password, Uint8List salt, int iterations) {
    final derivator = PBKDF2KeyDerivator(HMac(SHA256Digest(), 64))
      ..init(Pbkdf2Parameters(salt, iterations, _hashBytes));
    return derivator.process(Uint8List.fromList(utf8.encode(password)));
  }

  static bool _constantTimeEquals(Uint8List a, Uint8List b) {
    var diff = a.length ^ b.length;
    final n = min(a.length, b.length);
    for (var i = 0; i < n; i++) {
      diff |= a[i] ^ b[i];
    }
    return diff == 0;
  }

  static Uint8List _randomBytes(int length) {
    final random = Random.secure();
    return Uint8List.fromList(
      List<int>.generate(length, (_) => random.nextInt(256)),
    );
  }
}
