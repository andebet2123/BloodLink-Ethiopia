import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'offline_sync_queue.dart';

/// REST API client connecting BloodLink Flutter app to the shared NestJS backend.
/// SEC-09: Defaults to HTTPS-only endpoint (override explicitly with --dart-define=API_BASE_URL=...)
/// and supports encrypted token storage via FlutterSecureStorage.
class BloodLinkApiClient {
  static const String defaultBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://bloodlink-ethiopia-api.onrender.com/api/v1',
  );
  static const String _accessKey = 'bloodlink_access_token';
  static const String _refreshKey = 'bloodlink_refresh_token';

  final String baseUrl;
  final FlutterSecureStorage _secureStorage;
  String? accessToken;
  String? refreshToken;
  Map<String, dynamic>? currentUser;

  final http.Client? _httpClient;

  BloodLinkApiClient({
    String? baseUrl,
    FlutterSecureStorage? secureStorage,
    http.Client? httpClient,
  })  : baseUrl = baseUrl ?? defaultBaseUrl,
        _secureStorage = secureStorage ?? const FlutterSecureStorage(),
        _httpClient = httpClient;

  Future<void> persistTokens() async {
    if (accessToken != null) {
      await _secureStorage.write(key: _accessKey, value: accessToken);
    }
    if (refreshToken != null) {
      await _secureStorage.write(key: _refreshKey, value: refreshToken);
    }
  }

  Future<void> restoreTokens() async {
    accessToken = await _secureStorage.read(key: _accessKey);
    refreshToken = await _secureStorage.read(key: _refreshKey);
  }

  bool get isAuthenticated => accessToken != null && accessToken!.isNotEmpty;

  Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        if (accessToken != null) 'Authorization': 'Bearer $accessToken',
      };

  Map<String, dynamic> _decodeJsonObject(http.Response res) {
    try {
      final decoded = jsonDecode(res.body);
      if (decoded is Map<String, dynamic>) return decoded;
    } catch (_) {
      // Non-JSON response (e.g., proxy 502/503 HTML page during cold start)
    }
    return {'error': 'Unexpected server response (${res.statusCode})'};
  }

  Future<bool> tryRefreshToken() async {
    if (refreshToken == null) return false;
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/auth/refresh'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': refreshToken}),
      );
      if (res.statusCode != 200) {
        clearSession();
        return false;
      }
      final data = _decodeJsonObject(res);
      accessToken = data['accessToken'] as String?;
      refreshToken = data['refreshToken'] as String?;
      return accessToken != null;
    } catch (_) {
      return false;
    }
  }

  Future<http.Response> _authorizedGet(String path) async {
    final res = await http.get(Uri.parse('$baseUrl$path'), headers: _headers());
    if (res.statusCode == 401 && await tryRefreshToken()) {
      return http.get(Uri.parse('$baseUrl$path'), headers: _headers());
    }
    return res;
  }

  Future<http.Response> _authorizedPost(
      String path, Map<String, dynamic> body) async {
    final encoded = jsonEncode(body);
    final res = await http.post(Uri.parse('$baseUrl$path'),
        headers: _headers(), body: encoded);
    if (res.statusCode == 401 && await tryRefreshToken()) {
      return http.post(Uri.parse('$baseUrl$path'),
          headers: _headers(), body: encoded);
    }
    return res;
  }

  Future<Map<String, dynamic>> loginWithPassword(
      String identifier, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/login'),
      headers: _headers(),
      body: jsonEncode({'identifier': identifier, 'password': password}),
    );
    final data = _decodeJsonObject(res);
    if (res.statusCode >= 400) {
      throw Exception(data['error'] ?? data['message'] ?? 'Login failed (${res.statusCode})');
    }
    accessToken = data['accessToken'] as String?;
    refreshToken = data['refreshToken'] as String?;
    currentUser = data['user'] as Map<String, dynamic>?;
    return data;
  }

  /// Exchanges a native Google-signed ID token with POST /api/v1/auth/google.
  /// Never sends frontend-supplied email, name, or sub claims — the NestJS backend
  /// cryptographically verifies the token via `google-auth-library`.
  Future<Map<String, dynamic>> loginWithGoogle({
    required String idToken,
    String role = 'DONOR',
    String? mfaCode,
    String preferredLocale = 'am',
  }) async {
    final client = _httpClient;
    final postFn = client != null ? client.post : http.post;
    final res = await postFn(
      Uri.parse('$baseUrl/auth/google'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'idToken': idToken,
        'role': role,
        'preferredLocale': preferredLocale,
        if (mfaCode != null && mfaCode.trim().isNotEmpty)
          'mfaCode': mfaCode.trim(),
      }),
    );
    final data = _decodeJsonObject(res);
    if (res.statusCode >= 400) {
      final msg = data['message'] ?? data['error'] ?? 'Google Sign-In failed (${res.statusCode})';
      throw Exception(msg is List ? msg.join(', ') : msg.toString());
    }
    accessToken = data['accessToken'] as String?;
    refreshToken = data['refreshToken'] as String?;
    currentUser = data['user'] as Map<String, dynamic>?;
    return data;
  }

  Future<Map<String, dynamic>> requestOtp(String phone) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/otp/request'),
      headers: _headers(),
      body: jsonEncode({'phone': phone, 'purpose': 'LOGIN'}),
    );
    final data = _decodeJsonObject(res);
    if (res.statusCode >= 400) {
      throw Exception(
          data['error'] ?? 'OTP request failed (${res.statusCode})');
    }
    return data;
  }

  Future<Map<String, dynamic>> verifyOtp(String phone, String otp) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/otp/verify'),
      headers: _headers(),
      body: jsonEncode({'phone': phone, 'otp': otp}),
    );
    final data = _decodeJsonObject(res);
    if (res.statusCode >= 400) {
      throw Exception(
          data['error'] ?? 'OTP verification failed (${res.statusCode})');
    }
    accessToken = data['accessToken'] as String?;
    refreshToken = data['refreshToken'] as String?;
    currentUser = data['user'] as Map<String, dynamic>?;
    return data;
  }

  Future<Map<String, dynamic>> registerAccount({
    required String fullName,
    required String email,
    required String phone,
    required String password,
    String role = 'DONOR',
    String? selfReportedBloodType,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/register'),
      headers: _headers(),
      body: jsonEncode({
        'fullName': fullName,
        'email': email,
        'phone': phone,
        'password': password,
        'role': role,
        if (selfReportedBloodType != null && selfReportedBloodType.isNotEmpty)
          'selfReportedBloodType': selfReportedBloodType,
      }),
    );
    final data = _decodeJsonObject(res);
    if (res.statusCode >= 400) {
      throw Exception(data['error'] ??
          data['message'] ??
          'Registration failed (${res.statusCode})');
    }
    accessToken = data['accessToken'] as String?;
    refreshToken = data['refreshToken'] as String?;
    currentUser = data['user'] as Map<String, dynamic>?;
    return data;
  }

  Future<Map<String, dynamic>> submitContact({
    required String name,
    required String email,
    required String subject,
    required String message,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/contact'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'name': name,
        'email': email,
        'subject': subject,
        'message': message,
      }),
    );
    final data = _decodeJsonObject(res);
    if (res.statusCode >= 400) {
      throw Exception(data['error'] ??
          data['message'] ??
          'Message failed (${res.statusCode})');
    }
    return data;
  }

  Future<Map<String, dynamic>> fetchNotifications() async {
    final res = await _authorizedGet('/notifications');
    final data = _decodeJsonObject(res);
    if (res.statusCode >= 400) {
      throw Exception(data['error'] ?? 'Failed to load notifications');
    }
    return data;
  }

  /// Sends a single queued offline action idempotently to POST /api/v1/sync/batch.
  /// Returns true ONLY when the backend explicitly confirms HTTP 2xx for that item.
  Future<bool> syncQueuedAction(QueuedAction action) async {
    if (!isAuthenticated) return false;
    try {
      final res = await _authorizedPost('/sync/batch', {
        'actions': [
          {
            'idempotencyKey': action.idempotencyKey,
            'method': action.method,
            'path': action.path,
            'body': action.body,
          },
        ],
      });
      if (res.statusCode != 200) return false;
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      final results = (data['results'] as List<dynamic>?) ?? [];
      if (results.isEmpty) return false;
      final first = Map<String, dynamic>.from(results.first as Map);
      final itemStatus = (first['status'] as int?) ?? 500;
      return itemStatus >= 200 && itemStatus < 300;
    } catch (_) {
      return false;
    }
  }

  void clearSession() {
    accessToken = null;
    refreshToken = null;
    currentUser = null;
    _secureStorage.delete(key: _accessKey);
    _secureStorage.delete(key: _refreshKey);
  }
}
