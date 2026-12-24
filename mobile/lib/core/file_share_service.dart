import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:printing/printing.dart';
import 'certificate_pdf.dart';
import 'local_db.dart';

/// Chapter 4 — Secure Content Provider / FileProvider (`content://`) sharing.
/// Uses the native Android MethodChannel backed by `androidx.core.content.FileProvider`
/// (`MainActivity.kt` + `res/xml/file_paths.xml`) with `Printing.sharePdf` fallback.
class FileShareService {
  const FileShareService._();

  static const MethodChannel _channel =
      MethodChannel('et.bloodlink.bloodlink_mobile/share');

  static Future<String?> shareCertificatePdf({
    required String donorName,
    required String donorCode,
    required int milestoneCount,
    required String certificateCode,
    required bool showEthiopianDate,
    String? shareText,
  }) async {
    final doc = await DonorCertificatePdfBuilder.build(
      donorName: donorName,
      donorCode: donorCode,
      milestoneCount: milestoneCount,
      certificateCode: certificateCode,
      awardedAtUtc: DateTime.now().toUtc(),
      showEthiopianDate: showEthiopianDate,
    );
    final Uint8List bytes = await doc.save();
    final filename = 'bloodlink-certificate-$donorCode.pdf';
    final text =
        shareText ?? 'BloodLink Ethiopia Donation Certificate ($donorCode)';

    if (!kIsWeb && Platform.isAndroid) {
      final cachedFile = await LocalBloodLinkDb.writeTempCacheFile(
        filename,
        bytes,
      );
      return _channel.invokeMethod<String>('shareFile', {
        'path': cachedFile.path,
        'mimeType': 'application/pdf',
        'text': text,
      });
    }

    await Printing.sharePdf(bytes: bytes, filename: filename);
    return filename;
  }

  static Future<void> shareDonorCardSummary({
    required String donorCode,
    required String bloodType,
    required String status,
  }) async {
    final text =
        'BloodLink Ethiopia Donor Card\nID: $donorCode\nBlood Group: $bloodType\nStatus: $status\nVoluntary & unpaid blood donation network.';
    if (!kIsWeb && Platform.isAndroid) {
      await _channel.invokeMethod<bool>('shareText', {
        'subject': 'BloodLink Donor Card ($donorCode)',
        'text': text,
      });
    }
  }
}
