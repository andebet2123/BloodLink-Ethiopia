import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'core/api_client.dart';
import 'core/google_auth_service.dart';
import 'core/app_theme.dart';
import 'core/background_sync_service.dart';
import 'core/ethiopian_calendar.dart';
import 'core/local_db.dart';
import 'core/offline_sync_queue.dart';
import 'core/ui_components.dart';
import 'features/donor_card_view.dart';
import 'features/donor_tools_page.dart';
import 'features/public_pages.dart';
import 'features/role_views.dart';

void main() {
  runApp(const BloodLinkApp());
}

enum _AppView {
  home,
  qrCard,
  appointments,
  info,
  about,
  contact,
  login,
  register,
  notifications,
  profile,
  tools,
}

class BloodLinkApp extends StatefulWidget {
  const BloodLinkApp({super.key});

  @override
  State<BloodLinkApp> createState() => _BloodLinkAppState();
}

class _BloodLinkAppState extends State<BloodLinkApp>
    with WidgetsBindingObserver {
  static const String _themePrefKey = 'bloodlink_theme_mode';
  Locale _locale = const Locale('am');
  ThemeMode _themeMode = ThemeMode.light;
  bool _showEthiopianDate = true;
  AppRole _role = AppRole.donor;
  _AppView _view = _AppView.home;
  DonorToolsSection _toolsSection = DonorToolsSection.quiz;
  String _selectedBloodGroup = 'O-';

  final OfflineSyncQueue _queue = OfflineSyncQueue();
  final BloodLinkApiClient _apiClient = BloodLinkApiClient();
  final LocalBloodLinkDb _localDb = LocalBloodLinkDb();
  late final BackgroundSyncService _syncService;
  List<LocalAppointment> _localAppointments = const [];
  String? _syncStatusMsg;

  List<MobileNotificationItem> _notifications = const [
    MobileNotificationItem(
      id: 'n1',
      titleEn: 'Urgent O- Blood Need Nearby',
      titleAm: 'አስቸኳይ የO- ደም ጥሪ',
      bodyEn:
          'Regional blood bank needs O- RBC units. Open Donate tab to respond.',
      bodyAm: 'በክልል የደም ባንክ አስቸኳይ የO- ደም ፍላጎት አለ።',
    ),
    MobileNotificationItem(
      id: 'n2',
      titleEn: 'Milestone Badge Unlocked!',
      titleAm: 'አዲስ ባጅ አግኝተዋል!',
      bodyEn:
          'Congratulations on 10 verified donations. Your PDF certificate is ready.',
      bodyAm: 'ለ10 የተረጋገጡ ልገሳዎች እንኳን ደስ አለዎት። ሰርተፊኬትዎ ዝግጁ ነው።',
      isRead: true,
    ),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _syncService = BackgroundSyncService(
      queue: _queue,
      sendAction: _apiClient.syncQueuedAction,
      isAuthenticated: () => _apiClient.isAuthenticated,
    );
    _syncService.start();
    _loadThemePreference();
    _loadLocalAppointments();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _syncService.dispose();
    _localDb.close();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _syncService.onAppResumed();
    }
  }

  Future<void> _loadLocalAppointments() async {
    try {
      final list = await _localDb.getAppointments();
      if (mounted) setState(() => _localAppointments = list);
    } catch (_) {
      // Ignore in headless widget tests without sqflite platform channel.
    }
  }

  Future<void> _loadThemePreference() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = prefs.getString(_themePrefKey);
      if (!mounted || saved == null) return;
      setState(() {
        _themeMode = switch (saved) {
          'dark' => ThemeMode.dark,
          'system' => ThemeMode.system,
          _ => ThemeMode.light,
        };
      });
    } catch (_) {
      // Keep default theme cleanly if SharedPreferences is unavailable.
    }
  }

  Future<void> _setThemeMode(ThemeMode mode) async {
    setState(() => _themeMode = mode);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_themePrefKey, mode.name);
    } catch (_) {
      // Ignore storage error in non-persistent environments.
    }
  }

  int get _unreadCount => _notifications.where((n) => !n.isRead).length;

  int get _bottomNavIndex => switch (_view) {
        _AppView.home => 0,
        _AppView.qrCard => 1,
        _AppView.appointments => 2,
        _ => 3,
      };

  void _openView(_AppView next) {
    setState(() => _view = next);
  }

  void _openFromDrawer(BuildContext drawerContext, _AppView next) {
    Navigator.of(drawerContext).pop();
    _openView(next);
  }

  void _toggleLocale() {
    setState(() {
      _locale = _locale.languageCode == 'am'
          ? const Locale('en')
          : const Locale('am');
    });
  }

  void _toggleTheme() {
    final next =
        _themeMode == ThemeMode.light ? ThemeMode.dark : ThemeMode.light;
    _setThemeMode(next);
  }

  void _markAllRead() {
    setState(() {
      _notifications =
          _notifications.map((n) => n.copyWith(isRead: true)).toList();
    });
  }

  void _logout() {
    BloodLinkGoogleAuthService().signOut();
    _apiClient.clearSession();
    setState(() => _view = _AppView.home);
  }

  void _bookOffline() {
    final now = DateTime.now().toUtc();
    final key = 'mob-appt-${now.millisecondsSinceEpoch}';
    _queue.enqueue(
      QueuedAction(
        id: key,
        method: 'POST',
        path: '/appointments',
        body: {'driveId': '30000000-0000-4000-8000-000000000001'},
        idempotencyKey: key,
        createdAtUtc: now,
      ),
    );
    _syncService.refreshCount();
    final local = LocalAppointment(
      id: key,
      driveTitle: _locale.languageCode == 'am'
          ? 'የዩኒቨርሲቲ ግቢ የደም ልገሳ ዘመቻ'
          : 'University Campus Blood Drive',
      venue: _locale.languageCode == 'am'
          ? 'የማህበረሰብ ድንኳን (ዲሞ)'
          : 'Community Outreach (Demo)',
      scheduledAtUtc: now.toIso8601String(),
    );
    _localDb
        .insertAppointment(local)
        .then((_) => _loadLocalAppointments())
        .catchError((_) {});
    setState(() {
      _localAppointments = [local, ..._localAppointments];
    });
  }

  Future<void> _toggleLocalAppointmentStatus(LocalAppointment appt) async {
    final next = appt.status == 'BOOKED' ? 'CONFIRMED' : 'BOOKED';
    try {
      await _localDb.updateAppointmentStatus(appt.id, next);
    } catch (_) {
      // Keep UI responsive in headless tests without platform DB.
    }
    setState(() {
      _localAppointments = _localAppointments
          .map((a) => a.id == appt.id
              ? LocalAppointment(
                  id: a.id,
                  driveTitle: a.driveTitle,
                  venue: a.venue,
                  scheduledAtUtc: a.scheduledAtUtc,
                  status: next,
                  synced: a.synced,
                  notes: a.notes,
                )
              : a)
          .toList();
    });
  }

  Future<void> _deleteLocalAppointment(String id) async {
    try {
      await _localDb.deleteAppointment(id);
    } catch (_) {
      // Keep UI responsive in headless tests without platform DB.
    }
    setState(() {
      _localAppointments = _localAppointments.where((a) => a.id != id).toList();
    });
  }

  Future<void> _flushQueue() async {
    if (_queue.length == 0) {
      setState(() => _syncStatusMsg = _locale.languageCode == 'am'
          ? 'ሁሉም መረጃዎች ተመሳስለዋል።'
          : 'All records are already synced.');
      return;
    }
    if (!_apiClient.isAuthenticated) {
      setState(() {
        _syncStatusMsg = _locale.languageCode == 'am'
            ? '${_queue.length} ተግባር(ራት) ተጠብቀዋል — ለመላክ መጀመሪያ ይግቡ።'
            : '${_queue.length} record(s) kept safely offline — sign in to sync.';
      });
      return;
    }
    final synced = await _queue.flush(_apiClient.syncQueuedAction);
    setState(() {
      _syncStatusMsg = _locale.languageCode == 'am'
          ? '$synced ተግባር(ራት) ተመሳስለዋል፤ ${_queue.length} ቀርተዋል።'
          : 'Synced $synced action(s); ${_queue.length} remaining.';
    });
  }

  @override
  Widget build(BuildContext context) {
    final isAm = _locale.languageCode == 'am';
    final isDark = _themeMode == ThemeMode.dark ||
        (_themeMode == ThemeMode.system &&
            MediaQuery.maybePlatformBrightnessOf(context) == Brightness.dark);
    final isAuth = _apiClient.isAuthenticated;
    final userName = (_apiClient.currentUser?['fullName'] as String?) ??
        (isAm ? 'እንግዳ' : 'Guest');
    final userInitial = userName.isNotEmpty ? userName[0].toUpperCase() : 'B';

    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: isAm ? 'ብለድሊንክ ኢትዮጵያ' : 'BloodLink Ethiopia',
      locale: _locale,
      themeMode: _themeMode,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      supportedLocales: const [Locale('am'), Locale('en')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: _ResponsivePhoneFrame(
        child: Scaffold(
          appBar: AppBar(
            titleSpacing: 4,
            bottom: PreferredSize(
              preferredSize: const Size.fromHeight(1),
              child: Container(
                height: 1,
                color: isDark ? AppTheme.darkBorder : AppTheme.lightBorder,
              ),
            ),
            title: Row(
              children: [
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    gradient: const LinearGradient(
                      colors: [AppTheme.darkRed, AppTheme.primaryRed],
                    ),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(Icons.water_drop,
                      color: Colors.white, size: 18),
                ),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    isAm ? 'ብለድሊንክ ኢትዮጵያ' : 'BloodLink Ethiopia',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 16,
                      color: isDark ? Colors.white : AppTheme.navy,
                    ),
                  ),
                ),
              ],
            ),
            actions: [
              TextButton(
                style: TextButton.styleFrom(
                  foregroundColor: isDark ? Colors.white : AppTheme.navy,
                  minimumSize: const Size(40, 40),
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                ),
                onPressed: _toggleLocale,
                child: Text(isAm ? 'EN' : 'አማ',
                    style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
              IconButton(
                tooltip: isAm ? 'ገጽታ ቀይር' : 'Toggle theme',
                onPressed: _toggleTheme,
                icon: Icon(isDark
                    ? Icons.light_mode_outlined
                    : Icons.dark_mode_outlined),
              ),
              PopupMenuButton<String>(
                tooltip: isAuth
                    ? (isAm ? 'መለያ' : 'Account')
                    : (isAm ? 'ግባ / ተመዝገብ' : 'Login / Register'),
                onSelected: (value) {
                  switch (value) {
                    case 'login':
                      _openView(_AppView.login);
                      break;
                    case 'register':
                      _openView(_AppView.register);
                      break;
                    case 'profile':
                      _openView(_AppView.profile);
                      break;
                    case 'logout':
                      _logout();
                      break;
                  }
                },
                itemBuilder: (ctx) => isAuth
                    ? [
                        PopupMenuItem(
                          value: 'profile',
                          child: Row(
                            children: [
                              const Icon(Icons.person_outline, size: 18),
                              const SizedBox(width: 8),
                              Text(isAm ? 'መገለጫ' : 'Profile'),
                            ],
                          ),
                        ),
                        PopupMenuItem(
                          value: 'logout',
                          child: Row(
                            children: [
                              const Icon(Icons.logout, size: 18),
                              const SizedBox(width: 8),
                              Text(isAm ? 'ውጣ' : 'Logout'),
                            ],
                          ),
                        ),
                      ]
                    : [
                        PopupMenuItem(
                          value: 'login',
                          child: Row(
                            children: [
                              const Icon(Icons.login, size: 18),
                              const SizedBox(width: 8),
                              Text(isAm ? 'ግባ (Login)' : 'Login'),
                            ],
                          ),
                        ),
                        PopupMenuItem(
                          value: 'register',
                          child: Row(
                            children: [
                              const Icon(Icons.person_add_outlined, size: 18),
                              const SizedBox(width: 8),
                              Text(isAm ? 'ተመዝገብ (Register)' : 'Register'),
                            ],
                          ),
                        ),
                      ],
                child: Padding(
                  padding: const EdgeInsets.only(right: 10, left: 4),
                  child: isAuth
                      ? CircleAvatar(
                          radius: 15,
                          backgroundColor: AppTheme.primaryRed,
                          child: Text(
                            userInitial,
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        )
                      : const Icon(Icons.account_circle_outlined, size: 24),
                ),
              ),
            ],
          ),
          drawer: Builder(
            builder: (drawerCtx) => _BloodLinkDrawer(
              isAm: isAm,
              isAuthenticated: isAuth,
              userName: userName,
              unreadCount: _unreadCount,
              currentView: _view,
              onSelect: (v) => _openFromDrawer(drawerCtx, v),
              onLogout: () {
                Navigator.of(drawerCtx).pop();
                _logout();
              },
            ),
          ),
          body: _buildBody(isAm, isDark),
          bottomNavigationBar: _FloatingPillNavBar(
            selectedIndex: _bottomNavIndex,
            unreadCount: _unreadCount,
            isAm: isAm,
            onSelect: (idx) {
              _openView(switch (idx) {
                0 => _AppView.home,
                1 => _AppView.qrCard,
                2 => _AppView.appointments,
                _ => _AppView.info,
              });
            },
          ),
        ),
      ),
    );
  }

  Widget _buildBody(bool isAm, bool isDark) {
    final ecNow = EthiopianDate.fromGregorian(DateTime.now().toUtc());
    final dateBadge = _showEthiopianDate
        ? (isAm ? ecNow.formatAm() : ecNow.formatEn())
        : DateTime.now().toUtc().toIso8601String().split('T').first;

    switch (_view) {
      case _AppView.appointments:
        return DonateAppointmentsView(
          isAm: isAm,
          showEthiopianDate: _showEthiopianDate,
          queue: _queue,
          onBookOffline: _bookOffline,
          syncService: _syncService,
          localAppointments: _localAppointments,
          onToggleAppointmentStatus: _toggleLocalAppointmentStatus,
          onDeleteAppointment: _deleteLocalAppointment,
        );
      case _AppView.qrCard:
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            HeroDonorIdCard(
              isAm: isAm,
              showEthiopianDate: _showEthiopianDate,
            ),
            const SizedBox(height: 14),
            NextEligibleCountdownCard(
                isAm: isAm, showEthiopianDate: _showEthiopianDate),
            const SizedBox(height: 12),
            MilestoneBadgesCard(isAm: isAm),
          ],
        );
      case _AppView.tools:
        return DonorToolsPage(
          key: ValueKey(_toolsSection),
          isAm: isAm,
          showEthiopianDate: _showEthiopianDate,
          initialSection: _toolsSection,
        );
      case _AppView.info:
        return InfoMoreHubPage(
          isAm: isAm,
          unreadCount: _unreadCount,
          isAuthenticated: _apiClient.isAuthenticated,
          onOpenTools: () {
            _toolsSection = DonorToolsSection.quiz;
            _openView(_AppView.tools);
          },
          onOpenAbout: () => _openView(_AppView.about),
          onOpenContact: () => _openView(_AppView.contact),
          onOpenNotifications: () => _openView(_AppView.notifications),
          onOpenProfile: () => _openView(_AppView.profile),
          onOpenLogin: () => _openView(_AppView.login),
          onOpenRegister: () => _openView(_AppView.register),
          onLogout: _logout,
        );
      case _AppView.about:
        return AboutUsPage(
          isAm: isAm,
          onRegisterTap: () => _openView(_AppView.register),
        );
      case _AppView.contact:
        return ContactUsPage(isAm: isAm, apiClient: _apiClient);
      case _AppView.login:
        return LoginPage(
          isAm: isAm,
          apiClient: _apiClient,
          onAuthSuccess: () => _openView(_AppView.home),
          onGoToRegister: () => _openView(_AppView.register),
        );
      case _AppView.register:
        return RegisterPage(
          isAm: isAm,
          apiClient: _apiClient,
          onAuthSuccess: () => _openView(_AppView.home),
          onGoToLogin: () => _openView(_AppView.login),
        );
      case _AppView.notifications:
        return NotificationsListView(
          isAm: isAm,
          items: _notifications,
          onMarkAllRead: _markAllRead,
        );
      case _AppView.profile:
        return ProfileAndAuthView(
          isAm: isAm,
          role: _role,
          showEthiopianDate: _showEthiopianDate,
          isDark: isDark,
          themeMode: _themeMode,
          apiClient: _apiClient,
          onRoleChange: (r) => setState(() => _role = r),
          onToggleLocale: _toggleLocale,
          onToggleCalendar: () =>
              setState(() => _showEthiopianDate = !_showEthiopianDate),
          onToggleTheme: _toggleTheme,
          onThemeModeChange: _setThemeMode,
        );
      case _AppView.home:
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_syncStatusMsg != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Card(
                  color: Theme.of(context).colorScheme.surfaceContainerHighest,
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      _syncStatusMsg!,
                      style: TextStyle(
                        color: Theme.of(context).colorScheme.secondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ),
            if (_queue.length > 0)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: BloodLinkStatusPill.warning(
                  context,
                  isAm
                      ? '${_queue.length} ተግባራት ከመስመር ውጭ ተይዘዋል — ኔትወርክ ሲገኝ ይላካሉ።'
                      : '${_queue.length} action(s) queued offline — will sync automatically.',
                ),
              ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Flexible(
                  child: Text(
                    dateBadge,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context)
                        .textTheme
                        .bodySmall
                        ?.copyWith(fontWeight: FontWeight.w600),
                  ),
                ),
                const SizedBox(width: 8),
                Chip(
                  label: Text(_role.name,
                      style: const TextStyle(
                          fontSize: 10, fontWeight: FontWeight.w700)),
                ),
              ],
            ),
            const SizedBox(height: 10),
            if (_role == AppRole.donor) ...[
              _EthiopianHeroPhotoCard(
                isAm: isAm,
                isAuthenticated: _apiClient.isAuthenticated,
                onBookTap: () => _openView(_AppView.appointments),
                onLoginTap: () => _openView(_AppView.login),
                onRegisterTap: () => _openView(_AppView.register),
              ),
              const SizedBox(height: 14),
              _WhyDonateImportanceCard(isAm: isAm),
              const SizedBox(height: 12),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      ActionChip(
                        avatar: const Icon(Icons.fact_check_outlined, size: 16),
                        label: Text(isAm ? 'ብቁነት መፈተሻ' : 'Eligibility Quiz'),
                        onPressed: () {
                          _toolsSection = DonorToolsSection.quiz;
                          _openView(_AppView.tools);
                        },
                      ),
                      ActionChip(
                        avatar: const Icon(Icons.water_drop_outlined, size: 16),
                        label: Text(isAm ? 'ተስማሚነት' : 'Compatibility'),
                        onPressed: () {
                          _toolsSection = DonorToolsSection.compatibility;
                          _openView(_AppView.tools);
                        },
                      ),
                      ActionChip(
                        avatar:
                            const Icon(Icons.location_on_outlined, size: 16),
                        label: Text(isAm ? 'ደም ባንኮች' : 'Blood Banks'),
                        onPressed: () {
                          _toolsSection = DonorToolsSection.bloodBanks;
                          _openView(_AppView.tools);
                        },
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              HeroDonorIdCard(
                isAm: isAm,
                showEthiopianDate: _showEthiopianDate,
                compact: true,
              ),
              const SizedBox(height: 16),
              BloodGroupPillStrip(
                isAm: isAm,
                selectedBloodType: _selectedBloodGroup,
                onSelected: (bt) => setState(() => _selectedBloodGroup = bt),
              ),
              const SizedBox(height: 16),
              QuickActivityGrid(
                isAm: isAm,
                onDonateTap: () => _openView(_AppView.appointments),
                onQrTap: () => _openView(_AppView.qrCard),
                onAlertsTap: () => _openView(_AppView.notifications),
                onProfileTap: () => _openView(_AppView.profile),
              ),
              const SizedBox(height: 14),
              NextEligibleCountdownCard(
                  isAm: isAm, showEthiopianDate: _showEthiopianDate),
              const SizedBox(height: 12),
              _DonationHistoryPreviewCard(
                  isAm: isAm, showEthiopianDate: _showEthiopianDate),
              const SizedBox(height: 12),
              _EthiopianCommunityBanner(
                isAm: isAm,
                assetPath: 'assets/images/awareness-counseling.webp',
                titleAm: 'የደም ልገሳ ግንዛቤ እና ምክር',
                titleEn: 'Donation Awareness & Guidance',
                subtitleAm: 'የTTI ምርመራ ውጤቶች ሁልጊዜ በግልና በሚስጥር ይያዛሉ።',
                subtitleEn:
                    'Screening results remain strictly private and confidential.',
                onTap: () => _openView(_AppView.about),
              ),
              const SizedBox(height: 12),
              MilestoneBadgesCard(isAm: isAm),
            ] else if (_role == AppRole.hospitalStaff) ...[
              HospitalStaffView(isAm: isAm),
            ] else ...[
              BloodBankStaffView(
                  isAm: isAm, queue: _queue, onFlushQueue: _flushQueue),
            ],
          ],
        );
    }
  }
}

