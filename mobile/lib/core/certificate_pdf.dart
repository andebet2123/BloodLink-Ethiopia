import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'ethiopian_calendar.dart';

/// Generates an official BloodLink Ethiopia PDF donation milestone certificate.
/// Milestones: 1, 5, 10, 25, 50.
class DonorCertificatePdfBuilder {
  static Future<pw.Document> build({
    required String donorName,
    required String donorCode,
    required int milestoneCount,
    required String certificateCode,
    required DateTime awardedAtUtc,
    bool showEthiopianDate = true,
  }) async {
    final doc = pw.Document();
    final ec = EthiopianDate.fromGregorian(awardedAtUtc);
    final dateText = showEthiopianDate
        ? '${ec.formatEn()} (${awardedAtUtc.toIso8601String().split("T").first} UTC)'
        : '${awardedAtUtc.toIso8601String().split("T").first} UTC';

    doc.addPage(
      pw.Page(
        pageFormat: PdfPageFormat.a4.landscape,
        build: (context) => pw.Container(
          padding: const pw.EdgeInsets.all(36),
          decoration: pw.BoxDecoration(
            border: pw.Border.all(color: PdfColor.fromHex('#B91C1C'), width: 6),
          ),
          child: pw.Column(
            mainAxisAlignment: pw.MainAxisAlignment.center,
            children: [
              pw.Text(
                'BLOODLINK ETHIOPIA',
                style: pw.TextStyle(
                  fontSize: 28,
                  fontWeight: pw.FontWeight.bold,
                  color: PdfColor.fromHex('#B91C1C'),
                ),
              ),
              pw.SizedBox(height: 8),
              pw.Text('Certificate of Appreciation for Voluntary Blood Donation',
                  style: const pw.TextStyle(fontSize: 16)),
              pw.SizedBox(height: 24),
              pw.Text(
                donorName,
                style: const pw.TextStyle(fontSize: 32, fontWeight: pw.FontWeight.bold),
              ),
              pw.SizedBox(height: 12),
              pw.Text('Donor ID: $donorCode  •  Milestone: $milestoneCount Verified Donations'),
              pw.SizedBox(height: 20),
              pw.Text('Certificate Code: $certificateCode'),
              pw.SizedBox(height: 8),
              pw.Text('Issued: $dateText'),
            ],
          ),
        ),
      ),
    );
    return doc;
  }
}
