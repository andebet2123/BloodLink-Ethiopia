import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

class LocalAppointment {
  final String id;
  final String driveTitle;
  final String venue;
  final String scheduledAtUtc;
  final String status;
  final bool synced;
  final String? notes;

  const LocalAppointment({
    required this.id,
    required this.driveTitle,
    required this.venue,
    required this.scheduledAtUtc,
    this.status = 'BOOKED',
    this.synced = false,
    this.notes,
  });

  Map<String, Object?> toMap() => {
        'id': id,
        'drive_title': driveTitle,
        'venue': venue,
        'scheduled_at_utc': scheduledAtUtc,
        'status': status,
        'synced': synced ? 1 : 0,
        'notes': notes,
      };

  factory LocalAppointment.fromMap(Map<String, Object?> map) =>
      LocalAppointment(
        id: map['id'] as String,
        driveTitle: map['drive_title'] as String,
        venue: map['venue'] as String,
        scheduledAtUtc: map['scheduled_at_utc'] as String,
        status: map['status'] as String,
        synced: (map['synced'] as int? ?? 0) == 1,
        notes: map['notes'] as String?,
      );
}

class LocalDonationRecord {
  final String id;
  final String unitCode;
  final String bloodType;
  final int volumeMl;
  final String donatedAtUtc;
  final String facilityName;
  final String status;

  const LocalDonationRecord({
    required this.id,
    required this.unitCode,
    required this.bloodType,
    this.volumeMl = 450,
    required this.donatedAtUtc,
    required this.facilityName,
    this.status = 'VERIFIED',
  });

  Map<String, Object?> toMap() => {
        'id': id,
        'unit_code': unitCode,
        'blood_type': bloodType,
        'volume_ml': volumeMl,
        'donated_at_utc': donatedAtUtc,
        'facility_name': facilityName,
        'status': status,
      };

  factory LocalDonationRecord.fromMap(Map<String, Object?> map) =>
      LocalDonationRecord(
        id: map['id'] as String,
        unitCode: map['unit_code'] as String,
        bloodType: map['blood_type'] as String,
        volumeMl: (map['volume_ml'] as int?) ?? 450,
        donatedAtUtc: map['donated_at_utc'] as String,
        facilityName: map['facility_name'] as String,
        status: map['status'] as String,
      );
}

/// Chapter 4 — Persistent local CRUD store for Appointments & Donation History
/// plus temporary Cache Directory (`getTemporaryDirectory()`) helpers.
///
/// NOTE: Uses an offline-available persistent JSON store backed by `path_provider`
/// (zero uncached `pub.dev` dependency) while preserving the exact relational
/// schema/table map (`appointments`, `donation_history`) so swapping the
/// backing adapter to `sqflite` when online is drop-in.
class LocalBloodLinkDb {
  static const String _storeFilename = 'bloodlink_local_store.json';

  final Directory? storageDirOverride;
  bool _opened = false;
  final Map<String, Map<String, Object?>> _appointments = {};
  final Map<String, Map<String, Object?>> _donations = {};

  LocalBloodLinkDb({this.storageDirOverride});

  Future<File> _storeFile() async {
    final dir = storageDirOverride ?? await getApplicationDocumentsDirectory();
    if (!await dir.exists()) await dir.create(recursive: true);
    return File(p.join(dir.path, _storeFilename));
  }

  Future<void> open() async {
    if (_opened) return;
    _opened = true;
    final file = await _storeFile();
    if (!await file.exists()) return;
    try {
      final raw = await file.readAsString();
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      final appts = (decoded['appointments'] as List<dynamic>?) ?? const [];
      final dons = (decoded['donation_history'] as List<dynamic>?) ?? const [];
      for (final item in appts) {
        final map = Map<String, Object?>.from(item as Map);
        _appointments[map['id'] as String] = map;
      }
      for (final item in dons) {
        final map = Map<String, Object?>.from(item as Map);
        _donations[map['id'] as String] = map;
      }
    } catch (_) {
      // Corrupt store is ignored safely rather than crashing app startup.
    }
  }

  Future<void> _flush() async {
    final file = await _storeFile();
    final payload = jsonEncode({
      'appointments': _appointments.values.toList(),
      'donation_history': _donations.values.toList(),
    });
    await file.writeAsString(payload, flush: true);
  }

  // ---- Appointments CRUD ----
  Future<void> insertAppointment(LocalAppointment item) async {
    await open();
    _appointments[item.id] = item.toMap();
    await _flush();
  }

  Future<List<LocalAppointment>> getAppointments() async {
    await open();
    final list = _appointments.values.map(LocalAppointment.fromMap).toList();
    list.sort((a, b) => b.scheduledAtUtc.compareTo(a.scheduledAtUtc));
    return list;
  }

  Future<int> updateAppointmentStatus(
    String id,
    String status, {
    bool? synced,
  }) async {
    await open();
    final existing = _appointments[id];
    if (existing == null) return 0;
    existing['status'] = status;
    if (synced != null) existing['synced'] = synced ? 1 : 0;
    await _flush();
    return 1;
  }

  Future<int> deleteAppointment(String id) async {
    await open();
    final removed = _appointments.remove(id);
    if (removed == null) return 0;
    await _flush();
    return 1;
  }

  // ---- Donation History CRUD ----
  Future<void> insertDonation(LocalDonationRecord item) async {
    await open();
    _donations[item.id] = item.toMap();
    await _flush();
  }

  Future<List<LocalDonationRecord>> getDonations() async {
    await open();
    final list = _donations.values.map(LocalDonationRecord.fromMap).toList();
    list.sort((a, b) => b.donatedAtUtc.compareTo(a.donatedAtUtc));
    return list;
  }

  Future<int> updateDonationStatus(String id, String status) async {
    await open();
    final existing = _donations[id];
    if (existing == null) return 0;
    existing['status'] = status;
    await _flush();
    return 1;
  }

  Future<int> deleteDonation(String id) async {
    await open();
    final removed = _donations.remove(id);
    if (removed == null) return 0;
    await _flush();
    return 1;
  }

  Future<void> close() async {
    _opened = false;
  }

  // ---- Temporary Cache Storage (getTemporaryDirectory) ----
  static Future<File> writeTempCacheFile(
    String filename,
    Uint8List bytes, {
    Directory? cacheDirOverride,
  }) async {
    final dir = cacheDirOverride ?? await getTemporaryDirectory();
    if (!await dir.exists()) await dir.create(recursive: true);
    final safeName = filename.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    final file = File(p.join(dir.path, safeName));
    await file.writeAsBytes(bytes, flush: true);
    return file;
  }

  static Future<int> clearTempCache({
    String prefix = 'bloodlink-',
    Directory? cacheDirOverride,
  }) async {
    final dir = cacheDirOverride ?? await getTemporaryDirectory();
    if (!await dir.exists()) return 0;
    var removed = 0;
    await for (final entity in dir.list()) {
      if (entity is File && p.basename(entity.path).startsWith(prefix)) {
        await entity.delete();
        removed += 1;
      }
    }
    return removed;
  }
}
