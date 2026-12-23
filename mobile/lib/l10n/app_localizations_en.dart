// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'BloodLink Ethiopia';

  @override
  String get loginPhoneHint => '+2519XXXXXXXX';

  @override
  String get sendOtp => 'Send OTP';

  @override
  String get verifyOtp => 'Verify & Sign In';

  @override
  String get donorCardTitle => 'Offline QR Donor Card';

  @override
  String get unverifiedBloodType => 'Self-reported (Unverified)';

  @override
  String get selfScreening => 'Self-Screening';

  @override
  String get appointments => 'Appointments';

  @override
  String get bookAppointment => 'Book Appointment';

  @override
  String get cancelAppointment => 'Cancel';

  @override
  String get historyAndBadges => 'History & Badges';

  @override
  String get downloadCertificate => 'Download PDF Certificate';

  @override
  String offlineQueueBanner(Object count) {
    return '$count action(s) queued offline — will sync automatically.';
  }

  @override
  String get pdppRights => 'Privacy & PDPP Rights (Proc. 1321/2024)';

  @override
  String get exportMyData => 'Export My Data (JSON)';

  @override
  String get deleteMyAccount => 'Request Account Erasure';

  @override
  String get privateCounselingNotice =>
      'Please visit your blood bank privately for a confidential follow-up consultation.';

  @override
  String get staffQrCheckIn => 'QR Donor Check-In';

  @override
  String get switchLanguage => 'አማርኛ / English';

  @override
  String get ethiopianCalendarToggle => 'Show Ethiopian Calendar';
}
