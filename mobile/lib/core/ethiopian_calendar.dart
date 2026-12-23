/// Gregorian (UTC storage) -> Ethiopian Calendar display converter.
/// Mirrors backend/src/core/localization.mjs so dates match across API, Web, and Mobile.
class EthiopianDate {
  final int year;
  final int month;
  final int day;

  static const monthsAm = [
    'መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት',
    'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜን',
  ];

  static const monthsEn = [
    'Meskerem', 'Tikimt', 'Hidar', 'Tahsas', 'Tir', 'Yekatit',
    'Megabit', 'Miazia', 'Ginbot', 'Sene', 'Hamle', 'Nehase', 'Pagumen',
  ];

  const EthiopianDate({required this.year, required this.month, required this.day});

  factory EthiopianDate.fromGregorian(DateTime input) {
    final utc = input.toUtc();
    const epochJdn = 1723856;
    final a = (14 - utc.month) ~/ 12;
    final y = utc.year + 4800 - a;
    final m = utc.month + 12 * a - 3;
    final jdn = utc.day + ((153 * m + 2) ~/ 5) + 365 * y + (y ~/ 4) - (y ~/ 100) + (y ~/ 400) - 32045;
    final r = (jdn - epochJdn) % 1461;
    final n = (r % 365) + 365 * (r ~/ 1460);
    final year = 4 * ((jdn - epochJdn) ~/ 1461) + (r ~/ 365) - (r ~/ 1460);
    final month = (n ~/ 30) + 1;
    final day = (n % 30) + 1;
    return EthiopianDate(year: year, month: month, day: day);
  }

  String formatAm() => '${monthsAm[month - 1]} $day፣ $year ዓ.ም';
  String formatEn() => '${monthsEn[month - 1]} $day, $year EC';
}
