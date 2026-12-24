import 'package:url_launcher/url_launcher.dart';

/// Chapter 3 — Implicit Intents helper (Dialer, Email, Maps).
/// Uses Android `<queries>` entries configured in AndroidManifest.xml.
class IntentLauncher {
  const IntentLauncher._();

  static Uri buildDialUri(String phoneNumber) {
    final cleaned = phoneNumber.replaceAll(RegExp(r'[^0-9+]'), '');
    return Uri(scheme: 'tel', path: cleaned);
  }

  static Uri buildMailUri(
    String email, {
    String? subject,
    String? body,
  }) {
    final query = <String, String>{
      if (subject != null && subject.isNotEmpty) 'subject': subject,
      if (body != null && body.isNotEmpty) 'body': body,
    };
    return Uri(
      scheme: 'mailto',
      path: email.trim(),
      queryParameters: query.isEmpty ? null : query,
    );
  }

  static Uri buildMapsUri(String queryAddress) {
    return Uri.https(
      'maps.google.com',
      '/',
      {'q': queryAddress.trim()},
    );
  }

  static Future<bool> dialPhone(String phoneNumber) async {
    return _launch(buildDialUri(phoneNumber));
  }

  static Future<bool> sendEmail(
    String email, {
    String? subject,
    String? body,
  }) async {
    return _launch(buildMailUri(email, subject: subject, body: body));
  }

  static Future<bool> openMaps(String queryAddress) async {
    return _launch(buildMapsUri(queryAddress));
  }

  static Future<bool> _launch(Uri uri) async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      return false;
    }
  }
}
