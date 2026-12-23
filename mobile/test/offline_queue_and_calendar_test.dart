import 'package:flutter_test/flutter_test.dart';
import 'package:bloodlink_mobile/core/ethiopian_calendar.dart';
import 'package:bloodlink_mobile/core/offline_sync_queue.dart';

void main() {
  test('EthiopianDate converts 2026-09-11 UTC to Meskerem 1, 2019 EC', () {
    final ec = EthiopianDate.fromGregorian(DateTime.utc(2026, 9, 11));
    expect(ec.year, 2019);
    expect(ec.month, 1);
    expect(ec.day, 1);
    expect(ec.formatAm(), contains('መስከረም'));
  });

  test('OfflineSyncQueue deduplicates by idempotencyKey and flushes FIFO', () async {
    final queue = OfflineSyncQueue();
    final a1 = QueuedAction(
      id: '1',
      method: 'POST',
      path: '/appointments',
      body: {'driveId': 'd1'},
      idempotencyKey: 'idem-1',
      createdAtUtc: DateTime.utc(2026, 12, 21),
    );
    queue.enqueue(a1);
    queue.enqueue(a1); // duplicate ignored
    expect(queue.length, 1);

    final synced = await queue.flush((action) async => true);
    expect(synced, 1);
    expect(queue.length, 0);
  });
}
