import 'package:flutter/material.dart';
import '../core/api_client.dart';
import '../core/app_theme.dart';
import '../core/background_sync_service.dart';
import '../core/ethiopian_calendar.dart';
import '../core/local_db.dart';
import '../core/offline_sync_queue.dart';
import '../core/ui_components.dart';

enum AppRole { donor, bloodBankStaff, hospitalStaff, labTech }

class MobileNotificationItem {
  final String id;
  final String titleEn;
  final String titleAm;
  final String bodyEn;
  final String bodyAm;
  final bool isRead;

  const MobileNotificationItem({
    required this.id,
    required this.titleEn,
    required this.titleAm,
    required this.bodyEn,
    required this.bodyAm,
    this.isRead = false,
  });

  MobileNotificationItem copyWith({bool? isRead}) => MobileNotificationItem(
        id: id,
        titleEn: titleEn,
        titleAm: titleAm,
        bodyEn: bodyEn,
        bodyAm: bodyAm,
        isRead: isRead ?? this.isRead,
      );
}

class DonateAppointmentsView extends StatelessWidget {
  final bool isAm;
  final bool showEthiopianDate;
  final OfflineSyncQueue queue;
  final VoidCallback onBookOffline;
  final BackgroundSyncService? syncService;
  final List<LocalAppointment> localAppointments;
  final ValueChanged<LocalAppointment>? onToggleAppointmentStatus;
  final ValueChanged<String>? onDeleteAppointment;

  const DonateAppointmentsView({
    super.key,
    required this.isAm,
    required this.showEthiopianDate,
    required this.queue,
    required this.onBookOffline,
    this.syncService,
    this.localAppointments = const [],
    this.onToggleAppointmentStatus,
    this.onDeleteAppointment,
  });

