import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../theme/app_theme.dart';

class ProfileCompletionStatus {
  final int percentage;
  final int completedSteps;
  final int totalSteps;
  final String? nextActionLabel;
  final bool needsCommunityOnly;

  const ProfileCompletionStatus({
    required this.percentage,
    required this.completedSteps,
    required this.totalSteps,
    this.nextActionLabel,
    this.needsCommunityOnly = false,
  });

  bool get isComplete => percentage >= 100;

  static ProfileCompletionStatus evaluate(
    Map<String, dynamic>? user, {
    String? organizationName,
  }) {
    if (user == null) {
      return const ProfileCompletionStatus(
        percentage: 0,
        completedSteps: 0,
        totalSteps: 5,
        nextActionLabel: 'Finish Profile',
      );
    }

    final driverProfile = user['driverProfile'] as Map<String, dynamic>?;

    final firstName = (user['firstName'] ?? user['name'] ?? '').toString().trim();
    final email = (user['email'] ?? '').toString().trim();
    final hasBasics = firstName.isNotEmpty && email.contains('@');

    final phone = (user['phone'] ?? user['phoneNumber'] ?? '').toString().trim();
    final hasPhone = phone.length >= 9;

    final rawPic = (user['profilePicture'] ??
            user['avatarUrl'] ??
            user['passportPhotoUrl'] ??
            user['avatar'] ??
            '')
        .toString()
        .trim();
    final hasPhoto = rawPic.isNotEmpty && !rawPic.contains('pravatar.cc');

    final preferredName =
        (user['preferredPublicName'] ?? user['nickname'] ?? '').toString().trim();
    final hasPreferredName = preferredName.isNotEmpty;

    final resolvedOrg = (organizationName ??
            driverProfile?['organizationName'] ??
            driverProfile?['driverGroupName'] ??
            (driverProfile?['organization'] is Map
                ? driverProfile!['organization']['name']
                : null) ??
            (driverProfile?['driverGroup'] is Map
                ? driverProfile!['driverGroup']['name']
                : null) ??
            user['organizationName'] ??
            '')
        .toString()
        .trim();
    final hasCommunity = resolvedOrg.isNotEmpty;

    int completed = 0;
    if (hasBasics) completed++;
    if (hasPhone) completed++;
    if (hasPhoto) completed++;
    if (hasPreferredName) completed++;
    if (hasCommunity) completed++;

    final pct = ((completed / 5) * 100).round();

    String? nextLabel;
    bool communityOnly = false;
    if (!hasPhoto) {
      nextLabel = 'Add Profile Photo';
    } else if (!hasPreferredName) {
      nextLabel = 'Set Display Name';
    } else if (!hasCommunity) {
      nextLabel = 'Join a Community';
      communityOnly = true;
    } else if (!hasPhone) {
      nextLabel = 'Add Phone Number';
    }

    return ProfileCompletionStatus(
      percentage: pct,
      completedSteps: completed,
      totalSteps: 5,
      nextActionLabel: nextLabel,
      needsCommunityOnly: communityOnly,
    );
  }
}

/// Voluntary profile completion progress bar & Verified Pro Profile badge prompt.
class ProfileCompletionCard extends StatelessWidget {
  final ProfileCompletionStatus status;
  final VoidCallback onAction;
  final VoidCallback? onDismiss;
  final bool compact;

  const ProfileCompletionCard({
    super.key,
    required this.status,
    required this.onAction,
    this.onDismiss,
    this.compact = false,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final surface = isDark ? const Color(0xFF171614) : Colors.white;
    final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;
    final textSecondary =
        isDark ? Colors.white.withValues(alpha: 0.65) : AppTheme.porcelainTextSecondary;

    if (status.isComplete) {
      if (compact) return const SizedBox.shrink();
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(10),
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF211C10), Color(0xFF151412)],
          ),
          border: Border.all(
            color: AppTheme.primaryColor.withValues(alpha: 0.45),
            width: 0.6,
          ),
        ),
        child: Row(
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                gradient: AppTheme.goldGradient,
              ),
              child: const Icon(
                Icons.workspace_premium_rounded,
                color: Color(0xFF0D0C0A),
                size: 19,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Profile Complete • 100%',
                    style: GoogleFonts.inter(
                      color: AppTheme.lustreGold,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Verified Pro Profile badge unlocked',
                    style: GoogleFonts.inter(
                      color: Colors.white70,
                      fontSize: 11.5,
                    ),
                  ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: AppTheme.primaryColor.withValues(alpha: 0.16),
                borderRadius: BorderRadius.circular(6),
                border: Border.all(
                  color: AppTheme.primaryColor.withValues(alpha: 0.4),
                  width: 0.5,
                ),
              ),
              child: Text(
                'PRO BADGE',
                style: GoogleFonts.inter(
                  color: AppTheme.lustreGold,
                  fontSize: 9.5,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.8,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onAction,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 12 : 14,
            vertical: compact ? 9 : 12,
          ),
          decoration: BoxDecoration(
            color: surface.withValues(alpha: compact ? 0.94 : 1.0),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: isDark
                  ? AppTheme.primaryColor.withValues(alpha: 0.35)
                  : AppTheme.porcelainOutline,
              width: 0.5,
            ),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: isDark ? 0.28 : 0.08),
                blurRadius: 10,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Icon(
                    Icons.workspace_premium_outlined,
                    color: AppTheme.primaryColor,
                    size: compact ? 15 : 17,
                  ),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      compact
                          ? 'Profile ${status.percentage}% • Finish to earn badge'
                          : 'Complete Your Profile (${status.percentage}%)',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.inter(
                        color: textPrimary,
                        fontSize: compact ? 11.5 : 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (!compact)
                    Text(
                      '${status.completedSteps}/${status.totalSteps}',
                      style: GoogleFonts.inter(
                        color: AppTheme.primaryColor,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  if (compact && onDismiss != null)
                    GestureDetector(
                      onTap: onDismiss,
                      child: Padding(
                        padding: const EdgeInsets.only(left: 6),
                        child: Icon(
                          Icons.close_rounded,
                          size: 14,
                          color: textSecondary,
                        ),
                      ),
                    ),
                ],
              ),
              SizedBox(height: compact ? 6 : 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(3),
                child: LinearProgressIndicator(
                  value: (status.percentage / 100).clamp(0.0, 1.0),
                  minHeight: compact ? 4 : 5,
                  backgroundColor: isDark
                      ? Colors.white.withValues(alpha: 0.08)
                      : Colors.black.withValues(alpha: 0.08),
                  valueColor: const AlwaysStoppedAnimation<Color>(AppTheme.primaryColor),
                ),
              ),
              SizedBox(height: compact ? 5 : 8),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      compact
                          ? 'Optional • Next: ${status.nextActionLabel ?? "Complete profile"}'
                          : 'Voluntarily finish building your profile to unlock the Verified Pro Profile badge.',
                      maxLines: compact ? 1 : 2,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.inter(
                        color: textSecondary,
                        fontSize: compact ? 10.5 : 11.5,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    compact ? 'Continue →' : '${status.nextActionLabel ?? "Finish"} →',
                    style: GoogleFonts.inter(
                      color: AppTheme.lustreGold,
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
