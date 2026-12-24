import 'package:flutter/material.dart';
import '../core/app_theme.dart';
import '../core/ethiopian_calendar.dart';
import '../core/intent_launcher.dart';
import '../core/ui_components.dart';

/// Shared RBC compatibility map (ABO/Rh clinical rules).
const Map<String, ({List<String> donateTo, List<String> receiveFrom})>
    kRbcCompatibility = {
  'O-': (
    donateTo: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
    receiveFrom: ['O-'],
  ),
  'O+': (
    donateTo: ['O+', 'A+', 'B+', 'AB+'],
    receiveFrom: ['O-', 'O+'],
  ),
  'A-': (
    donateTo: ['A-', 'A+', 'AB-', 'AB+'],
    receiveFrom: ['O-', 'A-'],
  ),
  'A+': (
    donateTo: ['A+', 'AB+'],
    receiveFrom: ['O-', 'O+', 'A-', 'A+'],
  ),
  'B-': (
    donateTo: ['B-', 'B+', 'AB-', 'AB+'],
    receiveFrom: ['O-', 'B-'],
  ),
  'B+': (
    donateTo: ['B+', 'AB+'],
    receiveFrom: ['O-', 'O+', 'B-', 'B+'],
  ),
  'AB-': (
    donateTo: ['AB-', 'AB+'],
    receiveFrom: ['O-', 'A-', 'B-', 'AB-'],
  ),
  'AB+': (
    donateTo: ['AB+'],
    receiveFrom: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
  ),
};

class EthiopianBloodBank {
  final String nameEn;
  final String nameAm;
  final String cityEn;
  final String cityAm;
  final String phone;
  final bool isHotlineFallback;
  final String mapsQuery;

  const EthiopianBloodBank({
    required this.nameEn,
    required this.nameAm,
    required this.cityEn,
    required this.cityAm,
    required this.phone,
    this.isHotlineFallback = false,
    required this.mapsQuery,
  });
}

/// 8 major Ethiopian blood banks (verified Addis line from seed; 907 national
/// hotline used for regional entries where no verified local line is stored).
const List<EthiopianBloodBank> kEthiopianBloodBanks = [
  EthiopianBloodBank(
    nameEn: 'Ethiopian National Blood Bank Service',
    nameAm: 'የኢትዮጵያ ብሔራዊ የደም ባንክ አገልግሎት',
    cityEn: 'Addis Ababa',
    cityAm: 'አዲስ አበባ',
    phone: '+251115513140',
    mapsQuery: 'Ethiopian National Blood Bank Service, Addis Ababa, Ethiopia',
  ),
  EthiopianBloodBank(
    nameEn: 'Bahir Dar Regional Blood Bank',
    nameAm: 'ባህር ዳር ክልላዊ የደም ባንክ',
    cityEn: 'Bahir Dar',
    cityAm: 'ባህር ዳር',
    phone: '907',
    isHotlineFallback: true,
    mapsQuery: 'Bahir Dar Blood Bank, Bahir Dar, Ethiopia',
  ),
  EthiopianBloodBank(
    nameEn: 'Gondar Regional Blood Bank',
    nameAm: 'ጎንደር ክልላዊ የደም ባንክ',
    cityEn: 'Gondar',
    cityAm: 'ጎንደር',
    phone: '907',
    isHotlineFallback: true,
    mapsQuery: 'Gondar Blood Bank, Gondar, Ethiopia',
  ),
  EthiopianBloodBank(
    nameEn: 'Dessie Regional Blood Bank',
    nameAm: 'ደሴ ክልላዊ የደም ባንክ',
    cityEn: 'Dessie',
    cityAm: 'ደሴ',
    phone: '907',
    isHotlineFallback: true,
    mapsQuery: 'Dessie Blood Bank, Dessie, Ethiopia',
  ),
  EthiopianBloodBank(
    nameEn: 'Jimma Regional Blood Bank',
    nameAm: 'ጅማ ክልላዊ የደም ባንክ',
    cityEn: 'Jimma',
    cityAm: 'ጅማ',
    phone: '907',
    isHotlineFallback: true,
    mapsQuery: 'Jimma Blood Bank, Jimma, Ethiopia',
  ),
  EthiopianBloodBank(
    nameEn: 'Hawassa Regional Blood Bank',
    nameAm: 'ሀዋሳ ክልላዊ የደም ባንክ',
    cityEn: 'Hawassa',
    cityAm: 'ሀዋሳ',
    phone: '907',
    isHotlineFallback: true,
    mapsQuery: 'Hawassa Blood Bank, Hawassa, Ethiopia',
  ),
  EthiopianBloodBank(
    nameEn: 'Mekelle Regional Blood Bank',
    nameAm: 'መቐለ ክልላዊ የደም ባንክ',
    cityEn: 'Mekelle',
    cityAm: 'መቐለ',
    phone: '907',
    isHotlineFallback: true,
    mapsQuery: 'Mekelle Blood Bank, Mekelle, Ethiopia',
  ),
  EthiopianBloodBank(
    nameEn: 'Dire Dawa Regional Blood Bank',
    nameAm: 'ድሬዳዋ ክልላዊ የደም ባንክ',
    cityEn: 'Dire Dawa',
    cityAm: 'ድሬዳዋ',
    phone: '907',
    isHotlineFallback: true,
    mapsQuery: 'Dire Dawa Blood Bank, Dire Dawa, Ethiopia',
  ),
];

