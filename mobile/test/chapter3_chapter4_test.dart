import 'dart:io';
import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:bloodlink_mobile/core/background_sync_service.dart';
import 'package:bloodlink_mobile/core/intent_launcher.dart';
import 'package:bloodlink_mobile/core/local_db.dart';
import 'package:bloodlink_mobile/core/offline_sync_queue.dart';
import 'package:bloodlink_mobile/main.dart';

void main() {
  group('Chapter 3 — Implicit Intent URI builders', () {
    test('builds valid tel, mailto, and maps URIs', () {
      expect(IntentLauncher.buildDialUri('907').toString(), 'tel:907');
      expect(
        IntentLauncher.buildDialUri('+251 11 551 3140').toString(),
        'tel:+251115513140',
      );
      final mail = IntentLauncher.buildMailUri(
        'info@bloodlink.et',
        subject: 'BloodLink Inquiry',
      );
      expect(mail.scheme, 'mailto');
      expect(mail.path, 'info@bloodlink.et');
      expect(mail.queryParameters['subject'], 'BloodLink Inquiry');

      final maps = IntentLauncher.buildMapsUri('Addis Ababa, Ethiopia');
      expect(maps.scheme, 'https');
      expect(maps.host, 'maps.google.com');
      expect(maps.queryParameters['q'], 'Addis Ababa, Ethiopia');
    });
  });

  group('Chapter 3 — BackgroundSyncService', () {
    test(
        'keeps queued actions safely when unauthenticated and flushes when ready',
        () async {
      final queue = OfflineSyncQueue();
      queue.enqueue(
        QueuedAction(
          id: 'sync-1',
          method: 'POST',
          path: '/appointments',
          body: const {'driveId': 'd1'},
          idempotencyKey: 'idem-sync-1',
          createdAtUtc: DateTime.utc(2026, 12, 24),
        ),
      );

      var authed = false;
      var sentCount = 0;
      final svc = BackgroundSyncService(
        queue: queue,
        isAuthenticated: () => authed,
        sendAction: (action) async {
          sentCount += 1;
          return true;
        },
      );

      final countWhenLoggedOut = await svc.syncNow(assumeOnline: true);
      expect(countWhenLoggedOut, 0);
      expect(queue.length, 1);
      expect(svc.state.value.status, SyncStatus.needsAuth);

      authed = true;
      final countWhenReady = await svc.syncNow(assumeOnline: true);
      expect(countWhenReady, 1);
      expect(sentCount, 1);
      expect(queue.length, 0);
      expect(svc.state.value.status, SyncStatus.synced);
      svc.dispose();
    });
  });

  group('Chapter 4 — LocalBloodLinkDb Persistent CRUD & Temp Cache', () {
    test('performs full persistent CRUD on appointments and donation_history',
        () async {
      final tempDir = await Directory.systemTemp.createTemp('bl_db_test_');
      try {
        final db = LocalBloodLinkDb(storageDirOverride: tempDir);

        // Appointments: Create -> Read -> Update -> Delete
        await db.insertAppointment(
          const LocalAppointment(
            id: 'a1',
            driveTitle: 'Campus Drive',
            venue: 'Community Tent',
            scheduledAtUtc: '2026-12-25T09:00:00Z',
          ),
        );
        // Re-open fresh instance to prove persistence on disk
        final reopened = LocalBloodLinkDb(storageDirOverride: tempDir);
        var appts = await reopened.getAppointments();
        expect(appts.length, 1);
        expect(appts.first.status, 'BOOKED');
        expect(appts.first.synced, false);

        await reopened.updateAppointmentStatus('a1', 'CONFIRMED', synced: true);
        appts = await reopened.getAppointments();
        expect(appts.first.status, 'CONFIRMED');
        expect(appts.first.synced, true);

        await reopened.deleteAppointment('a1');
        expect(await reopened.getAppointments(), isEmpty);

        // Donation History: Create -> Read -> Update -> Delete
        await reopened.insertDonation(
          const LocalDonationRecord(
            id: 'd1',
            unitCode: 'BU-2026-001',
            bloodType: 'O-',
            donatedAtUtc: '2026-10-01T10:00:00Z',
            facilityName: 'Regional Blood Bank',
          ),
        );
        var donations = await reopened.getDonations();
        expect(donations.length, 1);
        expect(donations.first.unitCode, 'BU-2026-001');

        await reopened.updateDonationStatus('d1', 'ISSUED');
        donations = await reopened.getDonations();
        expect(donations.first.status, 'ISSUED');

        await reopened.deleteDonation('d1');
        expect(await reopened.getDonations(), isEmpty);

        await db.close();
        await reopened.close();
      } finally {
        if (await tempDir.exists()) await tempDir.delete(recursive: true);
      }
    });

    test('writes and cleans temporary cache files safely', () async {
      final tempDir = await Directory.systemTemp.createTemp('bl_cache_test_');
      try {
        final file = await LocalBloodLinkDb.writeTempCacheFile(
          'bloodlink-test cert.pdf',
          Uint8List.fromList([1, 2, 3, 4]),
          cacheDirOverride: tempDir,
        );
        expect(await file.exists(), true);
        expect(await file.readAsBytes(), [1, 2, 3, 4]);

        final deleted = await LocalBloodLinkDb.clearTempCache(
          prefix: 'bloodlink-',
          cacheDirOverride: tempDir,
        );
        expect(deleted, 1);
        expect(await file.exists(), false);
      } finally {
        if (await tempDir.exists()) await tempDir.delete(recursive: true);
      }
    });
  });

  group('Chapter 3 & 4 — UI Integration Widgets', () {
    testWidgets('HeroDonorIdCard exposes Share button alongside Download PDF',
        (WidgetTester tester) async {
      await tester.pumpWidget(const BloodLinkApp());
      await tester.pumpAndSettle();

      await tester.tap(find.text('EN'));
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('Share'),
        250,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Share'), findsOneWidget);
      expect(find.text('Download PDF Certificate'), findsOneWidget);
    });

    testWidgets('Appointments tab displays Background Sync Queue & Sync action',
        (WidgetTester tester) async {
      await tester.pumpWidget(const BloodLinkApp());
      await tester.pumpAndSettle();

      await tester.tap(find.text('EN'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Appointments'));
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('Background Sync Queue'),
        250,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Background Sync Queue'), findsOneWidget);
      expect(find.text('Sync'), findsOneWidget);
    });

    testWidgets('Contact Us shows tappable 907, maps, phone, and email tiles',
        (WidgetTester tester) async {
      await tester.pumpWidget(const BloodLinkApp());
      await tester.pumpAndSettle();

      await tester.tap(find.text('EN'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Info'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Contact Us'));
      await tester.pumpAndSettle();

      expect(find.text('Emergency Hotline: 907'), findsOneWidget);
      expect(find.text('Addis Ababa, Ethiopia'), findsOneWidget);
      expect(find.text('+251 933253406'), findsOneWidget);
      expect(find.text('lovemory484@gmail.com'), findsOneWidget);
      expect(find.byIcon(Icons.map_outlined), findsOneWidget);
    });
  });
}