/// Branded Navigation Drawer (Hamburger Menu) with Home, Donate, QR, About, Contact, Auth.
class _BloodLinkDrawer extends StatelessWidget {
  final bool isAm;
  final bool isAuthenticated;
  final String userName;
  final int unreadCount;
  final _AppView currentView;
  final ValueChanged<_AppView> onSelect;
  final VoidCallback onLogout;

  const _BloodLinkDrawer({
    required this.isAm,
    required this.isAuthenticated,
    required this.userName,
    required this.unreadCount,
    required this.currentView,
    required this.onSelect,
    required this.onLogout,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Drawer(
      child: ListView(
        padding: EdgeInsets.zero,
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(20, 48, 20, 20),
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [AppTheme.darkRed, AppTheme.primaryRed],
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                CircleAvatar(
                  radius: 26,
                  backgroundColor: Colors.white,
                  child: Icon(
                    isAuthenticated ? Icons.person : Icons.water_drop,
                    color: AppTheme.primaryRed,
                    size: 28,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  userName,
                  style: theme.textTheme.titleMedium?.copyWith(
                    color: Colors.white,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                Text(
                  isAuthenticated
                      ? (isAm ? 'የተረጋገጠ መለያ' : 'Signed-in Account')
                      : (isAm ? 'በፈቃደኝነት ሕይወት ያድኑ' : 'Voluntary Donor Network'),
                  style: theme.textTheme.bodySmall
                      ?.copyWith(color: Colors.white70),
                ),
              ],
            ),
          ),
          _drawerTile(
            context,
            icon: Icons.home_outlined,
            label: isAm ? 'መነሻ (Home)' : 'Home',
            view: _AppView.home,
          ),
          _drawerTile(
            context,
            icon: Icons.event_available_outlined,
            label: isAm ? 'ደም ልገሳ / ቀጠሮዎች' : 'Donate / Appointments',
            view: _AppView.appointments,
          ),
          _drawerTile(
            context,
            icon: Icons.qr_code_2_outlined,
            label: isAm ? 'QR ካርድ' : 'QR Card',
            view: _AppView.qrCard,
          ),
          _drawerTile(
            context,
            icon: Icons.fact_check_outlined,
            label: isAm ? 'የለጋሽ መሣሪያዎች (Quiz & ባንኮች)' : 'Donor Tools',
            view: _AppView.tools,
          ),
          _drawerTile(
            context,
            icon: Icons.info_outline,
            label: isAm ? 'ስለ እኛ (About Us)' : 'About Us',
            view: _AppView.about,
          ),
          _drawerTile(
            context,
            icon: Icons.contact_support_outlined,
            label: isAm ? 'ያግኙን (Contact Us)' : 'Contact Us',
            view: _AppView.contact,
          ),
          ListTile(
            leading: const Icon(Icons.notifications_outlined),
            title: Text(isAm ? 'ማሳወቂያዎች' : 'Notifications'),
            selected: currentView == _AppView.notifications,
            trailing: unreadCount > 0
                ? BloodLinkStatusPill.critical(context, '$unreadCount')
                : null,
            onTap: () => onSelect(_AppView.notifications),
          ),
          _drawerTile(
            context,
            icon: Icons.settings_outlined,
            label: isAm ? 'መገለጫ እና ቅንብሮች' : 'Profile & Settings',
            view: _AppView.profile,
          ),
          const Divider(),
          if (isAuthenticated)
            ListTile(
              leading: const Icon(Icons.logout),
              title: Text(isAm ? 'ውጣ (Logout)' : 'Logout'),
              onTap: onLogout,
            )
          else ...[
            _drawerTile(
              context,
              icon: Icons.login,
              label: isAm ? 'ግባ (Login)' : 'Login',
              view: _AppView.login,
            ),
            _drawerTile(
              context,
              icon: Icons.person_add_outlined,
              label: isAm ? 'ተመዝገብ (Register)' : 'Register',
              view: _AppView.register,
            ),
          ],
        ],
      ),
    );
  }