  @override
  Widget build(BuildContext context) {
    final driveDate = EthiopianDate.fromGregorian(
        DateTime.now().toUtc().add(const Duration(days: 2)));
    final dateText = showEthiopianDate
        ? (isAm ? driveDate.formatAm() : driveDate.formatEn())
        : DateTime.now()
            .toUtc()
            .add(const Duration(days: 2))
            .toIso8601String()
            .split('T')
            .first;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          isAm ? 'ቀጠሮ እና ሞባይል ዘመቻዎች' : 'Donate & Mobile Drives',
          style: Theme.of(context)
              .textTheme
              .titleLarge
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 12),
        Card(
          clipBehavior: Clip.antiAlias,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AspectRatio(
                aspectRatio: 16 / 9,
                child: Image.asset(
                  'assets/images/community-drive-tent.webp',
                  fit: BoxFit.cover,
                  semanticLabel: isAm
                      ? 'በኢትዮጵያ ዩኒቨርሲቲ ግቢ ውስጥ የሚካሄድ የደም ልገሳ ዘመቻ'
                      : 'Ethiopian university campus blood donation drive',
                  errorBuilder: (_, __, ___) => Container(
                    color: Theme.of(context).colorScheme.primaryContainer,
                    alignment: Alignment.center,
                    child: Icon(
                      Icons.volunteer_activism_outlined,
                      size: 40,
                      color: Theme.of(context).colorScheme.primary,
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color:
                                Theme.of(context).colorScheme.primaryContainer,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Icon(Icons.bloodtype,
                              color: Theme.of(context).colorScheme.primary),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isAm
                                    ? 'የዩኒቨርሲቲ ግቢ የደም ልገሳ ዘመቻ'
                                    : 'University Campus Blood Drive',
                                style: const TextStyle(
                                    fontWeight: FontWeight.w700),
                              ),
                              Text(
                                isAm
                                    ? 'የማህበረሰብ ድንኳን (ዲሞ) • $dateText'
                                    : 'Community Outreach (Demo) • $dateText',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      onPressed: onBookOffline,
                      icon: const Icon(Icons.event_available),
                      label: Text(isAm
                          ? 'ቀጠሮ ያዝ (ከመስመር ውጭ ዝግጁ)'
                          : 'Book Appointment (Offline-Ready)'),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Card(
          clipBehavior: Clip.antiAlias,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AspectRatio(
                aspectRatio: 16 / 9,
                child: Image.asset(
                  'assets/images/donor-clinic-smile.webp',
                  fit: BoxFit.cover,
                  semanticLabel: isAm
                      ? 'በክሊኒክ ውስጥ በፈገግታ የተቀመጠች ኢትዮጵያዊት ለጋሽ'
                      : 'Smiling Ethiopian woman donor inside a bright donation clinic',
                  errorBuilder: (_, __, ___) => Container(
                    color: Theme.of(context).colorScheme.primaryContainer,
                    alignment: Alignment.center,
                    child: Icon(
                      Icons.local_hospital_outlined,
                      size: 40,
                      color: Theme.of(context).colorScheme.primary,
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            isAm
                                ? 'ክልላዊ የፈቃደኛ ደም ባንክ ማዕከል'
                                : 'Regional Voluntary Blood Center',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ),
                        BloodLinkStatusPill.success(
                          context,
                          isAm ? 'ክፍት' : 'OPEN',
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isAm
                          ? 'የQR ካርድ መግቢያ እና ሙያዊ የነርስ ክብካቤ'
                          : 'QR check-in & supervised clinical care',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: syncService != null
              ? ValueListenableBuilder<SyncServiceState>(
                  valueListenable: syncService!.state,
                  builder: (context, syncState, _) => ListTile(
                    leading: Icon(
                      syncState.status == SyncStatus.offline
                          ? Icons.cloud_off_outlined
                          : syncState.status == SyncStatus.syncing
                              ? Icons.sync
                              : Icons.cloud_done_outlined,
                      color: syncState.status == SyncStatus.offline
                          ? AppTheme.amber
                          : AppTheme.emerald,
                    ),
                    title: Text(isAm
                        ? 'የጀርባ ማመሳሰያ (Background Sync)'
                        : 'Background Sync Queue'),
                    subtitle: Text(
                      syncState.message ??
                          (isAm
                              ? '${queue.length} ተግባር(ራት) በመጠባበቅ ላይ'
                              : '${queue.length} pending action(s) queued'),
                    ),
                    trailing: TextButton(
                      onPressed: () => syncService!.syncNow(),
                      child: Text(isAm ? 'አሁን ላክ' : 'Sync'),
                    ),
                  ),
                )
              : ListTile(
                  leading: const Icon(Icons.cloud_done_outlined,
                      color: AppTheme.emerald),
                  title: Text(isAm
                      ? 'የመስመር ውጭ ወረፋ (Offline Queue)'
                      : 'Offline Sync Queue'),
                  subtitle: Text(
                    isAm
                        ? '${queue.length} ተግባር(ራት) በመጠባበቅ ላይ'
                        : '${queue.length} pending action(s) queued',
                  ),
                ),
        ),
        if (localAppointments.isNotEmpty) ...[
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isAm
                        ? 'በSQLite የተቀመጡ ቀጠሮዎች (ኦፍላይን)'
                        : 'Saved Local Appointments (SQLite)',
                    style: Theme.of(context)
                        .textTheme
                        .titleSmall
                        ?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 8),
                  ...localAppointments.map(
                    (appt) => ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(appt.driveTitle),
                      subtitle: Text('${appt.venue} • ${appt.status}'),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                            tooltip: isAm ? 'ሁኔታ ቀይር' : 'Toggle status',
                            icon: const Icon(Icons.check_circle_outline,
                                size: 20),
                            onPressed: () =>
                                onToggleAppointmentStatus?.call(appt),
                          ),
                          IconButton(
                            tooltip: isAm ? 'አጥፋ' : 'Delete',
                            icon: const Icon(Icons.delete_outline, size: 20),
                            onPressed: () => onDeleteAppointment?.call(appt.id),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class BloodBankStaffView extends StatelessWidget {
  final bool isAm;
  final OfflineSyncQueue queue;
  final VoidCallback onFlushQueue;

  const BloodBankStaffView({
    super.key,
    required this.isAm,
    required this.queue,
    required this.onFlushQueue,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.qr_code_scanner,
                    color: AppTheme.primaryRed, size: 28),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    isAm ? 'የQR ለጋሽ መግቢያ ማረጋገጫ' : 'QR Donor Check-In Scanner',
                    style: Theme.of(context)
                        .textTheme
                        .titleMedium
                        ?.copyWith(fontWeight: FontWeight.w800),
                  ),
                ),
                queue.length > 0
                    ? BloodLinkStatusPill.warning(
                        context, 'Queue: ${queue.length}')
                    : BloodLinkStatusPill.success(context, 'Queue: 0'),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              isAm
                  ? 'ካሜራውን በለጋሹ QR ካርድ ላይ በማመልከት ከመስመር ውጭ ወይም በኦንላይን ያረጋግጡ። የታካሚ ስም ወይም የTTI ውጤት አይታይም።'
                  : 'Scan donor QR card online or offline. No patient names or TTI results are ever shown.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: onFlushQueue,
              icon: const Icon(Icons.sync),
              label: Text(isAm ? 'የOffline Queue ላክ' : 'Sync Pending Queue'),
            ),
          ],
        ),
      ),
    );
  }
}

class HospitalStaffView extends StatelessWidget {
  final bool isAm;
  const HospitalStaffView({super.key, required this.isAm});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.local_hospital_outlined,
                    color: AppTheme.primaryRed, size: 26),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    isAm ? 'የሆስፒታል የደም ጥያቄዎች' : 'Hospital Blood Requests',
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context)
                        .textTheme
                        .titleMedium
                        ?.copyWith(fontWeight: FontWeight.w800),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('REQ-2026-0001 • O- RBC'),
              subtitle: const Text('Ref: PT-TASH-9041 • 1/4 units reserved'),
              trailing: BloodLinkStatusPill.critical(context, 'CRITICAL'),
            ),
            const Divider(height: 1),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('REQ-2026-0002 • A+ PLATELETS'),
              subtitle: const Text('Ref: PT-SPH-3318 • 0/2 units reserved'),
              trailing: BloodLinkStatusPill.warning(context, 'URGENT'),
            ),
            const SizedBox(height: 6),
            Text(
              isAm
                  ? 'ግላዊነት ቅድሚያ፡ patient_ref_code ብቻ ይታያል።'
                  : 'Privacy-first: patient_ref_code only (no patient names).',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }
}

