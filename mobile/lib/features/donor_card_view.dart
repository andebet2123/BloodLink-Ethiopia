import 'package:flutter/material.dart';
import 'package:printing/printing.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../core/app_theme.dart';
import '../core/certificate_pdf.dart';
import '../core/ethiopian_calendar.dart';
import '../core/file_share_service.dart';

class HeroDonorIdCard extends StatelessWidget {
  final bool isAm;
  final String donorName;
  final String donorCode;
  final String bloodType;
  final String status;
  final String qrPayload;
  final bool showEthiopianDate;
  final bool compact;

  const HeroDonorIdCard({
    super.key,
    required this.isAm,
    this.donorName = 'Abebe Bikila',
    this.donorCode = 'BL-ET-0001',
    this.bloodType = 'O-',
    this.status = 'ELIGIBLE',
    this.qrPayload =
        'BL1.eyJ2IjoxLCJkYyI6IkJMLUVULTAwMDEiLCJidCI6Ik8tIiwic3QiOiJFTElHSUJMRSJ9.offline-sig',
    this.showEthiopianDate = true,
    this.compact = false,
  });

  Future<void> _downloadPdf(BuildContext context) async {
    try {
      final doc = await DonorCertificatePdfBuilder.build(
        donorName: donorName,
        donorCode: donorCode,
        milestoneCount: 10,
        certificateCode: 'CERT-$donorCode-M10',
        awardedAtUtc: DateTime.now().toUtc(),
        showEthiopianDate: showEthiopianDate,
      );
      await Printing.sharePdf(
        bytes: await doc.save(),
        filename: 'bloodlink-certificate-$donorCode.pdf',
      );
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isAm
                ? 'PDF ሰርተፊኬት ማውረድ አልተቻለም።'
                : 'Could not export PDF certificate.',
          ),
        ),
      );
    }
  }

  Future<void> _sharePdf(BuildContext context) async {
    try {
      await FileShareService.shareCertificatePdf(
        donorName: donorName,
        donorCode: donorCode,
        milestoneCount: 10,
        certificateCode: 'CERT-$donorCode-M10',
        showEthiopianDate: showEthiopianDate,
      );
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isAm
                ? 'PDF ሰርተፊኬት ማጋራት አልተቻለም።'
                : 'Could not share PDF certificate.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final ecNow = EthiopianDate.fromGregorian(DateTime.now().toUtc());
    final issuedText = showEthiopianDate
        ? (isAm ? ecNow.formatAm() : ecNow.formatEn())
        : DateTime.now().toUtc().toIso8601String().split('T').first;

    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [AppTheme.darkRed, AppTheme.primaryRed, AppTheme.accentRed],
        ),
        boxShadow: [
          BoxShadow(
            color: AppTheme.primaryRed.withValues(alpha: 0.28),
            blurRadius: 20,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Stack(
        children: [
          Positioned(
            right: -30,
            top: -30,
            child: Container(
              width: 140,
              height: 140,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: Colors.white.withValues(alpha: 0.1),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 6),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        bloodType,
                        style: const TextStyle(
                          color: AppTheme.primaryRed,
                          fontWeight: FontWeight.w900,
                          fontSize: 18,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isAm ? 'ብለድሊንክ ኢትዮጵያ' : 'BLOODLINK ETHIOPIA',
                            style: const TextStyle(
                              color: Colors.white70,
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 1.0,
                            ),
                          ),
                          Text(
                            donorName,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 18,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 10, vertical: 5),
                      decoration: BoxDecoration(
                        color: AppTheme.emerald,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: const Color(0xFF96DEC2)),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.verified,
                              color: Colors.white, size: 13),
                          const SizedBox(width: 4),
                          Text(
                            status,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 18),
                Center(
                  child: Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: QrImageView(
                      data: qrPayload,
                      size: compact ? 132 : 172,
                      backgroundColor: Colors.white,
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Text(
                  '$donorCode • $bloodType (Verified) • $status',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  isAm
                      ? 'ከመስመር ውጭ የሚሠራ • $issuedText'
                      : 'Offline Ready • $issuedText',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white70, fontSize: 11),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      flex: 3,
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(
                          backgroundColor: Colors.white,
                          foregroundColor: AppTheme.primaryRed,
                          minimumSize: const Size.fromHeight(44),
                        ),
                        onPressed: () => _downloadPdf(context),
                        icon:
                            const Icon(Icons.picture_as_pdf_outlined, size: 18),
                        label: Text(
                          isAm
                              ? 'የPDF ሰርተፊኬት አውርድ'
                              : 'Download PDF Certificate',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.white,
                          side: const BorderSide(color: Colors.white70),
                          minimumSize: const Size.fromHeight(44),
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                        ),
                        onPressed: () => _sharePdf(context),
                        icon: const Icon(Icons.share_outlined, size: 17),
                        label: Text(
                          isAm ? 'አጋራ' : 'Share',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Reference-inspired horizontal Blood Group droplet pill strip (O-, O+, A-, A+, B-, B+, AB-, AB+).
class BloodGroupPillStrip extends StatelessWidget {
  final bool isAm;
  final String selectedBloodType;
  final ValueChanged<String>? onSelected;

  const BloodGroupPillStrip({
    super.key,
    required this.isAm,
    this.selectedBloodType = 'O-',
    this.onSelected,
  });

  static const List<String> bloodTypes = [
    'O-',
    'O+',
    'A-',
    'A+',
    'B-',
    'B+',
    'AB-',
    'AB+'
  ];

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          isAm ? 'የደም ቡድኖች' : 'Blood Groups',
          style: Theme.of(context)
              .textTheme
              .titleMedium
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 10),
        SizedBox(
          height: 62,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: bloodTypes.length,
            separatorBuilder: (_, __) => const SizedBox(width: 8),
            itemBuilder: (context, idx) {
              final bt = bloodTypes[idx];
              final active = bt == selectedBloodType;
              return InkWell(
                borderRadius: BorderRadius.circular(16),
                onTap: () => onSelected?.call(bt),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  width: 52,
                  decoration: BoxDecoration(
                    color: active
                        ? AppTheme.primaryRed
                        : (isDark ? AppTheme.darkSurface : Colors.white),
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(
                      color: active
                          ? AppTheme.darkRed
                          : (isDark
                              ? const Color(0xFF24324B)
                              : AppTheme.lightBorder),
                    ),
                    boxShadow: active
                        ? [
                            BoxShadow(
                              color:
                                  AppTheme.primaryRed.withValues(alpha: 0.24),
                              blurRadius: 10,
                              offset: const Offset(0, 4),
                            ),
                          ]
                        : null,
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(
                        Icons.water_drop,
                        size: 16,
                        color: active ? Colors.white : AppTheme.primaryRed,
                      ),
                      const SizedBox(height: 3),
                      Text(
                        bt,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                          color: active
                              ? Colors.white
                              : (isDark ? Colors.white : AppTheme.navy),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

/// Reference-inspired 2x2 Quick Activity tile grid for core donor workflows.
class QuickActivityGrid extends StatelessWidget {
  final bool isAm;
  final VoidCallback onDonateTap;
  final VoidCallback onQrTap;
  final VoidCallback onAlertsTap;
  final VoidCallback onProfileTap;

  const QuickActivityGrid({
    super.key,
    required this.isAm,
    required this.onDonateTap,
    required this.onQrTap,
    required this.onAlertsTap,
    required this.onProfileTap,
  });

  @override
  Widget build(BuildContext context) {
    final tiles = [
      (
        icon: Icons.favorite_outline,
        title: isAm ? 'ደም ለግስ' : 'Donate Blood',
        subtitle: isAm ? 'ቀጠሮ ይያዙ' : 'Book appointment',
        tint: AppTheme.primaryRed,
        bg: AppTheme.softRed,
        onTap: onDonateTap,
      ),
      (
        icon: Icons.qr_code_2_outlined,
        title: isAm ? 'QR ካርድ' : 'Donor QR Card',
        subtitle: isAm ? 'ከመስመር ውጭ' : 'Offline ready',
        tint: AppTheme.navy,
        bg: const Color(0xFFEAF0F8),
        onTap: onQrTap,
      ),
      (
        icon: Icons.notifications_active_outlined,
        title: isAm ? 'ማሳወቂያዎች' : 'Blood Alerts',
        subtitle: isAm ? 'አስቸኳይ ጥሪዎች' : 'Urgent needs',
        tint: const Color(0xFFC57C16),
        bg: const Color(0xFFFEF6E7),
        onTap: onAlertsTap,
      ),
      (
        icon: Icons.verified_user_outlined,
        title: isAm ? 'መገለጫ' : 'Profile & Role',
        subtitle: isAm ? 'ቅንብሮችና መለያ' : 'Account & settings',
        tint: AppTheme.emerald,
        bg: const Color(0xFFE8F6F0),
        onTap: onProfileTap,
      ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          isAm ? 'ፈጣን አገልግሎቶች' : 'Quick Activity',
          style: Theme.of(context)
              .textTheme
              .titleMedium
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 10),
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisSpacing: 10,
          mainAxisSpacing: 10,
          childAspectRatio: 2.0,
          children: tiles.map((tile) {
            final isDark = Theme.of(context).brightness == Brightness.dark;
            return Card(
              child: InkWell(
                borderRadius: BorderRadius.circular(20),
                onTap: tile.onTap,
                child: Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  child: Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: isDark
                              ? tile.tint.withValues(alpha: 0.22)
                              : tile.bg,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(tile.icon,
                            color: isDark ? Colors.white : tile.tint, size: 20),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              tile.title,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                  fontWeight: FontWeight.w700, fontSize: 13),
                            ),
                            Text(
                              tile.subtitle,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context)
                                  .textTheme
                                  .bodySmall
                                  ?.copyWith(fontSize: 11),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            );
          }).toList(),
        ),
      ],
    );
  }
}

class NextEligibleCountdownCard extends StatelessWidget {
  final bool isAm;
  final bool showEthiopianDate;
  final int daysRemaining;

  const NextEligibleCountdownCard({
    super.key,
    required this.isAm,
    required this.showEthiopianDate,
    this.daysRemaining = 0,
  });

  @override
  Widget build(BuildContext context) {
    final targetDate =
        DateTime.now().toUtc().add(Duration(days: daysRemaining));
    final ec = EthiopianDate.fromGregorian(targetDate);
    final dateStr = showEthiopianDate
        ? (isAm ? ec.formatAm() : ec.formatEn())
        : targetDate.toIso8601String().split('T').first;
    final eligibleNow = daysRemaining <= 0;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Container(
              width: 52,
              height: 52,
              decoration: BoxDecoration(
                color: Theme.of(context).brightness == Brightness.dark
                    ? (eligibleNow
                        ? AppTheme.darkSuccess.withValues(alpha: 0.18)
                        : AppTheme.darkWarning.withValues(alpha: 0.18))
                    : (eligibleNow
                        ? const Color(0xFFE8F6F0)
                        : const Color(0xFFFEF6E7)),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Icon(
                eligibleNow ? Icons.favorite : Icons.timer_outlined,
                color: Theme.of(context).brightness == Brightness.dark
                    ? (eligibleNow
                        ? AppTheme.darkSuccess
                        : AppTheme.darkWarning)
                    : (eligibleNow ? AppTheme.emerald : AppTheme.amber),
                size: 26,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isAm ? 'ቀጣይ የልገሳ ብቁ ቀን' : 'Next Eligible Donation',
                    style: Theme.of(context).textTheme.labelMedium,
                  ),
                  const SizedBox(height: 2),
                  Text(
                    eligibleNow
                        ? (isAm
                            ? 'አሁን ለመለገስ ብቁ ነዎት!'
                            : 'Eligible to donate now!')
                        : (isAm
                            ? '$daysRemaining ቀናት ይቀራሉ'
                            : '$daysRemaining days remaining'),
                    style: Theme.of(context)
                        .textTheme
                        .titleMedium
                        ?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  Text(dateStr, style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class MilestoneBadgesCard extends StatelessWidget {
  final bool isAm;
  final int verifiedDonations;

  const MilestoneBadgesCard({
    super.key,
    required this.isAm,
    this.verifiedDonations = 10,
  });

  @override
  Widget build(BuildContext context) {
    const milestones = [1, 5, 10, 25, 50];
    final nextMilestone = milestones.firstWhere(
      (m) => m > verifiedDonations,
      orElse: () => 50,
    );
    final progress = (verifiedDonations / nextMilestone).clamp(0.0, 1.0);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  isAm ? 'የልገሳ ባጆች (1–50)' : 'Milestone Badges',
                  style: Theme.of(context)
                      .textTheme
                      .titleMedium
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                Text(
                  '$verifiedDonations / $nextMilestone',
                  style: const TextStyle(
                      color: AppTheme.primaryRed, fontWeight: FontWeight.w800),
                ),
              ],
            ),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(999),
              child: LinearProgressIndicator(
                value: progress,
                minHeight: 8,
                color: Theme.of(context).colorScheme.primary,
                backgroundColor: Theme.of(context).colorScheme.primaryContainer,
              ),
            ),
            const SizedBox(height: 14),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: milestones.map((m) {
                final unlocked = verifiedDonations >= m;
                return Column(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: unlocked
                            ? AppTheme.primaryRed
                            : Colors.grey.withValues(alpha: 0.16),
                      ),
                      child: Icon(
                        unlocked ? Icons.workspace_premium : Icons.lock_outline,
                        color: unlocked ? Colors.white : Colors.grey,
                        size: 20,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '$m',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight:
                            unlocked ? FontWeight.w800 : FontWeight.w500,
                      ),
                    ),
                  ],
                );
              }).toList(),
            ),
          ],
        ),
      ),
    );
  }
}