  Widget _drawerTile(
    BuildContext context, {
    required IconData icon,
    required String label,
    required _AppView view,
  }) {
    final selected = currentView == view;
    return ListTile(
      leading: Icon(icon,
          color: selected ? Theme.of(context).colorScheme.primary : null),
      title: Text(
        label,
        style:
            TextStyle(fontWeight: selected ? FontWeight.w800 : FontWeight.w500),
      ),
      selected: selected,
      onTap: () => onSelect(view),
    );
  }
}

/// Floating deep-crimson rounded pill navigation bar: Home, QR Card, Appointments, Info.
class _FloatingPillNavBar extends StatelessWidget {
  final int selectedIndex;
  final int unreadCount;
  final bool isAm;
  final ValueChanged<int> onSelect;

  const _FloatingPillNavBar({
    required this.selectedIndex,
    required this.unreadCount,
    required this.isAm,
    required this.onSelect,
  });

  @override
  Widget build(BuildContext context) {
    final items = [
      (
        icon: Icons.home_outlined,
        activeIcon: Icons.home,
        label: isAm ? 'መነሻ' : 'Home'
      ),
      (
        icon: Icons.qr_code_2_outlined,
        activeIcon: Icons.qr_code_2,
        label: isAm ? 'QR ካርድ' : 'QR Card'
      ),
      (
        icon: Icons.event_available_outlined,
        activeIcon: Icons.event_available,
        label: isAm ? 'ቀጠሮዎች' : 'Appointments'
      ),
      (
        icon: Icons.menu_open_outlined,
        activeIcon: Icons.menu_open,
        label: isAm ? 'መረጃ' : 'Info'
      ),
    ];

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 10),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 7),
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [AppTheme.darkRed, AppTheme.primaryRed],
            ),
            borderRadius: BorderRadius.circular(30),
            boxShadow: [
              BoxShadow(
                color: AppTheme.darkRed.withValues(alpha: 0.34),
                blurRadius: 16,
                offset: const Offset(0, 6),
              ),
            ],
          ),
          child: Row(
            children: List.generate(items.length, (idx) {
              final item = items[idx];
              final selected = idx == selectedIndex;
              final iconWidget = idx == 3 && unreadCount > 0
                  ? Badge(
                      backgroundColor: Colors.amber,
                      label: Text('$unreadCount',
                          style: const TextStyle(
                              color: Colors.black, fontSize: 9)),
                      child: Icon(
                        selected ? item.activeIcon : item.icon,
                        size: 20,
                        color: selected ? AppTheme.primaryRed : Colors.white,
                      ),
                    )
                  : Icon(
                      selected ? item.activeIcon : item.icon,
                      size: 20,
                      color: selected ? AppTheme.primaryRed : Colors.white,
                    );

              return Expanded(
                child: InkWell(
                  borderRadius: BorderRadius.circular(22),
                  onTap: () => onSelect(idx),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 200),
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    padding:
                        const EdgeInsets.symmetric(horizontal: 4, vertical: 7),
                    decoration: BoxDecoration(
                      color: selected ? Colors.white : Colors.transparent,
                      borderRadius: BorderRadius.circular(22),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        iconWidget,
                        const SizedBox(height: 2),
                        Text(
                          item.label,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: selected
                                ? AppTheme.primaryRed
                                : Colors.white.withValues(alpha: 0.92),
                            fontWeight:
                                selected ? FontWeight.w800 : FontWeight.w600,
                            fontSize: 10.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),
          ),
        ),
      ),
    );
  }
}

