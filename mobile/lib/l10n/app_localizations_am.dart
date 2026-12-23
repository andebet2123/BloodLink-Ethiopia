// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Amharic (`am`).
class AppLocalizationsAm extends AppLocalizations {
  AppLocalizationsAm([String locale = 'am']) : super(locale);

  @override
  String get appTitle => 'ብለድሊንክ ኢትዮጵያ';

  @override
  String get loginPhoneHint => '+2519XXXXXXXX';

  @override
  String get sendOtp => 'የማረጋገጫ ኮድ ላክ';

  @override
  String get verifyOtp => 'አረጋግጥ እና ግባ';

  @override
  String get donorCardTitle => 'ከመስመር ውጭ የQR ለጋሽ ካርድ';

  @override
  String get unverifiedBloodType => 'በራስ የተገለጸ (ያልተረጋገጠ)';

  @override
  String get selfScreening => 'የራስ ብቁነት ምርመራ';

  @override
  String get appointments => 'ቀጠሮዎች';

  @override
  String get bookAppointment => 'ቀጠሮ ያዝ';

  @override
  String get cancelAppointment => 'ሰርዝ';

  @override
  String get historyAndBadges => 'ታሪክ እና ባጆች';

  @override
  String get downloadCertificate => 'የPDF ምስክር ወረቀት አውርድ';

  @override
  String offlineQueueBanner(Object count) {
    return '$count ተግባር(ራት) ከመስመር ውጭ ተይዘዋል — ኔትወርክ ሲገኝ ይላካሉ።';
  }

  @override
  String get pdppRights => 'የግላዊነት እና PDPP መብቶች (አዋጅ 1321/2024)';

  @override
  String get exportMyData => 'መረጃዬን አውጣ (JSON)';

  @override
  String get deleteMyAccount => 'መለያዬ እንዲሰረዝ ጠይቅ';

  @override
  String get privateCounselingNotice =>
      'እባክዎ ስለ ቅርብ ጊዜ የጤና ምርመራዎ በሚስጥር ለመነጋገር የደም ባንኩን ይጎብኙ።';

  @override
  String get staffQrCheckIn => 'የQR ለጋሽ መግቢያ ማረጋገጫ';

  @override
  String get switchLanguage => 'English / አማርኛ';

  @override
  String get ethiopianCalendarToggle => 'የኢትዮጵያ ቀን መቁጠሪያ አሳይ';
}
