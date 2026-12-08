import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import '../services/auth_service.dart';
import '../theme/app_theme.dart';
import 'reset_password_screen.dart';

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final TextEditingController _identifierController = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  bool _isLoading = false;
  bool _codeSent = false;
  String? _errorMessage;

  @override
  void dispose() {
    _identifierController.dispose();
    super.dispose();
  }

  Future<void> _sendResetCode() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      final authService = AuthService();
      final result = await authService.forgotPassword(_identifierController.text.trim());

      if (!mounted) return;
      if (result.error == null) {
        setState(() {
          _codeSent = true;
        });
      } else {
        setState(() {
          _errorMessage = result.error;
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bgColor = isDark ? AppTheme.obsidianCanvas : AppTheme.porcelainCanvas;
    final cardColor = isDark ? AppTheme.surfaceContainer : Colors.white;
    final textPrimary = isDark ? AppTheme.darkTextPrimary : AppTheme.porcelainTextPrimary;
    final textSecondary = isDark ? AppTheme.warmStone : AppTheme.porcelainTextSecondary;
    final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;
    final borderColor = isDark ? Colors.white.withValues(alpha: 0.12) : AppTheme.porcelainOutline;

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
          'CAPTAIN RECOVERY',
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
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 20),
          child: _codeSent
              ? _buildSuccessView(
                  cardColor: cardColor,
                  textPrimary: textPrimary,
                  textSecondary: textSecondary,
                  gold: gold,
                  borderColor: borderColor,
                )
              : _buildFormView(
                  isDark: isDark,
                  cardColor: cardColor,
                  textPrimary: textPrimary,
                  textSecondary: textSecondary,
                  gold: gold,
                  borderColor: borderColor,
                ),
        ),
      ),
    );
  }

  Widget _buildFormView({
    required bool isDark,
    required Color cardColor,
    required Color textPrimary,
    required Color textSecondary,
    required Color gold,
    required Color borderColor,
  }) {
    final fieldFill = isDark ? const Color(0xFF141313) : const Color(0xFFF6F3F2);

    return Form(
      key: _formKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 12),
          Center(
            child: Container(
              width: 68,
              height: 68,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: AppTheme.primaryColor.withValues(alpha: 0.12),
                border: Border.all(color: AppTheme.primaryColor.withValues(alpha: 0.45), width: 0.5),
              ),
              child: const Icon(Icons.lock_reset_rounded, size: 32, color: AppTheme.primaryColor),
            ),
          ),
          const SizedBox(height: 22),
          Text(
            'Forgot your password?',
            style: GoogleFonts.inter(
              fontSize: 22,
              fontWeight: FontWeight.w800,
              color: textPrimary,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 8),
          Text(
            'Enter your registered email or phone number. We will send a 6-digit verification code and reset link.',
            style: GoogleFonts.inter(fontSize: 13.5, color: textSecondary, height: 1.5),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 26),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: cardColor,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: borderColor, width: 0.5),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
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
                  'EMAIL OR PHONE NUMBER',
                  style: GoogleFonts.inter(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.8,
                    color: textSecondary,
                  ),
                ),
                const SizedBox(height: 8),
                TextFormField(
                  controller: _identifierController,
                  keyboardType: TextInputType.emailAddress,
                  style: GoogleFonts.inter(color: textPrimary, fontSize: 14),
                  decoration: InputDecoration(
                    hintText: 'driver@cabi.africa or +254712345678',
                    hintStyle: GoogleFonts.inter(color: textSecondary.withValues(alpha: 0.6), fontSize: 13.5),
                    prefixIcon: Icon(Icons.alternate_email_rounded, size: 18, color: gold),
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
                  ),
                  validator: (value) {
                    final v = (value ?? '').trim();
                    if (v.isEmpty) {
                      return 'Please enter your email or phone number';
                    }
                    final isEmail = RegExp(r'^[\w\-\.\+]+@([\w\-]+\.)+[\w\-]{2,}$').hasMatch(v);
                    final isPhone = RegExp(r'^\+?[0-9]{9,15}$').hasMatch(v.replaceAll(RegExp(r'[\s\-().]'), ''));
                    if (!isEmail && !isPhone) {
                      return 'Enter a valid email address or phone number';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 20),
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
                    onPressed: _isLoading ? null : _sendResetCode,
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
                            'SEND RESET CODE',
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
          const SizedBox(height: 18),
          TextButton(
            onPressed: () {
              Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => ResetPasswordScreen(
                    initialIdentifier: _identifierController.text.trim(),
                  ),
                ),
              );
            },
            child: Text(
              'Already have a verification code?',
              style: GoogleFonts.inter(fontSize: 13, fontWeight: FontWeight.w600, color: gold),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSuccessView({
    required Color cardColor,
    required Color textPrimary,
    required Color textSecondary,
    required Color gold,
    required Color borderColor,
  }) {
    final identifier = _identifierController.text.trim();
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: borderColor, width: 0.5),
      ),
      child: Column(
        children: [
          Container(
            width: 72,
            height: 72,
            decoration: BoxDecoration(
              color: AppTheme.successGreen.withValues(alpha: 0.14),
              shape: BoxShape.circle,
              border: Border.all(color: AppTheme.successGreen.withValues(alpha: 0.4), width: 0.5),
            ),
            child: const Icon(Icons.mark_email_read_rounded, size: 34, color: AppTheme.successGreen),
          ),
          const SizedBox(height: 20),
          Text(
            'Verification Code Sent',
            style: GoogleFonts.inter(fontSize: 20, fontWeight: FontWeight.w800, color: textPrimary),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 10),
          Text(
            'If an account matches $identifier, we sent a 6-digit verification code and web reset link (valid for 15 minutes).',
            style: GoogleFonts.inter(fontSize: 13.5, color: textSecondary, height: 1.5),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 10),
          Text(
            'Didn\'t receive it? Check your Spam/Junk folder or confirm you entered the exact email or phone registered on your account.',
            style: GoogleFonts.inter(
              fontSize: 12,
              color: textSecondary.withValues(alpha: 0.8),
              height: 1.45,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 24),
          Container(
            width: double.infinity,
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
            ),
            child: ElevatedButton(
              onPressed: () {
                Navigator.pushReplacement(
                  context,
                  MaterialPageRoute(
                    builder: (_) => ResetPasswordScreen(initialIdentifier: identifier),
                  ),
                );
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.transparent,
                shadowColor: Colors.transparent,
                foregroundColor: const Color(0xFF1C1400),
                elevation: 0,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
              ),
              child: Text(
                'ENTER VERIFICATION CODE',
                style: GoogleFonts.inter(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.8,
                  color: const Color(0xFF1C1400),
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            height: 46,
            child: OutlinedButton(
              onPressed: () => Navigator.pop(context),
              style: OutlinedButton.styleFrom(
                foregroundColor: gold,
                side: BorderSide(color: gold.withValues(alpha: 0.45), width: 0.45),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
              ),
              child: Text(
                'BACK TO LOGIN',
                style: GoogleFonts.inter(fontSize: 12.5, fontWeight: FontWeight.w700, letterSpacing: 0.7, color: gold),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
