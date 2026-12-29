import 'package:flutter/material.dart';
import '../core/api_client.dart';
import '../core/app_theme.dart';
import '../core/google_auth_service.dart';
import '../core/intent_launcher.dart';
import '../core/ui_components.dart';

/// Shared blood types list used in registration and donor forms.
const List<String> kBloodTypes = [
  'O-',
  'O+',
  'A-',
  'A+',
  'B-',
  'B+',
  'AB-',
  'AB+',
];

/// Full Login Screen (Email/Phone + Password or SMS OTP) connected to ApiClient.
class LoginPage extends StatefulWidget {
  final bool isAm;
  final BloodLinkApiClient apiClient;
  final BloodLinkGoogleAuthService? googleAuthService;
  final VoidCallback onAuthSuccess;
  final VoidCallback onGoToRegister;

  const LoginPage({
    super.key,
    required this.isAm,
    required this.apiClient,
    this.googleAuthService,
    required this.onAuthSuccess,
    required this.onGoToRegister,
  });

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _formKey = GlobalKey<FormState>();
  final _idCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  final _mfaCtrl = TextEditingController();
  late final BloodLinkGoogleAuthService _googleAuth =
      widget.googleAuthService ?? BloodLinkGoogleAuthService();
  bool _useOtp = false;
  bool _otpSent = false;
  bool _showMfa = false;
  bool _obscurePassword = true;
  bool _busy = false;
  bool _googleBusy = false;
  String? _statusMsg;
  bool _isError = false;

  @override
  void dispose() {
    _idCtrl.dispose();
    _passwordCtrl.dispose();
    _otpCtrl.dispose();
    _mfaCtrl.dispose();
    super.dispose();
  }

