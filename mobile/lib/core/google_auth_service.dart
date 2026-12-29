import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';

/// Structured error thrown by [BloodLinkGoogleAuthService].
class GoogleAuthException implements Exception {
  final String code;
  final String message;

  const GoogleAuthException(this.code, this.message);

  @override
  String toString() => message;
}

/// Abstract adapter over the native Google Sign-In SDK so unit/widget tests
/// can verify cancellation, error handling, sign-out, and account switching
/// without requiring live Google Play Services or a network connection.
abstract class GoogleSignInAdapter {
  Future<String?> signInAndGetIdToken({bool forceAccountPicker = false});
  Future<void> signOut();
  Future<void> disconnect();
}

/// Default native adapter backed by the official `google_sign_in` plugin.
class NativeGoogleSignInAdapter implements GoogleSignInAdapter {
  final String? clientId;
  final String? serverClientId;
  GoogleSignIn? _instance;

  NativeGoogleSignInAdapter({
    this.clientId,
    this.serverClientId,
  });

  GoogleSignIn _client() {
    return _instance ??= GoogleSignIn(
      scopes: const ['openid', 'email', 'profile'],
      clientId: (clientId != null && clientId!.isNotEmpty) ? clientId : null,
      serverClientId: (serverClientId != null && serverClientId!.isNotEmpty)
          ? serverClientId
          : null,
    );
  }

  @override
  Future<String?> signInAndGetIdToken({bool forceAccountPicker = false}) async {
    final google = _client();
    if (forceAccountPicker) {
      try {
        await google.signOut();
      } catch (_) {
        // Ignore if no prior Google session exists.
      }
    }
    final account = await google.signIn();
    if (account == null) {
      // User dismissed the native account picker.
      return null;
    }
    final auth = await account.authentication;
    return auth.idToken;
  }

  @override
  Future<void> signOut() async {
    try {
      await _client().signOut();
    } catch (_) {
      // Safe no-op if user signed in with email/phone instead of Google.
    }
  }

  @override
  Future<void> disconnect() async {
    try {
      await _client().disconnect();
    } catch (_) {
      // Safe no-op if not previously connected.
    }
  }
}

/// Native Google OAuth 2.0 / OpenID Connect service for BloodLink Ethiopia.
///
/// Uses ONLY public OAuth Client IDs passed via `--dart-define`:
/// - `GOOGLE_SERVER_CLIENT_ID`: Web OAuth 2.0 Client ID (required so Android & iOS
///   issue an ID token verifiable by the NestJS backend).
/// - `GOOGLE_IOS_CLIENT_ID`: iOS OAuth 2.0 Client ID (used on iOS).
/// - `GOOGLE_ANDROID_CLIENT_ID`: optional Android Client ID reference (Android
///   matches using package name `et.bloodlink.bloodlink_mobile` + SHA-1/SHA-256).
///
/// NEVER embed or pass `GOOGLE_CLIENT_SECRET` in the mobile app.
class BloodLinkGoogleAuthService {
  static const String envServerClientId = String.fromEnvironment(
    'GOOGLE_SERVER_CLIENT_ID',
    defaultValue: '',
  );
  static const String envIosClientId = String.fromEnvironment(
    'GOOGLE_IOS_CLIENT_ID',
    defaultValue: '',
  );
  static const String envAndroidClientId = String.fromEnvironment(
    'GOOGLE_ANDROID_CLIENT_ID',
    defaultValue: '',
  );

  final String serverClientId;
  final String iosClientId;
  final String androidClientId;
  final GoogleSignInAdapter _adapter;

  BloodLinkGoogleAuthService({
    this.serverClientId = envServerClientId,
    this.iosClientId = envIosClientId,
    this.androidClientId = envAndroidClientId,
    GoogleSignInAdapter? adapter,
  }) : _adapter = adapter ??
            NativeGoogleSignInAdapter(
              clientId: (!kIsWeb && defaultTargetPlatform == TargetPlatform.iOS)
                  ? envIosClientId
                  : null,
              serverClientId: serverClientId.isNotEmpty ? serverClientId : null,
            );

  /// True when the public Web/server OAuth client ID is configured.
  /// On iOS, `iosClientId` is also required for native Google Sign-In.
  bool get isConfigured {
    if (serverClientId.trim().isEmpty) return false;
    if (!kIsWeb &&
        defaultTargetPlatform == TargetPlatform.iOS &&
        iosClientId.trim().isEmpty) {
      return false;
    }
    return true;
  }

  /// Launches the native Google account picker and returns a signed Google ID token.
  /// Returns `null` when the user cancels sign-in.
  Future<String?> requestIdToken({
    bool forceAccountPicker = false,
    bool isAm = false,
  }) async {
    if (!isConfigured) {
      throw GoogleAuthException(
        'NOT_CONFIGURED',
        isAm
            ? 'Google Sign-In ገና አልተዋቀረም። እባክዎ አስተዳዳሪውን ያግኙ።'
            : 'Google Sign-In is not configured for this build.',
      );
    }

    try {
      final idToken = await _adapter.signInAndGetIdToken(
        forceAccountPicker: forceAccountPicker,
      );
      if (idToken == null) {
        // User cancelled cleanly.
        return null;
      }
      if (idToken.trim().isEmpty || idToken.split('.').length != 3) {
        throw GoogleAuthException(
          'MISSING_ID_TOKEN',
          isAm
              ? 'የGoogle መታወቂያ ቶከን ማግኘት አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
              : 'Could not obtain a valid Google ID token. Verify OAuth Client ID and SHA-1 setup.',
        );
      }
      return idToken;
    } on GoogleAuthException {
      rethrow;
    } on PlatformException catch (err) {
      final code = err.code.toLowerCase();
      if (code.contains('cancel')) {
        return null;
      }
      if (code.contains('network')) {
        throw GoogleAuthException(
          'NETWORK_ERROR',
          isAm
              ? 'የኢንተርኔት ግንኙነት ችግር አለ። እባክዎ እንደገና ይሞክሩ።'
              : 'Network error during Google Sign-In. Check your connection and try again.',
        );
      }
      throw GoogleAuthException(
        'SIGN_IN_FAILED',
        isAm
            ? 'በGoogle መግባት አልተሳካም (${err.code})።'
            : 'Google Sign-In failed (${err.code}). Please try again.',
      );
    } catch (_) {
      throw GoogleAuthException(
        'SIGN_IN_FAILED',
        isAm
            ? 'በGoogle መግባት አልተሳካም። እባክዎ እንደገና ይሞክሩ።'
            : 'Unable to complete Google Sign-In right now. Please try again.',
      );
    }
  }

  /// Signs out of the native Google session (safe for non-Google users).
  Future<void> signOut() => _adapter.signOut();

  /// Disconnects Google access so the next sign-in prompts full account selection.
  Future<void> disconnect() => _adapter.disconnect();
}
