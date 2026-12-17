import 'package:stint_core/stint_core.dart';
import 'package:test/test.dart';

void main() {
  group('LocalDate.tryParse', () {
    const valid = {
      '2026-12-17': (2026, 12, 17),
      '2024-02-29': (2024, 2, 29),
      '2000-02-29': (2000, 2, 29),
      '1970-01-01': (1970, 1, 1),
      '0001-01-01': (1, 1, 1),
      '9999-12-31': (9999, 12, 31),
    };
    valid.forEach((text, parts) {
      test('accepts $text', () {
        final date = LocalDate.tryParse(text)!;
        expect((date.year, date.month, date.day), parts);
        expect(date.toString(), text);
      });
    });

    for (final text in [
      '',
      '2026-2-3',
      '2026-02-30',
      '2023-02-29',
      '2100-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-01-00',
      '26-01-01',
      '2026-01-01T00:00:00Z',
      ' 2026-01-01',
      '2026/01/01',
      '２０２６-01-01',
    ]) {
      test('rejects "$text"', () => expect(LocalDate.tryParse(text), isNull));
    }

    test('parse throws FormatException', () {
      expect(() => LocalDate.parse('nope'), throwsFormatException);
    });
  });

  group('arithmetic', () {
    test('epoch day', () {
      expect(LocalDate(1970, 1, 1).epochDay, 0);
      expect(LocalDate(1969, 12, 31).epochDay, -1);
      expect(LocalDate.fromEpochDay(20000), LocalDate(2024, 10, 4));
    });

    test('addDays crosses month, year and leap day', () {
      expect(LocalDate(2026, 12, 31).addDays(1), LocalDate(2027, 1, 1));
      expect(LocalDate(2024, 2, 28).addDays(1), LocalDate(2024, 2, 29));
      expect(LocalDate(2023, 2, 28).addDays(1), LocalDate(2023, 3, 1));
      expect(LocalDate(2026, 1, 1).addDays(-1), LocalDate(2025, 12, 31));
    });

    test('daysUntil is signed', () {
      expect(LocalDate(2026, 1, 1).daysUntil(LocalDate(2026, 1, 8)), 7);
      expect(LocalDate(2026, 1, 8).daysUntil(LocalDate(2026, 1, 1)), -7);
      expect(LocalDate(2024, 1, 1).daysUntil(LocalDate(2025, 1, 1)), 366);
    });

    test('weekday is ISO (Mon=1, Sun=7)', () {
      expect(LocalDate(2026, 12, 14).weekday, DateTime.monday);
      expect(LocalDate(2026, 12, 20).weekday, DateTime.sunday);
    });

    test('compare / equality / hash', () {
      final a = LocalDate(2026, 5, 1);
      final b = LocalDate(2026, 5, 2);
      expect(a.compareTo(b), lessThan(0));
      expect(a.isBefore(b), isTrue);
      expect(b.isAfter(a), isTrue);
      expect(a, LocalDate.parse('2026-05-01'));
      expect({a, LocalDate(2026, 5, 1)}, hasLength(1));
    });

    test('constructor rejects non-existing dates', () {
      expect(() => LocalDate(2026, 2, 30), throwsArgumentError);
      expect(() => LocalDate(10000, 1, 1), throwsArgumentError);
    });
  });
}