  Future<void> _signInWithGoogle({bool forceAccountPicker = false}) async {
    setState(() {
      _googleBusy = true;
      _statusMsg = null;
      _isError = false;
    });
    try {
      final idToken = await _googleAuth.requestIdToken(
        forceAccountPicker: forceAccountPicker,
        isAm: widget.isAm,
      );
      if (idToken == null) {
        // User cancelled cleanly; do not show an error banner.
        return;
      }
      await widget.apiClient.loginWithGoogle(
        idToken: idToken,
        role: 'DONOR',
        mfaCode: _mfaCtrl.text.trim().isNotEmpty ? _mfaCtrl.text.trim() : null,
        preferredLocale: widget.isAm ? 'am' : 'en',
      );
      await widget.apiClient.persistTokens();
      widget.onAuthSuccess();
    } catch (err) {
      final msg = err.toString().replaceFirst('Exception: ', '');
      setState(() {
        _isError = true;
        _statusMsg = msg;
        if (msg.toLowerCase().contains('mfa')) {
          _showMfa = true;
        }
      });
    } finally {
      if (mounted) setState(() => _googleBusy = false);
    }
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _busy = true;
      _statusMsg = null;
      _isError = false;
    });
    try {
      if (_useOtp && !_otpSent) {
        final res = await widget.apiClient.requestOtp(_idCtrl.text.trim());
        final devOtp = res['devOtp']?.toString();
        setState(() {
          _otpSent = true;
          _statusMsg = devOtp != null
              ? (widget.isAm
                  ? 'የሙከራ OTP ኮድ፡ $devOtp'
                  : 'Dev SMS OTP code: $devOtp')
              : (widget.isAm
                  ? 'OTP ኮድ ወደ ስልክዎ ተልኳል።'
                  : 'OTP sent to your phone.');
        });
      } else if (_useOtp) {
        await widget.apiClient
            .verifyOtp(_idCtrl.text.trim(), _otpCtrl.text.trim());
        await widget.apiClient.persistTokens();
        widget.onAuthSuccess();
      } else {
        await widget.apiClient
            .loginWithPassword(_idCtrl.text.trim(), _passwordCtrl.text);
        await widget.apiClient.persistTokens();
        widget.onAuthSuccess();
      }
    } catch (err) {
      setState(() {
        _isError = true;
        _statusMsg = err.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAm = widget.isAm;
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          clipBehavior: Clip.antiAlias,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 20, vertical: 22),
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
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.18),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: const Icon(Icons.lock_open_outlined,
                          color: Colors.white, size: 24),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      isAm ? 'እንኳን በደህና ተመለሱ' : 'Welcome Back',
                      style: theme.textTheme.titleLarge
                          ?.copyWith(color: Colors.white),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isAm
                          ? 'ወደ BloodLink Ethiopia መለያዎ ይግቡ'
                          : 'Sign in to access your donor card, bookings, and alerts.',
                      style: theme.textTheme.bodySmall
                          ?.copyWith(color: Colors.white70),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(20),
                child: Form(
                  key: _formKey,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SegmentedButton<bool>(
                        segments: [
                          ButtonSegment(
                            value: false,
                            icon: const Icon(Icons.password, size: 16),
                            label: Text(isAm ? 'ፓስዎርድ' : 'Password'),
                          ),
                          const ButtonSegment(
                            value: true,
                            icon: Icon(Icons.sms_outlined, size: 16),
                            label: Text('SMS OTP'),
                          ),
                        ],
                        selected: {_useOtp},
                        onSelectionChanged: (sel) => setState(() {
                          _useOtp = sel.first;
                          _otpSent = false;
                          _statusMsg = null;
                        }),
                      ),
                      const SizedBox(height: 16),
                      TextFormField(
                        controller: _idCtrl,
                        keyboardType: _useOtp
                            ? TextInputType.phone
                            : TextInputType.emailAddress,
                        decoration: InputDecoration(
                          labelText: _useOtp
                              ? (isAm
                                  ? 'ስልክ ቁጥር (+2519...)'
                                  : 'Phone Number (+2519...)')
                              : (isAm ? 'ኢሜይል ወይም ስልክ' : 'Email or Phone'),
                          prefixIcon: Icon(
                            _useOtp
                                ? Icons.phone_outlined
                                : Icons.person_outline,
                          ),
                        ),
                        validator: (val) {
                          final v = (val ?? '').trim();
                          if (v.isEmpty) {
                            return isAm
                                ? 'ይህ መስክ ያስፈልጋል።'
                                : 'This field is required.';
                          }
                          if (_useOtp && v.length < 9) {
                            return isAm
                                ? 'ትክክለኛ ስልክ ቁጥር ያስገቡ።'
                                : 'Enter a valid phone number.';
                          }
                          return null;
                        },
                      ),
                      if (!_useOtp) ...[
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _passwordCtrl,
                          obscureText: _obscurePassword,
                          decoration: InputDecoration(
                            labelText: isAm ? 'የይለፍ ቃል' : 'Password',
                            prefixIcon: const Icon(Icons.lock_outline),
                            suffixIcon: IconButton(
                              tooltip: _obscurePassword
                                  ? (isAm ? 'አሳይ' : 'Show password')
                                  : (isAm ? 'ደብቅ' : 'Hide password'),
                              onPressed: () => setState(
                                  () => _obscurePassword = !_obscurePassword),
                              icon: Icon(_obscurePassword
                                  ? Icons.visibility_outlined
                                  : Icons.visibility_off_outlined),
                            ),
                          ),
                          validator: (val) {
                            if ((val ?? '').length < 6) {
                              return isAm
                                  ? 'ቢያንስ 6 ፊደላት ያስገቡ።'
                                  : 'Enter at least 6 characters.';
                            }
                            return null;
                          },
                        ),
                      ],
                      if (_useOtp && _otpSent) ...[
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _otpCtrl,
                          keyboardType: TextInputType.number,
                          decoration: InputDecoration(
                            labelText:
                                isAm ? 'የ6 አሃዝ OTP ኮድ' : '6-digit OTP Code',
                            prefixIcon: const Icon(Icons.pin_outlined),
                          ),
                          validator: (val) {
                            if ((val ?? '').trim().length < 4) {
                              return isAm
                                  ? 'ትክክለኛ OTP ኮድ ያስገቡ።'
                                  : 'Enter a valid OTP code.';
                            }
                            return null;
                          },
                        ),
                      ],
                      if (_statusMsg != null) ...[
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: _isError
                                ? theme.colorScheme.error
                                    .withValues(alpha: 0.12)
                                : theme.colorScheme.primaryContainer,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            _statusMsg!,
                            style: TextStyle(
                              fontSize: 12.5,
                              color: _isError
                                  ? theme.colorScheme.error
                                  : theme.colorScheme.onPrimaryContainer,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                      if (_showMfa) ...[
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _mfaCtrl,
                          keyboardType: TextInputType.text,
                          decoration: InputDecoration(
                            labelText: isAm
                                ? 'የMFA / የመመለሻ ኮድ'
                                : 'Authenticator (MFA) or Recovery Code',
                            prefixIcon: const Icon(Icons.security_outlined),
                          ),
                        ),
                      ],
                      const SizedBox(height: 16),
                      FilledButton.icon(
                        onPressed: (_busy || _googleBusy) ? null : _submit,
                        icon: _busy
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2, color: Colors.white),
                              )
                            : const Icon(Icons.login),
                        label: Text(
                          _useOtp
                              ? (_otpSent
                                  ? (isAm
                                      ? 'OTP አረጋግጥና ግባ'
                                      : 'Verify & Sign In')
                                  : (isAm ? 'OTP ላክ' : 'Send OTP'))
                              : (isAm ? 'ግባ' : 'Sign In'),
                        ),
                      ),
                      const SizedBox(height: 12),
                      _GoogleSignInSection(
                        isAm: isAm,
                        busy: _googleBusy,
                        disabled: _busy,
                        onPressed: () => _signInWithGoogle(),
                        onSwitchAccount: () =>
                            _signInWithGoogle(forceAccountPicker: true),
                      ),
                      const SizedBox(height: 12),
                      TextButton(
                        onPressed: widget.onGoToRegister,
                        child: Text(
                          isAm
                              ? 'መለያ የለዎትም? አሁን ይመዝገቡ'
                              : "Don't have an account? Register now",
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Full Donor Registration Screen connected to POST /api/v1/auth/register.
class RegisterPage extends StatefulWidget {
  final bool isAm;
  final BloodLinkApiClient apiClient;
  final BloodLinkGoogleAuthService? googleAuthService;
  final VoidCallback onAuthSuccess;
  final VoidCallback onGoToLogin;

  const RegisterPage({
    super.key,
    required this.isAm,
    required this.apiClient,
    this.googleAuthService,
    required this.onAuthSuccess,
    required this.onGoToLogin,
  });

  @override
  State<RegisterPage> createState() => _RegisterPageState();
}

class _RegisterPageState extends State<RegisterPage> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  late final BloodLinkGoogleAuthService _googleAuth =
      widget.googleAuthService ?? BloodLinkGoogleAuthService();
  String _selectedBloodType = 'O+';
  bool _obscurePassword = true;
  bool _obscureConfirmPassword = true;
  bool _busy = false;
  bool _googleBusy = false;
  String? _errorMsg;

  Future<void> _registerWithGoogle({bool forceAccountPicker = false}) async {
    setState(() {
      _googleBusy = true;
      _errorMsg = null;
    });
    try {
      final idToken = await _googleAuth.requestIdToken(
        forceAccountPicker: forceAccountPicker,
        isAm: widget.isAm,
      );
      if (idToken == null) return;
      // Public registration strictly sends DONOR role only.
      await widget.apiClient.loginWithGoogle(
        idToken: idToken,
        role: 'DONOR',
        preferredLocale: widget.isAm ? 'am' : 'en',
      );
      await widget.apiClient.persistTokens();
      widget.onAuthSuccess();
    } catch (err) {
      setState(() {
        _errorMsg = err.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _googleBusy = false);
    }
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _confirmCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _busy = true;
      _errorMsg = null;
    });
    try {
      await widget.apiClient.registerAccount(
        fullName: _nameCtrl.text.trim(),
        email: _emailCtrl.text.trim(),
        phone: _phoneCtrl.text.trim(),
        password: _passwordCtrl.text,
        selfReportedBloodType: _selectedBloodType,
      );
      await widget.apiClient.persistTokens();
      widget.onAuthSuccess();
    } catch (err) {
      setState(
          () => _errorMsg = err.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAm = widget.isAm;
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: theme.colorScheme.primaryContainer,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(Icons.person_add_outlined,
                            color: theme.colorScheme.primary),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isAm
                                  ? 'አዲስ የለጋሽ መለያ ይፍጠሩ'
                                  : 'Create Donor Account',
                              style: theme.textTheme.titleMedium,
                            ),
                            Text(
                              isAm
                                  ? 'ደም ልገሳ 100% በፈቃደኝነትና ነፃ ነው።'
                                  : 'Voluntary, unpaid blood donation registration.',
                              style: theme.textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _nameCtrl,
                    decoration: InputDecoration(
                      labelText: isAm ? 'ሙሉ ስም' : 'Full Name',
                      prefixIcon: const Icon(Icons.badge_outlined),
                    ),
                    validator: (val) => (val ?? '').trim().length < 2
                        ? (isAm ? 'ሙሉ ስምዎን ያስገቡ።' : 'Enter your full name.')
                        : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: InputDecoration(
                      labelText:
                          isAm ? 'ስልክ ቁጥር (+2519...)' : 'Phone (+2519...)',
                      prefixIcon: const Icon(Icons.phone_outlined),
                    ),
                    validator: (val) => (val ?? '').trim().length < 9
                        ? (isAm
                            ? 'ትክክለኛ ስልክ ቁጥር ያስገቡ።'
                            : 'Enter a valid phone number.')
                        : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _emailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    decoration: InputDecoration(
                      labelText: isAm ? 'ኢሜይል' : 'Email Address',
                      prefixIcon: const Icon(Icons.email_outlined),
                    ),
                    validator: (val) {
                      final v = (val ?? '').trim();
                      if (!v.contains('@') || !v.contains('.')) {
                        return isAm
                            ? 'ትክክለኛ ኢሜይል ያስገቡ።'
                            : 'Enter a valid email address.';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _selectedBloodType,
                    decoration: InputDecoration(
                      labelText: isAm
                          ? 'የደም አይነት (እስኪረጋገጥ)'
                          : 'Blood Type (self-reported)',
                      prefixIcon: const Icon(Icons.water_drop_outlined),
                    ),
                    items: kBloodTypes
                        .map((bt) =>
                            DropdownMenuItem(value: bt, child: Text(bt)))
                        .toList(),
                    onChanged: (val) {
                      if (val != null) setState(() => _selectedBloodType = val);
                    },
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _passwordCtrl,
                    obscureText: _obscurePassword,
                    decoration: InputDecoration(
                      labelText: isAm ? 'የይለፍ ቃል' : 'Password',
                      prefixIcon: const Icon(Icons.lock_outline),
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
                    validator: (val) => (val ?? '').length < 8
                        ? (isAm
                            ? 'ቢያንስ 8 ፊደላት ያስገቡ።'
                            : 'Minimum 8 characters required.')
                        : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _confirmCtrl,
                    obscureText: _obscureConfirmPassword,
                    decoration: InputDecoration(
                      labelText: isAm ? 'የይለፍ ቃል ያረጋግጡ' : 'Confirm Password',
                      prefixIcon: const Icon(Icons.verified_outlined),
                      suffixIcon: IconButton(
                        tooltip: _obscureConfirmPassword
                            ? (isAm ? 'የይለፍ ቃል አሳይ' : 'Show password')
                            : (isAm ? 'የይለፍ ቃል ደብቅ' : 'Hide password'),
                        onPressed: () => setState(() =>
                            _obscureConfirmPassword = !_obscureConfirmPassword),
                        icon: Icon(_obscureConfirmPassword
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined),
                      ),
                    ),
                    validator: (val) => val != _passwordCtrl.text
                        ? (isAm
                            ? 'የይለፍ ቃሎቹ አይመሳሰሉም።'
                            : 'Passwords do not match.')
                        : null,
                  ),
                  if (_errorMsg != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: theme.colorScheme.error.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        _errorMsg!,
                        style: TextStyle(
                          fontSize: 12.5,
                          color: theme.colorScheme.error,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: (_busy || _googleBusy) ? null : _submit,
                    icon: _busy
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(
                                strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(Icons.check_circle_outline),
                    label:
                        Text(isAm ? 'በፈቃደኝነት ተመዝገብ' : 'Register Voluntarily'),
                  ),
                  const SizedBox(height: 12),
                  _GoogleSignInSection(
                    isAm: isAm,
                    busy: _googleBusy,
                    disabled: _busy,
                    onPressed: () => _registerWithGoogle(),
                    onSwitchAccount: () =>
                        _registerWithGoogle(forceAccountPicker: true),
                  ),
                  const SizedBox(height: 8),
                  TextButton(
                    onPressed: widget.onGoToLogin,
                    child: Text(
                      isAm
                          ? 'መለያ አለዎት? ይግቡ'
                          : 'Already have an account? Sign In',
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Reusable Material 3 Google Sign-In button with account-switching support.
class _GoogleSignInSection extends StatelessWidget {
  final bool isAm;
  final bool busy;
  final bool disabled;
  final VoidCallback onPressed;
  final VoidCallback onSwitchAccount;

  const _GoogleSignInSection({
    required this.isAm,
    required this.busy,
    required this.disabled,
    required this.onPressed,
    required this.onSwitchAccount,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            const Expanded(child: Divider()),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Text(
                isAm ? 'ወይም' : 'OR',
                style: theme.textTheme.labelSmall?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const Expanded(child: Divider()),
          ],
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: (busy || disabled) ? null : onPressed,
          icon: busy
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Icon(Icons.g_mobiledata, size: 24),
          label: Text(
            isAm ? 'በGoogle ይቀጥሉ' : 'Continue with Google',
          ),
        ),
        Align(
          alignment: Alignment.centerRight,
          child: TextButton(
            onPressed: (busy || disabled) ? null : onSwitchAccount,
            child: Text(
              isAm ? 'የGoogle መለያ ቀይር' : 'Switch Google account',
              style: theme.textTheme.labelSmall,
            ),
          ),
        ),
      ],
    );
  }
}

/// About Us Screen — mission, vision, voluntary policy, and PDPP 1321/2024 rights.
class AboutUsPage extends StatelessWidget {
  final bool isAm;
  final VoidCallback onRegisterTap;

  const AboutUsPage({
    super.key,
    required this.isAm,
    required this.onRegisterTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          clipBehavior: Clip.antiAlias,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AspectRatio(
                aspectRatio: 16 / 9,
                child: Image.asset(
                  'assets/images/awareness-counseling.webp',
                  fit: BoxFit.cover,
                  semanticLabel: isAm
                      ? 'ኢትዮጵያዊት ሐኪም ስለ ደም ልገሳ ግንዛቤ ስትሰጥ'
                      : 'Ethiopian doctor sharing voluntary blood donation guidance',
                  errorBuilder: (_, __, ___) => Container(
                    color: theme.colorScheme.primaryContainer,
                    alignment: Alignment.center,
                    child: Icon(Icons.health_and_safety_outlined,
                        size: 42, color: theme.colorScheme.primary),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    BloodLinkStatusPill.success(
                      context,
                      isAm ? 'ስለ ብለድሊንክ' : 'ABOUT US',
                    ),
                    const SizedBox(height: 10),
                    Text(
                      isAm
                          ? 'ደም ልገሳን ለኢትዮጵያ ቀላልና አስተማማኝ ማድረግ'
                          : 'Making Blood Donation Safe & Connected Across Ethiopia',
                      style: theme.textTheme.titleLarge,
                    ),
                    const SizedBox(height: 6),
                    Text(
                      isAm
                          ? 'BloodLink Ethiopia በ4ኛ ዓመት የሶፍትዌር ልማት (4th Year Software Development) ፕሮጀክት የተገነባ፤ ፈቃደኛ ለጋሾችን፣ የደም ባንኮችን እና ሆስፒታሎችን በአንድ ግላዊነት-ተኮር መድረክ የሚያገናኝ ሥርዓት ነው።'
                          : 'BloodLink Ethiopia is a 4th Year Software Development capstone project connecting voluntary donors, regional blood banks, and hospitals on one privacy-first, offline-ready platform.',
                      style: theme.textTheme.bodyMedium,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _InfoSectionCard(
          icon: Icons.flag_outlined,
          title: isAm ? 'ተልዕኮ (Mission)' : 'Our Mission',
          body: isAm
              ? 'በቴክኖሎጂ እና በማህበረሰብ ትብብር የደም እጥረትን መቀነስ፣ የFEFO ክምችት አስተዳደርን ማጠናከር እና ለታካሚዎች ፈጣን ደህንነቱ የተጠበቀ አቅርቦት ማረጋገጥ።'
              : 'Reduce preventable blood shortages through transparent scheduling, laboratory quarantine gates, and First-Expired, First-Out (FEFO) coordination.',
        ),
        const SizedBox(height: 12),
        _InfoSectionCard(
          icon: Icons.visibility_outlined,
          title: isAm ? 'ራዕይ (Vision)' : 'Our Vision',
          body: isAm
              ? 'እያንዳንዱ የኢትዮጵያ ሆስፒታል በአስፈላጊ ጊዜ ሁሉ ደህንነቱ የተጠበቀ እና በፈቃደኝነት የተለገሰ ደም የሚያገኝበት ዘመናዊ ሥርዓት መገንባት።'
              : 'A resilient nationwide network where every hospital has timely access to safe, voluntarily donated blood.',
        ),
        const SizedBox(height: 12),
        _InfoSectionCard(
          icon: Icons.volunteer_activism_outlined,
          title: isAm ? 'በፈቃደኝነት የደም ልገሳ ፖሊሲ' : 'Voluntary Donation Policy',
          body: isAm
              ? 'ደም ልገሳ 100% በፈቃደኝነት እና ያለምንም ክፍያ የሚከናወን ሰብአዊ አገልግሎት ነው። ለጋሾች መቼና የት መለገስ እንደሚፈልጉ ሁልጊዜ ራሳቸው ይወስናሉ።'
              : 'Blood donation is strictly voluntary and unpaid. No donor is ever charged or compensated for donating blood.',
        ),
        const SizedBox(height: 12),
        _InfoSectionCard(
          icon: Icons.privacy_tip_outlined,
          title: isAm
              ? 'የPDPP 1321/2024 የግላዊነት መብት'
              : 'PDPP Proc. 1321/2024 Privacy Rights',
          body: isAm
              ? 'የታካሚ ስም አይከማችም ወይም አይታይም (`patient_ref_code` ብቻ)። የTTI ምርመራ ውጤት በSMS አይላክም። ለጋሾች መረጃቸውን የማውጣት (export) እና የማስሰረዝ (erasure) መብት አላቸው።'
              : 'Patient names are never exposed (patient_ref_code only). Reactive TTI markers are never sent via SMS/push. Donors retain full data export and erasure rights.',
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: onRegisterTap,
          icon: const Icon(Icons.favorite_outline),
          label: Text(isAm ? 'በፈቃደኝነት ለጋሽ ይሁኑ' : 'Become a Voluntary Donor'),
        ),
      ],
    );
  }
}

/// Contact Us Screen — address, emergency hotline, email, and message form.
class ContactUsPage extends StatefulWidget {
  final bool isAm;
  final BloodLinkApiClient apiClient;

  const ContactUsPage({
    super.key,
    required this.isAm,
    required this.apiClient,
  });

  @override
  State<ContactUsPage> createState() => _ContactUsPageState();
}

class _ContactUsPageState extends State<ContactUsPage> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _subjectCtrl = TextEditingController();
  final _messageCtrl = TextEditingController();
  bool _busy = false;
  String? _statusMsg;
  bool _isError = false;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _subjectCtrl.dispose();
    _messageCtrl.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _busy = true;
      _statusMsg = null;
      _isError = false;
    });
    try {
      await widget.apiClient.submitContact(
        name: _nameCtrl.text.trim(),
        email: _emailCtrl.text.trim(),
        subject: _subjectCtrl.text.trim(),
        message: _messageCtrl.text.trim(),
      );
      _subjectCtrl.clear();
      _messageCtrl.clear();
      setState(() {
        _statusMsg = widget.isAm
            ? 'እናመሰግናለን! መልእክትዎ በተሳካ ሁኔታ ተልኳል።'
            : 'Thank you! Your message has been submitted.';
      });
    } catch (err) {
      setState(() {
        _isError = true;
        _statusMsg = err.toString().replaceFirst('Exception: ', '');
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _tryLaunch(
      Future<bool> Function() action, String fallback) async {
    final ok = await action();
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(fallback)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAm = widget.isAm;
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          color: theme.colorScheme.primaryContainer,
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => _tryLaunch(
              () => IntentLauncher.dialPhone('907'),
              isAm ? 'ስልክ መደወያ መክፈት አልተቻለም።' : 'Could not open phone dialer.',
            ),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  Icon(Icons.emergency_outlined,
                      color: theme.colorScheme.primary, size: 30),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          isAm
                              ? 'የአስቸኳይ ጊዜ መስመር፡ 907'
                              : 'Emergency Hotline: 907',
                          style: theme.textTheme.titleMedium?.copyWith(
                            color: theme.colorScheme.onPrimaryContainer,
                          ),
                        ),
                        Text(
                          isAm
                              ? 'ለሕይወት አስጊ ሁኔታ ወዲያውኑ ወደ ሆስፒታል ወይም 907 ይደውሉ።'
                              : 'Tap to dial 907 for urgent blood emergencies.',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onPrimaryContainer,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Icon(Icons.call_outlined, color: theme.colorScheme.primary),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.location_on_outlined),
                title: Text(isAm ? 'አድራሻ' : 'Address'),
                subtitle: Text(
                  isAm ? 'አዲስ አበባ፣ ኢትዮጵያ' : 'Addis Ababa, Ethiopia',
                ),
                trailing: const Icon(Icons.map_outlined, size: 18),
                onTap: () => _tryLaunch(
                  () => IntentLauncher.openMaps('Addis Ababa, Ethiopia'),
                  isAm
                      ? 'Google Maps መክፈት አልተቻለም።'
                      : 'Could not open maps app.',
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.phone_outlined),
                title: const Text('Phone'),
                subtitle: const Text('+251 933253406'),
                trailing: const Icon(Icons.call_outlined, size: 18),
                onTap: () => _tryLaunch(
                  () => IntentLauncher.dialPhone('+251933253406'),
                  isAm
                      ? 'ስልክ መደወያ መክፈት አልተቻለም።'
                      : 'Could not open phone dialer.',
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.email_outlined),
                title: const Text('Email'),
                subtitle: const Text('lovemory484@gmail.com'),
                trailing: const Icon(Icons.open_in_new, size: 18),
                onTap: () => _tryLaunch(
                  () => IntentLauncher.sendEmail(
                    'lovemory484@gmail.com',
                    subject: 'BloodLink Ethiopia Inquiry',
                  ),
                  isAm
                      ? 'Email መተግበሪያ መክፈት አልተቻለም።'
                      : 'Could not open email app.',
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    isAm ? 'መልእክት ይላኩልን' : 'Send Us a Message',
                    style: theme.textTheme.titleMedium,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _nameCtrl,
                    decoration: InputDecoration(
                      labelText: isAm ? 'ሙሉ ስም' : 'Full Name',
                    ),
                    validator: (val) => (val ?? '').trim().length < 2
                        ? (isAm ? 'ስምዎን ያስገቡ።' : 'Enter your name.')
                        : null,
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: _emailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    decoration: InputDecoration(
                      labelText: isAm ? 'ኢሜይል' : 'Email Address',
                    ),
                    validator: (val) => !(val ?? '').contains('@')
                        ? (isAm ? 'ትክክለኛ ኢሜይል ያስገቡ።' : 'Enter a valid email.')
                        : null,
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: _subjectCtrl,
                    decoration: InputDecoration(
                      labelText: isAm ? 'ርዕስ' : 'Subject',
                    ),
                    validator: (val) => (val ?? '').trim().length < 3
                        ? (isAm ? 'ርዕስ ያስገቡ።' : 'Enter a subject.')
                        : null,
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: _messageCtrl,
                    minLines: 3,
                    maxLines: 5,
                    decoration: InputDecoration(
                      labelText: isAm ? 'መልእክት' : 'Message',
                    ),
                    validator: (val) => (val ?? '').trim().length < 10
                        ? (isAm
                            ? 'ቢያንስ 10 ፊደላት ይጻፉ።'
                            : 'Write at least 10 characters.')
                        : null,
                  ),
                  if (_statusMsg != null) ...[
                    const SizedBox(height: 10),
                    Text(
                      _statusMsg!,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: _isError
                            ? theme.colorScheme.error
                            : AppTheme.emerald,
                      ),
                    ),
                  ],
                  const SizedBox(height: 14),
                  FilledButton.icon(
                    onPressed: _busy ? null : _send,
                    icon: const Icon(Icons.send_outlined),
                    label: Text(isAm ? 'መልእክት ላክ' : 'Send Message'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Info / More hub tab linking to About, Contact, Notifications, Profile & Auth.
class InfoMoreHubPage extends StatelessWidget {
  final bool isAm;
  final int unreadCount;
  final bool isAuthenticated;
  final VoidCallback onOpenAbout;
  final VoidCallback onOpenContact;
  final VoidCallback onOpenNotifications;
  final VoidCallback onOpenProfile;
  final VoidCallback onOpenLogin;
  final VoidCallback onOpenRegister;
  final VoidCallback onLogout;
  final VoidCallback? onOpenTools;

  const InfoMoreHubPage({
    super.key,
    required this.isAm,
    required this.unreadCount,
    required this.isAuthenticated,
    required this.onOpenAbout,
    required this.onOpenContact,
    required this.onOpenNotifications,
    required this.onOpenProfile,
    required this.onOpenLogin,
    required this.onOpenRegister,
    required this.onLogout,
    this.onOpenTools,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          isAm ? 'መረጃ እና ተጨማሪ' : 'Info & More',
          style: theme.textTheme.titleLarge,
        ),
        const SizedBox(height: 12),
        Card(
          child: Column(
            children: [
              if (onOpenTools != null) ...[
                ListTile(
                  leading: const Icon(Icons.fact_check_outlined),
                  title: Text(isAm
                      ? 'ብቁነት፣ ተስማሚነት እና ደም ባንኮች'
                      : 'Donor Tools & Blood Banks'),
                  subtitle: Text(isAm
                      ? '5 ጥያቄ መፈተሻ፣ 90 ቀን ቆጣሪ እና 8 ከተሞች'
                      : 'Quiz, 90-day countdown, chart & 8 banks'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: onOpenTools,
                ),
                const Divider(height: 1),
              ],
              ListTile(
                leading: const Icon(Icons.info_outline),
                title: Text(isAm ? 'ስለ እኛ (About Us)' : 'About Us'),
                subtitle: Text(isAm
                    ? 'ተልዕኮ፣ ራዕይና የPDPP መብቶች'
                    : 'Mission, voluntary policy & PDPP 1321/2024'),
                trailing: const Icon(Icons.chevron_right),
                onTap: onOpenAbout,
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.contact_support_outlined),
                title: Text(isAm ? 'ያግኙን (Contact Us)' : 'Contact Us'),
                subtitle: Text(isAm
                    ? 'አድራሻ፣ 907 እና መልእክት ፎርም'
                    : 'Address, 907 & message form'),
                trailing: const Icon(Icons.chevron_right),
                onTap: onOpenContact,
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.notifications_outlined),
                title: Text(isAm ? 'ማሳወቂያዎች' : 'Notifications'),
                trailing: unreadCount > 0
                    ? BloodLinkStatusPill.critical(context, '$unreadCount')
                    : const Icon(Icons.chevron_right),
                onTap: onOpenNotifications,
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.manage_accounts_outlined),
                title: Text(isAm ? 'መገለጫ እና ቅንብሮች' : 'Profile & Settings'),
                subtitle: Text(isAm
                    ? 'ገጽታ፣ ቋንቋና የሚና እይታ'
                    : 'Theme, language, calendar & role view'),
                trailing: const Icon(Icons.chevron_right),
                onTap: onOpenProfile,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: isAuthenticated
                ? FilledButton.tonalIcon(
                    onPressed: onLogout,
                    icon: const Icon(Icons.logout),
                    label: Text(isAm ? 'ውጣ (Logout)' : 'Logout'),
                  )
                : Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: onOpenLogin,
                          icon: const Icon(Icons.login, size: 18),
                          label: Text(isAm ? 'ግባ' : 'Login'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: onOpenRegister,
                          icon: const Icon(Icons.person_add_outlined, size: 18),
                          label: Text(isAm ? 'ተመዝገብ' : 'Register'),
                        ),
                      ),
                    ],
                  ),
          ),
        ),
      ],
    );
  }
}

class _InfoSectionCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String body;

  const _InfoSectionCard({
    required this.icon,
    required this.title,
    required this.body,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: theme.colorScheme.primaryContainer,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: theme.colorScheme.primary, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: theme.textTheme.titleMedium),
                  const SizedBox(height: 4),
                  Text(body, style: theme.textTheme.bodySmall),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