class NotificationsListView extends StatelessWidget {
  final bool isAm;
  final List<MobileNotificationItem> items;
  final VoidCallback onMarkAllRead;

  const NotificationsListView({
    super.key,
    required this.isAm,
    required this.items,
    required this.onMarkAllRead,
  });

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              isAm ? 'ማሳወቂያዎች' : 'Notifications',
              style: Theme.of(context)
                  .textTheme
                  .titleLarge
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            TextButton(
              onPressed: onMarkAllRead,
              child: Text(isAm ? 'ሁሉንም አንብብ' : 'Mark all read'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        ...items.map(
          (n) => Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Card(
              child: ListTile(
                leading: CircleAvatar(
                  backgroundColor: n.isRead
                      ? Theme.of(context).colorScheme.surfaceContainerHighest
                      : Theme.of(context).colorScheme.primaryContainer,
                  child: Icon(
                    n.isRead
                        ? Icons.notifications_none
                        : Icons.notifications_active,
                    color: n.isRead
                        ? Theme.of(context).textTheme.bodySmall?.color
                        : Theme.of(context).colorScheme.primary,
                    size: 20,
                  ),
                ),
                title: Text(
                  isAm ? n.titleAm : n.titleEn,
                  style: TextStyle(
                      fontWeight: n.isRead ? FontWeight.w500 : FontWeight.w800),
                ),
                subtitle: Text(isAm ? n.bodyAm : n.bodyEn),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class ProfileAndAuthView extends StatefulWidget {
  final bool isAm;
  final AppRole role;
  final bool showEthiopianDate;
  final bool isDark;
  final ThemeMode themeMode;
  final BloodLinkApiClient apiClient;
  final ValueChanged<AppRole> onRoleChange;
  final VoidCallback onToggleLocale;
  final VoidCallback onToggleCalendar;
  final VoidCallback onToggleTheme;
  final ValueChanged<ThemeMode>? onThemeModeChange;

  const ProfileAndAuthView({
    super.key,
    required this.isAm,
    required this.role,
    required this.showEthiopianDate,
    required this.isDark,
    this.themeMode = ThemeMode.light,
    required this.apiClient,
    required this.onRoleChange,
    required this.onToggleLocale,
    required this.onToggleCalendar,
    required this.onToggleTheme,
    this.onThemeModeChange,
  });

  @override
  State<ProfileAndAuthView> createState() => _ProfileAndAuthViewState();
}

class _ProfileAndAuthViewState extends State<ProfileAndAuthView> {
  final _idCtrl = TextEditingController(text: 'donor@bloodlink.et');
  final _pwCtrl = TextEditingController();
  bool _useOtp = false;
  bool _obscurePassword = true;
  bool _busy = false;
  String? _statusMsg;

  Future<void> _signIn() async {
    setState(() {
      _busy = true;
      _statusMsg = null;
    });
    try {
      if (_useOtp) {
        final req = await widget.apiClient.requestOtp(_idCtrl.text.trim());
        final code = req['devOtp']?.toString();
        _statusMsg = code != null
            ? 'Mock SMS OTP: $code'
            : (widget.isAm ? 'OTP ተልኳል።' : 'OTP sent.');
      } else {
        final res = await widget.apiClient
            .loginWithPassword(_idCtrl.text.trim(), _pwCtrl.text);
        final user = res['user'] as Map<String, dynamic>?;
        _statusMsg =
            'Signed in: ${user?['fullName'] ?? 'User'} (${user?['role'] ?? ''})';
      }
    } catch (err) {
      _statusMsg = err.toString().replaceFirst('Exception: ', '');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _idCtrl.dispose();
    _pwCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isAm = widget.isAm;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 26,
                  backgroundColor:
                      Theme.of(context).colorScheme.primaryContainer,
                  child: Text(
                    'AB',
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.primary,
                      fontWeight: FontWeight.w900,
                      fontSize: 16,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Abebe Bikila',
                        style: TextStyle(
                            fontWeight: FontWeight.w800, fontSize: 16),
                      ),
                      Text(
                        'BL-ET-0001 • O-',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                BloodLinkStatusPill.success(
                  context,
                  isAm ? 'ብቁ' : 'ELIGIBLE',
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
                  isAm ? 'የሚና እይታ (Role View)' : 'Active Role View',
                  style: Theme.of(context)
                      .textTheme
                      .titleSmall
                      ?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  children: AppRole.values.map((r) {
                    return ChoiceChip(
                      label: Text(r.name),
                      selected: widget.role == r,
                      onSelected: (_) => widget.onRoleChange(r),
                    );
                  }).toList(),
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
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        isAm ? 'መግቢያ (Backend API)' : 'Sign In (Backend API)',
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context)
                            .textTheme
                            .titleMedium
                            ?.copyWith(fontWeight: FontWeight.w800),
                      ),
                    ),
                    TextButton(
                      onPressed: () => setState(() => _useOtp = !_useOtp),
                      child: Text(_useOtp ? 'Password' : 'SMS OTP'),
                    ),
                  ],
                ),
                TextField(
                  controller: _idCtrl,
                  decoration: InputDecoration(
                    labelText: _useOtp
                        ? (isAm ? 'ስልክ ቁጥር (+2519...)' : 'Phone (+2519...)')
                        : (isAm ? 'ኢሜይል ወይም ስልክ' : 'Email or Phone'),
                  ),
                ),
                if (!_useOtp) ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: _pwCtrl,
                    obscureText: _obscurePassword,
                    decoration: InputDecoration(
                      labelText: isAm ? 'የይለፍ ቃል' : 'Password',
                      suffixIcon: IconButton(
                        tooltip: _obscurePassword
                            ? (isAm ? 'የይለፍ ቃል አሳይ' : 'Show password')
                            : (isAm ? 'የይለፍ ቃል ደብቅ' : 'Hide password'),
                        onPressed: () => setState(
                            () => _obscurePassword = !_obscurePassword),
                        icon: Icon(_obscurePassword
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined),
                      ),
                    ),
                  ),
                ],
                if (_statusMsg != null) ...[
                  const SizedBox(height: 8),
                  Text(_statusMsg!,
                      style: const TextStyle(
                          color: AppTheme.primaryRed, fontSize: 12)),
                ],
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: _busy ? null : _signIn,
                  child: Text(_busy
                      ? '…'
                      : (_useOtp
                          ? (isAm ? 'OTP ላክ' : 'Send OTP')
                          : (isAm ? 'ግባ' : 'Sign In'))),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Column(
            children: [
              if (widget.onThemeModeChange != null)
                ThemeModeSelector(
                  mode: widget.themeMode,
                  isAm: isAm,
                  onChanged: widget.onThemeModeChange!,
                ),
              SwitchListTile(
                value: widget.isDark,
                onChanged: (_) => widget.onToggleTheme(),
                secondary: const Icon(Icons.dark_mode_outlined),
                title: Text(isAm ? 'ጨለማ ገጽታ (Dark Mode)' : 'Dark Mode'),
              ),
              SwitchListTile(
                value: widget.showEthiopianDate,
                onChanged: (_) => widget.onToggleCalendar(),
                secondary: const Icon(Icons.calendar_month_outlined),
                title: Text(isAm ? 'የኢትዮጵያ ቀን መቁጠሪያ' : 'Ethiopian Calendar'),
              ),
              ListTile(
                leading: const Icon(Icons.translate),
                title: Text(isAm ? 'ቋንቋ፡ አማርኛ' : 'Language: English'),
                trailing: const Icon(Icons.swap_horiz),
                onTap: widget.onToggleLocale,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: ListTile(
            leading: const Icon(Icons.privacy_tip_outlined,
                color: AppTheme.primaryRed),
            title: Text(isAm
                ? 'PDPP መብቶች (አዋጅ 1321/2024)'
                : 'PDPP Rights (Proc. 1321/2024)'),
            subtitle: Text(
              isAm
                  ? 'መረጃ ማውጣት (JSON) እና መለያ መሰረዝ (Anonymization)'
                  : 'Data export (JSON) & erasure via anonymization',
            ),
          ),
        ),
      ],
    );
  }
}
