import 'package:bloodlink_mobile/core/api_client.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('BloodLinkApiClient defaults to HTTPS Render production API', () {
    expect(BloodLinkApiClient.defaultBaseUrl, startsWith('https://'));
    expect(
      BloodLinkApiClient.defaultBaseUrl,
      equals('https://bloodlink-ethiopia-api.onrender.com/api/v1'),
    );
    expect(BloodLinkApiClient.defaultBaseUrl.endsWith('/'), isFalse);
  });
}
