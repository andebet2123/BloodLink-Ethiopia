import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:bloodlink_mobile/core/api_client.dart';
import 'package:bloodlink_mobile/core/google_auth_service.dart';
import 'package:bloodlink_mobile/features/public_pages.dart';

class _FakeGoogleAdapter implements GoogleSignInAdapter {
  String? nextIdToken;
  Object? nextError;
  int signInCalls = 0;
  int signOutCalls = 0;
  bool lastForceAccountPicker = false;

  @override
  Future<String?> signInAndGetIdToken({bool forceAccountPicker = false}) async {
    signInCalls += 1;
    lastForceAccountPicker = forceAccountPicker;
    if (nextError != null) throw nextError!;
    return nextIdToken;
  }

  @override
  Future<void> signOut() async {
    signOutCalls += 1;
  }

  @override
  Future<void> disconnect() async {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  FlutterSecureStorage.setMockInitialValues({});

  group('BloodLinkGoogleAuthService', () {
    test('rejects clearly when OAuth client ID is not configured', () async {
      final svc = BloodLinkGoogleAuthService(
        serverClientId: '',
        adapter: _FakeGoogleAdapter(),
      );
      expect(svc.isConfigured, isFalse);
      expect(
        () => svc.requestIdToken(),
        throwsA(isA<GoogleAuthException>().having((e) => e.code, 'code', 'NOT_CONFIGURED')),
      );
    });

    test('returns null cleanly when user cancels picker', () async {
      final adapter = _FakeGoogleAdapter()..nextIdToken = null;
      final svc = BloodLinkGoogleAuthService(
        serverClientId: 'web-client.apps.googleusercontent.com',
        adapter: adapter,
      );
      final token = await svc.requestIdToken();
      expect(token, isNull);
    });

    test('maps network PlatformException and rejects malformed token', () async {
      final adapter = _FakeGoogleAdapter()
        ..nextError = PlatformException(code: 'network_error');
      final svc = BloodLinkGoogleAuthService(
        serverClientId: 'web-client.apps.googleusercontent.com',
        adapter: adapter,
      );
      expect(
        () => svc.requestIdToken(),
        throwsA(isA<GoogleAuthException>().having((e) => e.code, 'code', 'NETWORK_ERROR')),
      );

      adapter
        ..nextError = null
        ..nextIdToken = 'not-a-jwt';
      expect(
        () => svc.requestIdToken(),
        throwsA(isA<GoogleAuthException>().having((e) => e.code, 'code', 'MISSING_ID_TOKEN')),
      );
    });

    test('returns valid ID token and forwards forceAccountPicker / signOut', () async {
      final adapter = _FakeGoogleAdapter()..nextIdToken = 'hdr.payload.sig';
      final svc = BloodLinkGoogleAuthService(
        serverClientId: 'web-client.apps.googleusercontent.com',
        adapter: adapter,
      );
      final token = await svc.requestIdToken(forceAccountPicker: true);
      expect(token, 'hdr.payload.sig');
      expect(adapter.lastForceAccountPicker, isTrue);
      await svc.signOut();
      expect(adapter.signOutCalls, 1);
    });
  });

  group('BloodLinkApiClient.loginWithGoogle', () {
    test('sends only idToken and public fields, never frontend email/sub', () async {
      Map<String, dynamic>? sentBody;
      final client = MockClient((req) async {
        expect(req.url.path, endsWith('/auth/google'));
        sentBody = jsonDecode(req.body) as Map<String, dynamic>;
        return http.Response(
          jsonEncode({
            'accessToken': 'access-123',
            'refreshToken': 'refresh-456',
            'user': {'id': 'u-1', 'role': 'DONOR', 'email': 'donor@example.com'},
          }),
          200,
        );
      });
      final api = BloodLinkApiClient(
        baseUrl: 'https://example.com/api/v1',
        httpClient: client,
      );
      await api.loginWithGoogle(idToken: 'hdr.payload.sig', preferredLocale: 'en');
      expect(sentBody?.keys.toSet(), {'idToken', 'role', 'preferredLocale'});
      expect(sentBody?['role'], 'DONOR');
      expect(api.accessToken, 'access-123');
      expect(api.refreshToken, 'refresh-456');
    });

    test('surfaces 401 expired/MFA and 409 conflict messages from backend', () async {
      final expiredClient = MockClient((_) async => http.Response(
            jsonEncode({'message': 'Google ID token has expired.'}),
            401,
          ));
      final api1 = BloodLinkApiClient(
        baseUrl: 'https://example.com/api/v1',
        httpClient: expiredClient,
      );
      expect(
        () => api1.loginWithGoogle(idToken: 'hdr.exp.sig'),
        throwsA(predicate((e) => e.toString().contains('expired'))),
      );

      final conflictClient = MockClient((_) async => http.Response(
            jsonEncode({'message': 'An account with this email already exists.'}),
            409,
          ));
      final api2 = BloodLinkApiClient(
        baseUrl: 'https://example.com/api/v1',
        httpClient: conflictClient,
      );
      expect(
        () => api2.loginWithGoogle(idToken: 'hdr.dup.sig'),
        throwsA(predicate((e) => e.toString().contains('already exists'))),
      );
    });
  });

  group('LoginPage & RegisterPage Google Sign-In UI', () {
    testWidgets('LoginPage handles success, cancel, MFA prompt, and account switching', (tester) async {
      var authCount = 0;
      var step = 0;
      final mockHttp = MockClient((_) async {
        step += 1;
        if (step == 1) {
          return http.Response(jsonEncode({'message': 'MFA code required.'}), 401);
        }
        return http.Response(
          jsonEncode({
            'accessToken': 'a',
            'refreshToken': 'r',
            'user': {'id': 'u1', 'role': 'DONOR'},
          }),
          200,
        );
      });
      final adapter = _FakeGoogleAdapter()..nextIdToken = 'hdr.valid.sig';
      final api = BloodLinkApiClient(
        baseUrl: 'https://example.com/api/v1',
        httpClient: mockHttp,
      );
      final google = BloodLinkGoogleAuthService(
        serverClientId: 'web-client.apps.googleusercontent.com',
        adapter: adapter,
      );

      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: LoginPage(
            isAm: false,
            apiClient: api,
            googleAuthService: google,
            onAuthSuccess: () => authCount += 1,
            onGoToRegister: () {},
          ),
        ),
      ));

      final btn = find.text('Continue with Google');
      expect(btn, findsOneWidget);
      await tester.ensureVisible(btn);
      await tester.tap(btn);
      await tester.pumpAndSettle();
      // First attempt triggers MFA prompt
      expect(find.text('MFA code required.'), findsOneWidget);
      expect(find.text('Authenticator (MFA) or Recovery Code'), findsOneWidget);

      // Switch Google account forces account picker and succeeds
      final switchBtn = find.text('Switch Google account');
      await tester.ensureVisible(switchBtn);
      await tester.tap(switchBtn);
      await tester.pumpAndSettle();
      expect(adapter.lastForceAccountPicker, isTrue);
      expect(authCount, 1);

      // Cancellation shows no error message
      adapter.nextIdToken = null;
      await tester.ensureVisible(btn);
      await tester.tap(btn);
      await tester.pumpAndSettle();
      expect(find.text('MFA code required.'), findsNothing);
    });

    testWidgets('RegisterPage shows Continue with Google and reports unconfigured error clearly', (tester) async {
      final api = BloodLinkApiClient(baseUrl: 'https://example.com/api/v1');
      final google = BloodLinkGoogleAuthService(
        serverClientId: '',
        adapter: _FakeGoogleAdapter(),
      );

      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: RegisterPage(
            isAm: false,
            apiClient: api,
            googleAuthService: google,
            onAuthSuccess: () {},
            onGoToLogin: () {},
          ),
        ),
      ));

      final btn = find.text('Continue with Google');
      expect(btn, findsOneWidget);
      await tester.drag(find.byType(ListView), const Offset(0, -400));
      await tester.pumpAndSettle();
      await tester.ensureVisible(btn);
      await tester.pumpAndSettle();
      await tester.tap(btn);
      await tester.pumpAndSettle();
      expect(find.text('Google Sign-In is not configured for this build.'), findsOneWidget);
    });
  });
}