enum DonorToolsSection { quiz, compatibility, bloodBanks }

class DonorToolsPage extends StatefulWidget {
  final bool isAm;
  final bool showEthiopianDate;
  final DonorToolsSection initialSection;

  const DonorToolsPage({
    super.key,
    required this.isAm,
    required this.showEthiopianDate,
    this.initialSection = DonorToolsSection.quiz,
  });

  @override
  State<DonorToolsPage> createState() => _DonorToolsPageState();
}

class _DonorToolsPageState extends State<DonorToolsPage> {
  late DonorToolsSection _section;
  final List<bool> _answers = [true, true, true, true, true];
  DateTime? _lastDonationDate;
  String _selectedType = 'O-';

  @override
  void initState() {
    super.initState();
    _section = widget.initialSection;
  }

  bool get _isEligible => _answers.every((a) => a);

  int get _daysLeft {
    if (_lastDonationDate == null) return 0;
    final elapsed =
        DateTime.now().toUtc().difference(_lastDonationDate!.toUtc()).inDays;
    final left = 90 - elapsed;
    return left > 0 ? left : 0;
  }

  Future<void> _pickLastDonationDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _lastDonationDate ?? now.subtract(const Duration(days: 60)),
      firstDate: now.subtract(const Duration(days: 730)),
      lastDate: now,
    );
    if (picked != null && mounted) {
      setState(() => _lastDonationDate = picked);
    }
  }

  Future<void> _tryLaunch(
      Future<bool> Function() action, String fallback) async {
    final ok = await action();
    if (!ok && mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(fallback)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAm = widget.isAm;
    final theme = Theme.of(context);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          isAm ? 'የለጋሽ መሣሪያዎች እና መረጃ' : 'Donor Tools & Directory',
          style: theme.textTheme.titleLarge,
        ),
        const SizedBox(height: 10),
        SegmentedButton<DonorToolsSection>(
          segments: [
            ButtonSegment(
              value: DonorToolsSection.quiz,
              label: Text(isAm ? 'ብቁነት' : 'Quiz'),
              icon: const Icon(Icons.fact_check_outlined, size: 16),
            ),
            ButtonSegment(
              value: DonorToolsSection.compatibility,
              label: Text(isAm ? 'ተስማሚነት' : 'Types'),
              icon: const Icon(Icons.water_drop_outlined, size: 16),
            ),
            ButtonSegment(
              value: DonorToolsSection.bloodBanks,
              label: Text(isAm ? 'ባንኮች' : 'Banks'),
              icon: const Icon(Icons.location_on_outlined, size: 16),
            ),
          ],
          selected: {_section},
          onSelectionChanged: (sel) => setState(() => _section = sel.first),
        ),
        const SizedBox(height: 14),
        if (_section == DonorToolsSection.quiz) _buildQuizSection(isAm, theme),
        if (_section == DonorToolsSection.compatibility)
          _buildCompatibilitySection(isAm, theme),
        if (_section == DonorToolsSection.bloodBanks)
          _buildBloodBanksSection(isAm, theme),
      ],
    );
  }

  Widget _buildQuizSection(bool isAm, ThemeData theme) {
    final questions = [
      isAm ? 'ዕድሜዎ በ18 እና 65 መካከል ነው?' : 'Are you between 18 and 65 years old?',
      isAm ? 'ክብደትዎ ≥ 50 ኪ.ግ ነው?' : 'Is your weight at least 50 kg?',
      isAm
          ? 'ዛሬ ጤነኛ ይሰማዎታል (ትኩሳት/ጉንፋን የለም)?'
          : 'Do you feel healthy today (no fever or cold)?',
      isAm
          ? 'የመጨረሻ ልገሳዎ ከ90 ቀን በላይ ነው (ወይም የመጀመሪያዎ)?'
          : 'Was your last donation over 90 days ago (or first time)?',
      isAm
          ? 'ባለፉት 6 ወራት ቀዶ ጥገና/ንቅሳት አላደረጉም?'
          : 'No surgery, tattoo, or piercing in the last 6 months?',
    ];

    final nextDate = _lastDonationDate?.toUtc().add(const Duration(days: 90));
    final ecNext =
        nextDate != null ? EthiopianDate.fromGregorian(nextDate) : null;
    final nextDateLabel = nextDate == null
        ? null
        : widget.showEthiopianDate
            ? (isAm ? ecNext!.formatAm() : ecNext!.formatEn())
            : nextDate.toIso8601String().split('T').first;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        isAm
                            ? 'ባለ 5 ጥያቄ የብቁነት መፈተሻ'
                            : '5-Question Eligibility Quiz',
                        style: theme.textTheme.titleMedium,
                      ),
                    ),
                    _isEligible
                        ? BloodLinkStatusPill.success(
                            context, isAm ? 'ብቁ' : 'ELIGIBLE')
                        : BloodLinkStatusPill.warning(
                            context, isAm ? 'ጊዜያዊ ዕገዳ' : 'DEFERRED'),
                  ],
                ),
                const SizedBox(height: 8),
                ...List.generate(questions.length, (i) {
                  return SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(questions[i], style: theme.textTheme.bodySmall),
                    subtitle: Text(_answers[i]
                        ? (isAm ? 'አዎ' : 'Yes')
                        : (isAm ? 'አይ' : 'No')),
                    value: _answers[i],
                    onChanged: (v) => setState(() => _answers[i] = v),
                  );
                }),
                const SizedBox(height: 6),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: _isEligible
                        ? AppTheme.emerald.withValues(alpha: 0.12)
                        : AppTheme.amber.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    _isEligible
                        ? (isAm
                            ? 'ውጤት፡ ለቀዳሚ ብቁነት ዝግጁ ነዎት! (የመጨረሻው ምርመራ በደም ባንክ ይረጋገጣል።)'
                            : 'Result: You appear preliminarily eligible! Final clinical screening happens at the blood bank.')
                        : (isAm
                            ? 'ውጤት፡ ጊዜያዊ ዕገዳ — እባክዎ የደም ባንክ ባለሙያ ያማክሩ ወይም ሁኔታዎች ሲስተካከሉ ይሞክሩ።'
                            : 'Result: Temporarily deferred — please consult a blood bank clinician or try again once eligible.'),
                    style: theme.textTheme.bodySmall
                        ?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  isAm ? 'የ90 ቀን ቆጣሪ (Countdown)' : '90-Day Donation Countdown',
                  style: theme.textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _pickLastDonationDate,
                  icon: const Icon(Icons.calendar_today_outlined, size: 17),
                  label: Text(
                    _lastDonationDate == null
                        ? (isAm
                            ? 'የመጨረሻ ልገሳ ቀን ይምረጡ'
                            : 'Select Last Donation Date')
                        : (isAm
                            ? 'ተመርጧል፡ ${_lastDonationDate!.toIso8601String().split('T').first}'
                            : 'Selected: ${_lastDonationDate!.toIso8601String().split('T').first}'),
                  ),
                ),
                if (_lastDonationDate != null) ...[
                  const SizedBox(height: 12),
                  _daysLeft == 0
                      ? BloodLinkStatusPill.success(
                          context,
                          isAm ? 'አሁን መለገስ ይችላሉ!' : 'YOU CAN DONATE NOW!',
                        )
                      : BloodLinkStatusPill.warning(
                          context,
                          isAm
                              ? 'ለቀጣዩ ልገሳ $_daysLeft ቀናት ቀሩዎት'
                              : '$_daysLeft DAYS LEFT',
                        ),
                  const SizedBox(height: 6),
                  Text(
                    isAm
                        ? 'የሚቀጥለው ብቁ ቀን፡ $nextDateLabel'
                        : 'Next eligible date: $nextDateLabel',
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildCompatibilitySection(bool isAm, ThemeData theme) {
    final entry = kRbcCompatibility[_selectedType]!;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isAm
                  ? 'የደም አይነት ተስማሚነት መመሪያ (RBC)'
                  : 'Blood Compatibility Guide (RBC)',
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: kRbcCompatibility.keys.map((bt) {
                return ChoiceChip(
                  label: Text(bt,
                      style: const TextStyle(fontWeight: FontWeight.w800)),
                  selected: bt == _selectedType,
                  onSelected: (_) => setState(() => _selectedType = bt),
                );
              }).toList(),
            ),
            const SizedBox(height: 16),
            Text(
              isAm ? 'ለማን መለገስ ይችላል? (Can Donate To)' : 'Can Donate To',
              style: theme.textTheme.titleSmall
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: entry.donateTo
                  .map((bt) => BloodLinkStatusPill.success(context, bt))
                  .toList(),
            ),
            const SizedBox(height: 16),
            Text(
              isAm ? 'ከማን መቀበል ይችላል? (Can Receive From)' : 'Can Receive From',
              style: theme.textTheme.titleSmall
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: entry.receiveFrom
                  .map((bt) => Chip(
                        label: Text(bt,
                            style:
                                const TextStyle(fontWeight: FontWeight.w700)),
                      ))
                  .toList(),
            ),
            if (_selectedType == 'O-' || _selectedType == 'AB+') ...[
              const SizedBox(height: 12),
              Text(
                _selectedType == 'O-'
                    ? (isAm
                        ? 'O- ዓለም አቀፍ RBC ለጋሽ ነው።'
                        : 'O- is the universal RBC donor.')
                    : (isAm
                        ? 'AB+ ዓለም አቀፍ RBC ተቀባይ ነው።'
                        : 'AB+ is the universal RBC recipient.'),
                style: theme.textTheme.bodySmall
                    ?.copyWith(fontWeight: FontWeight.w700),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildBloodBanksSection(bool isAm, ThemeData theme) {
    return Column(
      children: kEthiopianBloodBanks.map((bank) {
        return Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isAm ? bank.nameAm : bank.nameEn,
                    style: theme.textTheme.titleSmall
                        ?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${isAm ? bank.cityAm : bank.cityEn} • ${bank.phone}${bank.isHotlineFallback ? (isAm ? ' (ብሔራዊ መስመር)' : ' (National Hotline)') : ''}',
                    style: theme.textTheme.bodySmall,
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _tryLaunch(
                            () => IntentLauncher.openMaps(bank.mapsQuery),
                            isAm
                                ? 'Google Maps መክፈት አልተቻለም።'
                                : 'Could not open maps app.',
                          ),
                          icon: const Icon(Icons.directions_outlined, size: 17),
                          label: Text(isAm ? 'ካርታ (Maps)' : 'Directions'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: () => _tryLaunch(
                            () => IntentLauncher.dialPhone(bank.phone),
                            isAm
                                ? 'ስልክ መደወያ መክፈት አልተቻለም።'
                                : 'Could not open phone dialer.',
                          ),
                          icon: const Icon(Icons.call_outlined, size: 17),
                          label: Text(isAm ? 'ደውል' : 'Call'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        );
      }).toList(),
    );
  }
}