/// Centers the app neatly at mobile width (480px) on desktop / web viewports.
class _ResponsivePhoneFrame extends StatelessWidget {
  final Widget child;
  const _ResponsivePhoneFrame({required this.child});

  @override
  Widget build(BuildContext context) {
    final bg = Theme.of(context).brightness == Brightness.dark
        ? const Color(0xFF020617)
        : const Color(0xFFE5E7EB);
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth <= AppTheme.maxContentWidth + 40) {
          return child;
        }
        return ColoredBox(
          color: bg,
          child: Center(
            child: ConstrainedBox(
              constraints:
                  const BoxConstraints(maxWidth: AppTheme.maxContentWidth),
              child: child,
            ),
          ),
        );
      },
    );
  }
}

/// Above-the-fold Ethiopian hero photography card for Donor Home.
class _EthiopianHeroPhotoCard extends StatelessWidget {
  final bool isAm;
  final bool isAuthenticated;
  final VoidCallback onBookTap;
  final VoidCallback onLoginTap;
  final VoidCallback onRegisterTap;

  const _EthiopianHeroPhotoCard({
    required this.isAm,
    required this.isAuthenticated,
    required this.onBookTap,
    required this.onLoginTap,
    required this.onRegisterTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: SizedBox(
        height: 204,
        child: Stack(
          fit: StackFit.expand,
          children: [
            Image.asset(
              'assets/images/hero-donor-nurse.webp',
              fit: BoxFit.cover,
              alignment: const Alignment(0, -0.3),
              semanticLabel: isAm
                  ? 'ኢትዮጵያዊት ነርስ እና ፈቃደኛ ደም ለጋሽ በብሩህ የጤና ማዕከል'
                  : 'Ethiopian nurse smiling beside a volunteer blood donor in a sunlit clinic',
              errorBuilder: (_, __, ___) => Container(color: AppTheme.navy),
            ),
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    const Color(0xFF10141D).withValues(alpha: 0.14),
                    const Color(0xFF10141D).withValues(alpha: 0.88),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: AppTheme.primaryRed,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      isAm ? 'ፈቃደኛ • ደህንነቱ የተጠበቀ' : 'VOLUNTARY • SAFE CARE',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.6,
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    isAm
                        ? 'ሕይወትን በደም ልገሳ እናገናኛለን'
                        : 'Connecting Lives Through Voluntary Donation',
                    style: theme.textTheme.titleMedium?.copyWith(
                      color: Colors.white,
                      fontWeight: FontWeight.w800,
                      height: 1.2,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      FilledButton.icon(
                        style: FilledButton.styleFrom(
                          backgroundColor: Colors.white,
                          foregroundColor: AppTheme.darkRed,
                          minimumSize: const Size(0, 36),
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                          textStyle: const TextStyle(
                              fontSize: 12, fontWeight: FontWeight.w800),
                        ),
                        onPressed: onBookTap,
                        icon: const Icon(Icons.favorite_outline, size: 15),
                        label: Text(isAm ? 'አሁን ይለግሱ' : 'Donate Now'),
                      ),
                      if (!isAuthenticated) ...[
                        OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: Colors.white70),
                            minimumSize: const Size(0, 36),
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                            textStyle: const TextStyle(
                                fontSize: 12, fontWeight: FontWeight.w700),
                          ),
                          onPressed: onLoginTap,
                          child: Text(isAm ? 'ግባ' : 'Login'),
                        ),
                        OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: Colors.white70),
                            minimumSize: const Size(0, 36),
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                            textStyle: const TextStyle(
                                fontSize: 12, fontWeight: FontWeight.w700),
                          ),
                          onPressed: onRegisterTap,
                          child: Text(isAm ? 'ተመዝገብ' : 'Register'),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Compact card explaining why voluntary blood donation matters.
class _WhyDonateImportanceCard extends StatelessWidget {
  final bool isAm;
  const _WhyDonateImportanceCard({required this.isAm});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final items = [
      (
        icon: Icons.favorite,
        text: isAm
            ? 'አንድ ልገሳ እስከ ሦስት ሕይወት ያድናል።'
            : 'One donation saves up to three lives.',
      ),
      (
        icon: Icons.volunteer_activism,
        text: isAm
            ? 'ሙሉ በሙሉ በፈቃደኝነትና ያለክፍያ።'
            : '100% voluntary, safe, and unpaid.',
      ),
      (
        icon: Icons.shield_outlined,
        text: isAm
            ? 'ግላዊነት የተጠበቀ እና የሕክምና ምርመራ ያለው።'
            : 'Privacy-first & clinically screened.',
      ),
    ];

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isAm ? 'የደም ልገሳ አስፈላጊነት' : 'Why Donate Blood?',
              style: theme.textTheme.titleSmall
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            ...items.map(
              (item) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  children: [
                    Icon(item.icon, size: 17, color: theme.colorScheme.primary),
                    const SizedBox(width: 8),
                    Expanded(
                        child:
                            Text(item.text, style: theme.textTheme.bodySmall)),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Compact recent donation history card shown on Donor Home.
class _DonationHistoryPreviewCard extends StatelessWidget {
  final bool isAm;
  final bool showEthiopianDate;

  const _DonationHistoryPreviewCard({
    required this.isAm,
    required this.showEthiopianDate,
  });

  @override
  Widget build(BuildContext context) {
    final d1 = EthiopianDate.fromGregorian(
        DateTime.now().toUtc().subtract(const Duration(days: 98)));
    final d1Text = showEthiopianDate
        ? (isAm ? d1.formatAm() : d1.formatEn())
        : DateTime.now()
            .toUtc()
            .subtract(const Duration(days: 98))
            .toIso8601String()
            .split('T')
            .first;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isAm ? 'የቅርብ ጊዜ የልገሳ ታሪክ' : 'Recent Donation History',
              style: Theme.of(context)
                  .textTheme
                  .titleMedium
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(
                    color: Theme.of(context).colorScheme.primaryContainer,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(Icons.water_drop,
                      color: Theme.of(context).colorScheme.primary),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isAm ? 'ሙሉ ደም ልገሳ (450ml)' : 'Whole Blood (450ml)',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      Text(d1Text,
                          style: Theme.of(context).textTheme.bodySmall),
                    ],
                  ),
                ),
                BloodLinkStatusPill.success(
                  context,
                  isAm ? 'ተረጋግጧል' : 'VERIFIED',
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// Editorial Ethiopian community photography banner with graceful fallback.
class _EthiopianCommunityBanner extends StatelessWidget {
  final bool isAm;
  final String assetPath;
  final String titleAm;
  final String titleEn;
  final String subtitleAm;
  final String subtitleEn;
  final VoidCallback onTap;

  const _EthiopianCommunityBanner({
    required this.isAm,
    required this.assetPath,
    required this.titleAm,
    required this.titleEn,
    required this.subtitleAm,
    required this.subtitleEn,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            AspectRatio(
              aspectRatio: 16 / 9,
              child: Image.asset(
                assetPath,
                fit: BoxFit.cover,
                semanticLabel: isAm ? titleAm : titleEn,
                errorBuilder: (_, __, ___) => Container(
                  color: theme.colorScheme.primaryContainer,
                  alignment: Alignment.center,
                  child: Icon(
                    Icons.volunteer_activism_outlined,
                    size: 38,
                    color: theme.colorScheme.primary,
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isAm ? titleAm : titleEn,
                    style: theme.textTheme.titleSmall
                        ?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    isAm ? subtitleAm : subtitleEn,
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}