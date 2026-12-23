import 'package:flutter/material.dart';
import 'app_theme.dart';

/// Semantic status pill pairing icon + uppercase label + theme-aware tint (WCAG AA).
class BloodLinkStatusPill extends StatelessWidget {
  final String label;
  final IconData icon;
  final Color fg;
  final Color bg;

  const BloodLinkStatusPill({
    super.key,
    required this.label,
    required this.icon,
    required this.fg,
    required this.bg,
  });

  factory BloodLinkStatusPill.critical(BuildContext context, String label) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return BloodLinkStatusPill(
      label: label,
      icon: Icons.warning_amber_rounded,
      fg: isDark ? AppTheme.darkError : AppTheme.danger,
      bg: isDark
          ? AppTheme.darkError.withValues(alpha: 0.18)
          : AppTheme.softRed,
    );
  }

  factory BloodLinkStatusPill.warning(BuildContext context, String label) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return BloodLinkStatusPill(
      label: label,
      icon: Icons.schedule,
      fg: isDark ? AppTheme.darkWarning : const Color(0xFFC57C16),
      bg: isDark
          ? AppTheme.darkWarning.withValues(alpha: 0.18)
          : const Color(0xFFFEF6E7),
    );
  }

  factory BloodLinkStatusPill.success(BuildContext context, String label) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return BloodLinkStatusPill(
      label: label,
      icon: Icons.check_circle_outline,
      fg: isDark ? AppTheme.darkSuccess : AppTheme.emerald,
      bg: isDark
          ? AppTheme.darkSuccess.withValues(alpha: 0.18)
          : const Color(0xFFE8F6F0),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: fg.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: fg),
          const SizedBox(width: 4),
          Text(
            label,
            style: TextStyle(
                color: fg, fontSize: 10.5, fontWeight: FontWeight.w800),
          ),
        ],
      ),
    );
  }
}

/// Reusable 3-way Theme Mode Selector (Light / Dark / System Default).
class ThemeModeSelector extends StatelessWidget {
  final ThemeMode mode;
  final bool isAm;
  final ValueChanged<ThemeMode> onChanged;

  const ThemeModeSelector({
    super.key,
    required this.mode,
    required this.isAm,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isAm ? 'ገጽታ (Theme Mode)' : 'Theme Mode',
            style: Theme.of(context).textTheme.labelMedium,
          ),
          const SizedBox(height: 8),
          SegmentedButton<ThemeMode>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment(
                value: ThemeMode.light,
                icon: const Icon(Icons.light_mode_outlined, size: 16),
                label: Text(isAm ? 'ብሩህ' : 'Light'),
              ),
              ButtonSegment(
                value: ThemeMode.dark,
                icon: const Icon(Icons.dark_mode_outlined, size: 16),
                label: Text(isAm ? 'ጨለማ' : 'Dark'),
              ),
              ButtonSegment(
                value: ThemeMode.system,
                icon: const Icon(Icons.brightness_auto_outlined, size: 16),
                label: Text(isAm ? 'ስርዓት' : 'System'),
              ),
            ],
            selected: {mode},
            onSelectionChanged: (set) {
              if (set.isNotEmpty) onChanged(set.first);
            },
          ),
        ],
      ),
    );
  }
}

/// Clean theme-aware Empty State card.
class EmptyStateCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Widget? action;

  const EmptyStateCard({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    this.action,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Icon(icon, size: 36, color: scheme.primary),
            const SizedBox(height: 10),
            Text(title,
                style: Theme.of(context).textTheme.titleMedium,
                textAlign: TextAlign.center),
            const SizedBox(height: 4),
            Text(subtitle,
                style: Theme.of(context).textTheme.bodySmall,
                textAlign: TextAlign.center),
            if (action != null) ...[const SizedBox(height: 12), action!],
          ],
        ),
      ),
    );
  }
}

/// Clean theme-aware Error State card with retry button.
class ErrorStateCard extends StatelessWidget {
  final String message;
  final String retryLabel;
  final VoidCallback? onRetry;

  const ErrorStateCard({
    super.key,
    required this.message,
    this.retryLabel = 'Retry',
    this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Icon(Icons.error_outline, color: scheme.error),
            const SizedBox(width: 12),
            Expanded(
                child: Text(message,
                    style: TextStyle(
                        color: scheme.error, fontWeight: FontWeight.w600))),
            if (onRetry != null)
              TextButton(onPressed: onRetry, child: Text(retryLabel)),
          ],
        ),
      ),
    );
  }
}

/// Lightweight shimmer-like placeholder card without external dependencies.
class LoadingSkeletonCard extends StatelessWidget {
  const LoadingSkeletonCard({super.key});

  @override
  Widget build(BuildContext context) {
    final fill = Theme.of(context).colorScheme.surfaceContainerHighest;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
                height: 14,
                width: 140,
                decoration: BoxDecoration(
                    color: fill, borderRadius: BorderRadius.circular(6))),
            const SizedBox(height: 10),
            Container(
                height: 12,
                width: double.infinity,
                decoration: BoxDecoration(
                    color: fill, borderRadius: BorderRadius.circular(6))),
            const SizedBox(height: 8),
            Container(
                height: 12,
                width: 200,
                decoration: BoxDecoration(
                    color: fill, borderRadius: BorderRadius.circular(6))),
          ],
        ),
      ),
    );
  }
}
