import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Primary Lustre Platinum Gold CTA button aligned with stitch_cabi_africa.zip.
class PrimaryButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final bool isLoading;
  final IconData? icon;
  final double minHeight;

  const PrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.isLoading = false,
    this.icon,
    this.minHeight = 52,
  });

  @override
  Widget build(BuildContext context) {
    final bool enabled = onPressed != null && !isLoading;

    return Container(
      width: double.infinity,
      height: minHeight,
      decoration: BoxDecoration(
        gradient: enabled
            ? const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  Color(0xFFF3D27A),
                  Color(0xFFD4AF37),
                  Color(0xFFB89028),
                ],
              )
            : null,
        color: enabled ? null : AppTheme.primaryColor.withValues(alpha: 0.35),
        borderRadius: BorderRadius.circular(6),
        border: Border.all(
          color: enabled ? const Color(0x66FFF3C4) : AppTheme.outlineGold,
          width: 0.6,
        ),
        boxShadow: enabled
            ? [
                BoxShadow(
                  color: AppTheme.primaryColor.withValues(alpha: 0.24),
                  blurRadius: 18,
                  offset: const Offset(0, 6),
                ),
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.48),
                  blurRadius: 8,
                  offset: const Offset(0, 3),
                ),
              ]
            : null,
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: enabled ? onPressed : null,
          borderRadius: BorderRadius.circular(6),
          child: Center(
            child: isLoading
                ? const SizedBox(
                    width: 20,
                    height: 20,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.2,
                      color: Color(0xFF0D0C0A),
                    ),
                  )
                : Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (icon != null) ...[
                        Icon(icon, size: 17, color: const Color(0xFF0D0C0A)),
                        const SizedBox(width: 8),
                      ],
                      Text(
                        label,
                        style: AppTheme.inter(
                          fontSize: 13,
                          fontWeight: FontWeight.w800,
                          color: const Color(0xFF0D0C0A),
                          letterSpacing: 2.2,
                        ),
                      ),
                    ],
                  ),
          ),
        ),
      ),
    );
  }
}
