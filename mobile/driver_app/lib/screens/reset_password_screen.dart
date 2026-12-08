import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/auth_service.dart';
import '../theme/app_theme.dart';

class ResetPasswordScreen extends StatefulWidget {
  final String? initialIdentifier;

  const ResetPasswordScreen({super.key, this.initialIdentifier});

  @override
  State<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends State<ResetPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _identifierController;
  final TextEditingController _codeController = TextEditingController();
  final TextEditingController _passwordController = TextEditingController();
  final TextEditingController _confirmPasswordController = TextEditingController();
  bool _isLoading = false;
  bool _obscurePassword = true;
  bool _obscureConfirm = true;
  String? _errorMessage;

  @override
  void initState() {
    super.initState();
    _identifierController = TextEditingController(text: widget.initialIdentifier ?? '');
  }

  @override
  void dispose() {
    _identifierController.dispose();
    _codeController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _resetPassword() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final authService = AuthService();
      final result = await authService.resetPassword(
        _codeController.text.trim(),
        _passwordController.text,
        identifier: _identifierController.text.trim(),
      );

      if (!mounted) return;
      if (result.error == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Password reset successful. Please sign in with your new password.'),
            backgroundColor: AppTheme.successGreen,
          ),
        );
        Navigator.popUntil(context, (route) => route.isFirst);
      } else {
        setState(() {
          _errorMessage = result.error;
        });
      }
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bgColor = isDark ? AppTheme.obsidianCanvas : AppTheme.porcelainCanvas;
    final cardColor = isDark ? AppTheme.surfaceContainer : Colors.white;
    final fieldFill = isDark ? const Color(0xFF141313) : const Color(0xFFF6F3F2);
    final textPrimary = isDark ? AppTheme.darkTextPrimary : AppTheme.porcelainTextPrimary;
    final textSecondary = isDark ? AppTheme.warmStone : AppTheme.porcelainTextSecondary;
    final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;
    final borderColor = isDark ? Colors.white.withValues(alpha: 0.12) : AppTheme.porcelainOutline;

    InputDecoration buildInputDecoration({
      required String hint,
      required IconData icon,
      Widget? suffixIcon,
    }) {
      return InputDecoration(
        hintText: hint,
        hintStyle: GoogleFonts.inter(color: textSecondary.withValues(alpha: 0.6), fontSize: 13.5),
        prefixIcon: Icon(icon, size: 18, color: gold),
        suffixIcon: suffixIcon,
        filled: true,
        fillColor: fieldFill,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(6),
          borderSide: BorderSide(color: borderColor, width: 0.45),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(6),
          borderSide: BorderSide(color: borderColor, width: 0.45),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(6),
          borderSide: const BorderSide(color: AppTheme.primaryColor, width: 0.8),
        ),
      );
    }

    return Scaffold(
      backgroundColor: bgColor,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        leading: IconButton(
          icon: Icon(Icons.arrow_back_ios_new_rounded, size: 18, color: textPrimary),
          onPressed: () => Navigator.pop(context),
        ),
        title: Text(
          'SET NEW PASSWORD',
          style: GoogleFonts.inter(
            fontSize: 13,
            fontWeight: FontWeight.w800,
            letterSpacing: 1.2,
            color: textPrimary,
          ),
        ),
        centerTitle: true,
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 18),
          child: Form(
            key: _formKey,
            child: Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: cardColor,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: borderColor, width: 0.5),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Create a strong password',
                    style: GoogleFonts.inter(fontSize: 19, fontWeight: FontWeight.w800, color: textPrimary),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Enter the 6-digit code from your email/SMS (or pasted reset token) and choose a new password.',
                    style: GoogleFonts.inter(fontSize: 12.5, color: textSecondary, height: 1.45),
                  ),
                  const SizedBox(height: 18),
                  if (_errorMessage != null) ...[
                    Container(
                      margin: const EdgeInsets.only(bottom: 14),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      decoration: BoxDecoration(
                        color: AppTheme.errorRed.withValues(alpha: 0.10),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: AppTheme.errorRed.withValues(alpha: 0.45), width: 0.35),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.error_outline_rounded, size: 16, color: AppTheme.errorRed),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              _errorMessage!,
                              style: GoogleFonts.inter(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                                color: AppTheme.errorRed,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  Text(
                    'ACCOUNT EMAIL OR PHONE',
                    style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: textSecondary),
                  ),
                  const SizedBox(height: 6),
                  TextFormField(
                    controller: _identifierController,
                    keyboardType: TextInputType.emailAddress,
                    style: GoogleFonts.inter(color: textPrimary, fontSize: 14),
                    decoration: buildInputDecoration(
                      hint: 'driver@cabi.africa or +254712345678',
                      icon: Icons.person_outline_rounded,
                    ),
                    validator: (value) {
                      final code = _codeController.text.trim();
                      if (RegExp(r'^\d{6}$').hasMatch(code) && (value == null || value.trim().isEmpty)) {
                        return 'Enter the email or phone used to request the 6-digit code';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 14),
                  Text(
                    '6-DIGIT CODE OR RESET TOKEN',
                    style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: textSecondary),
                  ),
                  const SizedBox(height: 6),
                  TextFormField(
                    controller: _codeController,
                    style: GoogleFonts.inter(color: textPrimary, fontSize: 14, letterSpacing: 1.5),
                    decoration: buildInputDecoration(
                      hint: 'Enter 6-digit code',
                      icon: Icons.verified_user_outlined,
                    ),
                    validator: (value) => (value == null || value.trim().isEmpty)
                        ? 'Enter the verification code from your email or SMS'
                        : null,
                  ),
                  const SizedBox(height: 14),
                  Text(
                    'NEW PASSWORD',
                    style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: textSecondary),
                  ),
                  const SizedBox(height: 6),
                  TextFormField(
                    controller: _passwordController,
                    obscureText: _obscurePassword,
                    style: GoogleFonts.inter(color: textPrimary, fontSize: 14),
                    decoration: buildInputDecoration(
                      hint: 'Min 8 chars, upper, lower, digit & symbol',
                      icon: Icons.lock_outline_rounded,
                      suffixIcon: IconButton(
                        icon: Icon(
                          _obscurePassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                          size: 18,
                          color: textSecondary,
                        ),
                        onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                      ),
                    ),
                    validator: (value) {
                      final v = value ?? '';
                      if (v.length < 8) {
                        return 'Password must be at least 8 characters';
                      }
                      if (!RegExp(r'^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#^()_\-+={}[\]:;"\x27<>,.?/~`|\\]).{8,}$')
                          .hasMatch(v)) {
                        return 'Include uppercase, lowercase, number, and symbol';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 14),
                  Text(
                    'CONFIRM NEW PASSWORD',
                    style: GoogleFonts.inter(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: textSecondary),
                  ),
                  const SizedBox(height: 6),
                  TextFormField(
                    controller: _confirmPasswordController,
                    obscureText: _obscureConfirm,
                    style: GoogleFonts.inter(color: textPrimary, fontSize: 14),
                    decoration: buildInputDecoration(
                      hint: 'Re-enter your new password',
                      icon: Icons.lock_reset_rounded,
                      suffixIcon: IconButton(
                        icon: Icon(
                          _obscureConfirm ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                          size: 18,
                          color: textSecondary,
                        ),
                        onPressed: () => setState(() => _obscureConfirm = !_obscureConfirm),
                      ),
                    ),
                    validator: (value) {
                      if (value != _passwordController.text) {
                        return 'Passwords do not match';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 22),
                  Container(
                    height: 50,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(6),
                      gradient: const LinearGradient(
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                        colors: [Color(0xFFF3D27A), Color(0xFFD4AF37), Color(0xFFB89028)],
                      ),
                      border: Border.all(
                        color: const Color(0xFFFFE59E).withValues(alpha: 0.55),
                        width: 0.45,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: AppTheme.primaryColor.withValues(alpha: 0.28),
                          blurRadius: 12,
                          offset: const Offset(0, 3),
                        ),
                      ],
                    ),
                    child: ElevatedButton(
                      onPressed: _isLoading ? null : _resetPassword,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.transparent,
                        shadowColor: Colors.transparent,
                        foregroundColor: const Color(0xFF1C1400),
                        elevation: 0,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                      ),
                      child: _isLoading
                          ? const SizedBox(
                              height: 20,
                              width: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                valueColor: AlwaysStoppedAnimation<Color>(Color(0xFF1C1400)),
                              ),
                            )
                          : Text(
                              'UPDATE PASSWORD',
                              style: GoogleFonts.inter(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w800,
                                letterSpacing: 0.9,
                                color: const Color(0xFF1C1400),
                              ),
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
