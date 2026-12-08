import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:driver_app/config/app_config.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:driver_app/theme/app_theme.dart';
import '../providers/auth_provider.dart';
import 'forgot_password_screen.dart';
import 'main_shell.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();

  bool _isLoading = false;
  String? _errorMessage;
  bool _obscurePassword = true;
  bool _rememberMe = true;

  String _humanizeError(dynamic error) {
    final err = error.toString().toLowerCase();
    if (err.contains('invalid login credentials') ||
        err.contains('invalid credentials') ||
        err.contains('credentials mismatch') ||
        err.contains('incorrect') ||
        err.contains('wrong password') ||
        err.contains('unauthorized') ||
        err.contains('401')) {
      return "Credential mismatch";
    }
    if (err.contains('email not confirmed')) {
      return "Your email hasn't been verified yet. Please check your inbox.";
    }
    if (err.contains('connection error') ||
        err.contains('failed host lookup') ||
        err.contains('socketexception')) {
      return "Unable to connect to the server. Please check your internet connection.";
    }
    if (err.contains('timeout')) {
      return "Connection timed out. Please try again.";
    }
    return error
        .toString()
        .replaceFirst(RegExp(r'Exception: ', caseSensitive: false), '');
  }

  Future<void> _signIn() async {
    if (!_formKey.currentState!.validate()) {
      return;
    }

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      await ref.read(authProvider.notifier).login(
            _emailController.text.trim(),
            _passwordController.text,
            rememberMe: _rememberMe,
          );

      if (mounted) {
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(builder: (_) => const MainShell()),
        );
      }
    } catch (e) {
      setState(() {
        _errorMessage = _humanizeError(e);
      });
    } finally {
      if (mounted) {
        setState(() {
          _isLoading = false;
        });
      }
    }
  }

  void _showDriverRegistrationModal(BuildContext context) {
    final regFormKey = GlobalKey<FormState>();
    final firstNameCtrl = TextEditingController();
    final lastNameCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final passwordCtrl = TextEditingController();
    final confirmPasswordCtrl = TextEditingController();
    bool isSubmitting = false;
    bool obscureRegPassword = true;
    bool obscureConfirmPassword = true;
    String? regError;
    bool optInSacco = true;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (modalContext) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return Container(
              decoration: BoxDecoration(
                color: const Color(0xFF141416),
                borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
                border: Border(
                  top: BorderSide(
                    color: AppTheme.primaryColor.withValues(alpha: 0.25),
                    width: 0.5,
                  ),
                ),
              ),
              child: Padding(
                padding: EdgeInsets.only(
                  left: 22,
                  right: 22,
                  top: 12,
                  bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
                ),
                child: SingleChildScrollView(
                  child: Form(
                    key: regFormKey,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Center(
                          child: Container(
                            width: 36,
                            height: 3.5,
                            margin: const EdgeInsets.only(bottom: 14),
                            decoration: BoxDecoration(
                              color: Colors.white.withValues(alpha: 0.16),
                              borderRadius: BorderRadius.circular(2),
                            ),
                          ),
                        ),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'DRIVER PARTNER SIGN UP',
                                  style: GoogleFonts.inter(
                                    color: AppTheme.primaryColor,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 14,
                                    letterSpacing: 1.4,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  'Create your driver account in seconds',
                                  style: GoogleFonts.inter(
                                    color: Colors.white.withValues(alpha: 0.45),
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ),
                            InkWell(
                              onTap: () => Navigator.of(ctx).pop(),
                              borderRadius: BorderRadius.circular(16),
                              child: Container(
                                width: 32,
                                height: 32,
                                decoration: BoxDecoration(
                                  color: Colors.white.withValues(alpha: 0.05),
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: Colors.white.withValues(alpha: 0.1),
                                    width: 0.5,
                                  ),
                                ),
                                child: const Icon(
                                  Icons.close_rounded,
                                  color: Colors.white70,
                                  size: 16,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 18),
                        Row(
                          children: [
                            Expanded(
                              child: TextFormField(
                                controller: firstNameCtrl,
                                textCapitalization: TextCapitalization.words,
                                style: _fieldTextStyle(),
                                decoration: _modernFieldDecoration(
                                  label: 'First Name',
                                  hint: 'John',
                                ),
                                validator: (v) =>
                                    (v == null || v.trim().isEmpty) ? 'Required' : null,
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: TextFormField(
                                controller: lastNameCtrl,
                                textCapitalization: TextCapitalization.words,
                                style: _fieldTextStyle(),
                                decoration: _modernFieldDecoration(
                                  label: 'Last Name',
                                  hint: 'Kamau',
                                ),
                                validator: (v) =>
                                    (v == null || v.trim().isEmpty) ? 'Required' : null,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 11),
                        TextFormField(
                          controller: emailCtrl,
                          keyboardType: TextInputType.emailAddress,
                          style: _fieldTextStyle(),
                          decoration: _modernFieldDecoration(
                            label: 'Email Address',
                            hint: 'driver@cabiafrica.com',
                            icon: Icons.mail_outline_rounded,
                          ),
                          validator: (v) =>
                              (v == null || !v.contains('@')) ? 'Enter a valid email' : null,
                        ),
                        const SizedBox(height: 11),
                        TextFormField(
                          controller: phoneCtrl,
                          keyboardType: TextInputType.phone,
                          style: _fieldTextStyle(),
                          decoration: _modernFieldDecoration(
                            label: 'Phone Number',
                            hint: '+254 712 345 678',
                            icon: Icons.phone_outlined,
                          ),
                          validator: (v) => (v == null || v.trim().length < 9)
                              ? 'Enter a valid phone number'
                              : null,
                        ),
                        const SizedBox(height: 11),
                        TextFormField(
                          controller: passwordCtrl,
                          obscureText: obscureRegPassword,
                          style: _fieldTextStyle(),
                          decoration: _modernFieldDecoration(
                            label: 'Password',
                            hint: '8+ chars: A-Z, a-z, 0-9 & symbol',
                            icon: Icons.lock_outline_rounded,
                            suffixIcon: IconButton(
                              icon: Icon(
                                obscureRegPassword
                                    ? Icons.visibility_outlined
                                    : Icons.visibility_off_outlined,
                                color: Colors.white.withValues(alpha: 0.38),
                                size: 18,
                              ),
                              onPressed: () => setModalState(
                                () => obscureRegPassword = !obscureRegPassword,
                              ),
                            ),
                          ),
                          validator: (v) {
                            if (v == null || v.length < 8) {
                              return 'Minimum 8 characters required';
                            }
                            final strong = RegExp(r'^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$');
                            if (!strong.hasMatch(v)) {
                              return 'Include uppercase, lowercase, number & symbol';
                            }
                            return null;
                          },
                        ),
                        const SizedBox(height: 11),
                        TextFormField(
                          controller: confirmPasswordCtrl,
                          obscureText: obscureConfirmPassword,
                          style: _fieldTextStyle(),
                          decoration: _modernFieldDecoration(
                            label: 'Confirm Password',
                            hint: 'Re-enter your password',
                            icon: Icons.verified_user_outlined,
                            suffixIcon: IconButton(
                              icon: Icon(
                                obscureConfirmPassword
                                    ? Icons.visibility_outlined
                                    : Icons.visibility_off_outlined,
                                color: Colors.white.withValues(alpha: 0.38),
                                size: 18,
                              ),
                              onPressed: () => setModalState(
                                () => obscureConfirmPassword = !obscureConfirmPassword,
                              ),
                            ),
                          ),
                          validator: (v) {
                            if (v == null || v.isEmpty) {
                              return 'Please confirm your password';
                            }
                            if (v != passwordCtrl.text) {
                              return 'Passwords do not match';
                            }
                            return null;
                          },
                        ),
                        const SizedBox(height: 14),
                        _buildSaccoOptInCard(
                          isSelected: optInSacco,
                          onToggle: () => setModalState(() => optInSacco = !optInSacco),
                          onOpenTerms: () async {
                            final Uri url = Uri.parse(AppConfig.saccoTermsUrl);
                            if (await canLaunchUrl(url)) {
                              await launchUrl(url, mode: LaunchMode.externalApplication);
                            }
                          },
                        ),
                        if (regError != null) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: AppTheme.errorRed.withValues(alpha: 0.08),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(
                                color: AppTheme.errorRed.withValues(alpha: 0.35),
                                width: 0.5,
                              ),
                            ),
                            child: Text(
                              regError!,
                              style: const TextStyle(color: AppTheme.errorRed, fontSize: 12.5),
                              textAlign: TextAlign.center,
                            ),
                          ),
                        ],
                        const SizedBox(height: 18),
                        Container(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(7),
                            gradient: const LinearGradient(
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                              colors: [
                                Color(0xFFF3D27A),
                                Color(0xFFD4AF37),
                                Color(0xFFB89028),
                              ],
                            ),
                            border: Border.all(
                              color: const Color(0x66FFF3C4),
                              width: 0.6,
                            ),
                            boxShadow: [
                              BoxShadow(
                                color: AppTheme.primaryColor.withValues(alpha: 0.22),
                                blurRadius: 16,
                                offset: const Offset(0, 6),
                              ),
                              BoxShadow(
                                color: Colors.black.withValues(alpha: 0.45),
                                blurRadius: 8,
                                offset: const Offset(0, 3),
                              ),
                            ],
                          ),
                          child: ElevatedButton(
                            onPressed: isSubmitting
                                ? null
                                : () async {
                                    if (!regFormKey.currentState!.validate()) return;
                                    setModalState(() {
                                      isSubmitting = true;
                                      regError = null;
                                    });
                                    try {
                                      final authService = ref.read(authServiceProvider);
                                      final res = await authService.register(
                                        firstName: firstNameCtrl.text.trim(),
                                        lastName: lastNameCtrl.text.trim(),
                                        email: emailCtrl.text.trim(),
                                        phone: phoneCtrl.text.trim(),
                                        password: passwordCtrl.text,
                                      );
                                      if (res.isSignedIn && res.token != null) {
                                        await ref
                                            .read(authProvider.notifier)
                                            .setSession(res.token!, res.user);
                                        if (ctx.mounted) Navigator.of(ctx).pop();
                                        if (context.mounted) {
                                          Navigator.of(context).pushReplacement(
                                            MaterialPageRoute(builder: (_) => const MainShell()),
                                          );
                                        }
                                      } else if (res.requiresVerification) {
                                        final regEmail = emailCtrl.text.trim().toLowerCase();
                                        final regPhone = phoneCtrl.text.trim();
                                        if (ctx.mounted) Navigator.of(ctx).pop();
                                        if (context.mounted) {
                                          await _showDriverOtpVerificationDialog(
                                            context,
                                            email: regEmail,
                                            phone: regPhone,
                                          );
                                        }
                                      } else {
                                        setModalState(() {
                                          regError = res.error ?? 'Registration failed';
                                          isSubmitting = false;
                                        });
                                      }
                                    } catch (e) {
                                      setModalState(() {
                                        regError = _humanizeError(e);
                                        isSubmitting = false;
                                      });
                                    }
                                  },
                            style: ElevatedButton.styleFrom(
                              backgroundColor: Colors.transparent,
                              disabledBackgroundColor: Colors.transparent,
                              shadowColor: Colors.transparent,
                              surfaceTintColor: Colors.transparent,
                              foregroundColor: const Color(0xFF0D0C0A),
                              elevation: 0,
                              padding: const EdgeInsets.symmetric(vertical: 15),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(7),
                              ),
                            ),
                            child: isSubmitting
                                ? const SizedBox(
                                    height: 18,
                                    width: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Color(0xFF0D0C0A),
                                    ),
                                  )
                                : Text(
                                    'CREATE ACCOUNT',
                                    style: GoogleFonts.inter(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 13,
                                      letterSpacing: 2.0,
                                      color: const Color(0xFF0D0C0A),
                                    ),
                                  ),
                          ),
                        ),
                        const SizedBox(height: 6),
                        TextButton(
                          onPressed: () async {
                            final Uri url =
                                Uri.parse('${AppConfig.driverRegistrationUrl}?source=driver_app');
                            if (await canLaunchUrl(url)) {
                              await launchUrl(url, mode: LaunchMode.externalApplication);
                            }
                          },
                          child: Text(
                            'Or complete full document onboarding on Web Portal →',
                            style: GoogleFonts.inter(
                              color: Colors.white.withValues(alpha: 0.55),
                              fontSize: 12,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _showDriverOtpVerificationDialog(
    BuildContext parentContext, {
    required String email,
    required String phone,
  }) async {
    final otpCtrl = TextEditingController();
    bool isVerifying = false;
    bool isResending = false;
    String? otpError;
    String? otpNotice = 'A 6-digit verification code was sent to $email.';

    await showDialog<void>(
      context: parentContext,
      barrierDismissible: false,
      builder: (dialogCtx) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              backgroundColor: const Color(0xFF171614),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
                side: BorderSide(color: AppTheme.primaryColor.withValues(alpha: 0.35)),
              ),
              title: const Text(
                'Verify Driver Account',
                style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 18),
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (otpNotice != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Text(
                        otpNotice!,
                        style: const TextStyle(color: Color(0xFFD0C5AF), fontSize: 13),
                      ),
                    ),
                  TextField(
                    controller: otpCtrl,
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 20,
                      letterSpacing: 6,
                      fontWeight: FontWeight.bold,
                    ),
                    textAlign: TextAlign.center,
                    decoration: InputDecoration(
                      counterText: '',
                      hintText: '000000',
                      hintStyle: TextStyle(color: Colors.white.withValues(alpha: 0.25), letterSpacing: 6),
                      filled: true,
                      fillColor: const Color(0xFF0E0D0C),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(10),
                        borderSide: BorderSide(color: AppTheme.primaryColor.withValues(alpha: 0.4)),
                      ),
                    ),
                  ),
                  if (otpError != null) ...[
                    const SizedBox(height: 10),
                    Text(
                      otpError!,
                      style: const TextStyle(color: AppTheme.errorRed, fontSize: 12.5),
                      textAlign: TextAlign.center,
                    ),
                  ],
                  const SizedBox(height: 10),
                  TextButton(
                    onPressed: isResending
                        ? null
                        : () async {
                            setDialogState(() {
                              isResending = true;
                              otpError = null;
                            });
                            final resendRes = await ref
                                .read(authServiceProvider)
                                .resendOtp(identifier: email);
                            setDialogState(() {
                              isResending = false;
                              if (resendRes.error != null) {
                                otpError = resendRes.error;
                              } else {
                                otpNotice = 'A new 6-digit verification code has been sent.';
                              }
                            });
                          },
                    child: Text(
                      isResending ? 'Resending...' : 'Resend Verification Code',
                      style: const TextStyle(color: AppTheme.primaryColor, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: isVerifying ? null : () => Navigator.of(dialogCtx).pop(),
                  child: const Text('Cancel', style: TextStyle(color: Colors.white54)),
                ),
                ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppTheme.primaryColor,
                    foregroundColor: Colors.black,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
                  ),
                  onPressed: isVerifying
                      ? null
                      : () async {
                          final code = otpCtrl.text.trim();
                          if (code.length != 6) {
                            setDialogState(() => otpError = 'Please enter the 6-digit verification code.');
                            return;
                          }
                          setDialogState(() {
                            isVerifying = true;
                            otpError = null;
                          });
                          final verifyRes = await ref.read(authServiceProvider).verifyOtp(
                                identifier: email,
                                email: email,
                                phone: phone,
                                otpCode: code,
                              );
                          if (verifyRes.isSignedIn && verifyRes.token != null) {
                            await ref
                                .read(authProvider.notifier)
                                .setSession(verifyRes.token!, verifyRes.user);
                            if (dialogCtx.mounted) Navigator.of(dialogCtx).pop();
                            if (parentContext.mounted) {
                              Navigator.of(parentContext).pushReplacement(
                                MaterialPageRoute(builder: (_) => const MainShell()),
                              );
                            }
                          } else {
                            setDialogState(() {
                              isVerifying = false;
                              otpError = verifyRes.error ?? 'Invalid or expired verification code.';
                            });
                          }
                        },
                  child: Text(isVerifying ? 'Verifying...' : 'Verify Account'),
                ),
              ],
            );
          },
        );
      },
    );
    otpCtrl.dispose();
  }

  Widget _buildSaccoOptInCard({
    required bool isSelected,
    required VoidCallback onToggle,
    required VoidCallback onOpenTerms,
  }) {
    return CustomPaint(
      painter: _GradientBorderPainter(
        radius: 8,
        strokeWidth: 0.55,
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: isSelected
              ? [
                  const Color(0xFFF3D27A).withValues(alpha: 0.65),
                  AppTheme.primaryColor.withValues(alpha: 0.24),
                  Colors.white.withValues(alpha: 0.06),
                ]
              : [
                  Colors.white.withValues(alpha: 0.14),
                  Colors.white.withValues(alpha: 0.05),
                  Colors.white.withValues(alpha: 0.03),
                ],
        ),
      ),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOut,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(8),
          gradient: LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: isSelected
                ? [
                    const Color(0xFF1E1B13),
                    const Color(0xFF161513),
                    const Color(0xFF141416),
                  ]
                : [
                    const Color(0xFF17171A),
                    const Color(0xFF141416),
                  ],
          ),
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: onToggle,
            borderRadius: BorderRadius.circular(8),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7.5),
              child: Row(
                children: [
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    width: 2,
                    height: 14,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(1.5),
                      color: isSelected
                          ? AppTheme.primaryColor
                          : Colors.white.withValues(alpha: 0.14),
                      boxShadow: isSelected
                          ? [
                              BoxShadow(
                                color: AppTheme.primaryColor.withValues(alpha: 0.40),
                                blurRadius: 5,
                              ),
                            ]
                          : null,
                    ),
                  ),
                  const SizedBox(width: 9),
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    width: 16,
                    height: 16,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(4.5),
                      gradient: isSelected
                          ? const LinearGradient(
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                              colors: [
                                Color(0xFFF3D27A),
                                Color(0xFFD4AF37),
                              ],
                            )
                          : null,
                      color: isSelected ? null : Colors.transparent,
                      border: isSelected
                          ? null
                          : Border.all(
                              color: Colors.white.withValues(alpha: 0.26),
                              width: 0.6,
                            ),
                    ),
                    child: isSelected
                        ? const Icon(
                            Icons.check_rounded,
                            size: 11.5,
                            color: Color(0xFF0D0C0A),
                          )
                        : null,
                  ),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Text(
                      'Join Partner Sacco',
                      style: GoogleFonts.inter(
                        fontWeight: FontWeight.w600,
                        fontSize: 12.5,
                        color: isSelected
                            ? const Color(0xFFF3EFE6)
                            : Colors.white.withValues(alpha: 0.68),
                        letterSpacing: 0.25,
                      ),
                    ),
                  ),
                  Container(
                    width: 0.5,
                    height: 14,
                    color: Colors.white.withValues(alpha: 0.10),
                  ),
                  InkWell(
                    onTap: onOpenTerms,
                    borderRadius: BorderRadius.circular(6),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            'T&C',
                            style: GoogleFonts.inter(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: const Color(0xFFE8C868),
                              letterSpacing: 0.5,
                              decoration: TextDecoration.underline,
                              decorationColor: const Color(0x88E8C868),
                            ),
                          ),
                          const SizedBox(width: 3),
                          const Icon(
                            Icons.open_in_new_rounded,
                            size: 10,
                            color: Color(0xFFE8C868),
                          ),
                        ],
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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppTheme.darkBackground,
      body: Stack(
        children: [
          // Background Gradient
          Positioned.fill(
            child: Container(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    AppTheme.darkSurface,
                    AppTheme.darkBackground,
                  ],
                ),
              ),
            ),
          ),
          SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 400),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 32.0, vertical: 24.0),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const SizedBox(height: 20),
                        // Header Logo
                        Column(
                          children: [
                            Container(
                              padding: const EdgeInsets.all(4),
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                border: Border.all(color: AppTheme.primaryColor, width: 0.75),
                                boxShadow: [
                                  BoxShadow(
                                    color: AppTheme.primaryColor.withValues(alpha: 0.1),
                                    blurRadius: 30,
                                    spreadRadius: 2,
                                  )
                                ],
                              ),
                              child: ClipOval(
                                child: Image.asset(
                                  'assets/images/cabi_logo.png',
                                  width: 90,
                                  height: 90,
                                  fit: BoxFit.cover,
                                  errorBuilder: (context, error, stackTrace) =>
                                      const Icon(Icons.directions_car,
                                          color: AppTheme.primaryColor, size: 45),
                                ),
                              ),
                            ),
                            const SizedBox(height: 24),
                            const Text(
                              'CABI DRIVE',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: AppTheme.primaryColor,
                                fontWeight: FontWeight.bold,
                                fontSize: 24,
                                letterSpacing: 6.0,
                              ),
                            ),
                            const SizedBox(height: 12),
                            const Text(
                              'THE MARK OF A NEW DAWN',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: AppTheme.darkTextSecondary,
                                fontSize: 9,
                                letterSpacing: 2.5,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 60),

                        const Text(
                          'DRIVE WITH PRIDE',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 14,
                            fontWeight: FontWeight.bold,
                            letterSpacing: 2,
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Earn premium rewards on your own schedule',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: AppTheme.darkTextSecondary,
                            fontSize: 14,
                          ),
                        ),
                        const SizedBox(height: 36),

                        if (_errorMessage != null) ...[
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: AppTheme.errorRed.withValues(alpha: 0.08),
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(
                                color: AppTheme.errorRed.withValues(alpha: 0.35),
                                width: 0.25,
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                const Icon(
                                  Icons.error_outline_rounded,
                                  color: AppTheme.errorRed,
                                  size: 15,
                                ),
                                const SizedBox(width: 8),
                                Flexible(
                                  child: Text(
                                    _errorMessage!,
                                    style: GoogleFonts.inter(
                                      color: AppTheme.errorRed,
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w500,
                                    ),
                                    textAlign: TextAlign.center,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 14),
                        ],

                        // Inputs
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            TextFormField(
                              controller: _emailController,
                              keyboardType: TextInputType.emailAddress,
                              style: _fieldTextStyle(),
                              decoration: _modernFieldDecoration(
                                label: 'Email Address',
                                hint: 'driver@cabiafrica.com',
                                icon: Icons.mail_outline_rounded,
                              ),
                              validator: (value) =>
                                  value!.isEmpty || !value.contains('@')
                                      ? 'Invalid email address'
                                      : null,
                            ),
                            const SizedBox(height: 14),
                            TextFormField(
                              controller: _passwordController,
                              style: _fieldTextStyle(),
                              obscureText: _obscurePassword,
                              decoration: _modernFieldDecoration(
                                label: 'Password',
                                hint: '••••••••',
                                icon: Icons.lock_outline_rounded,
                                suffixIcon: IconButton(
                                  icon: Icon(
                                    _obscurePassword
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                    color: Colors.white.withValues(alpha: 0.38),
                                    size: 18,
                                  ),
                                  onPressed: () => setState(
                                      () => _obscurePassword = !_obscurePassword),
                                ),
                              ),
                              validator: (value) =>
                                  value!.isEmpty ? 'Password is required' : null,
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Flexible(
                              child: GestureDetector(
                                onTap: () => setState(() => _rememberMe = !_rememberMe),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    SizedBox(
                                      height: 22,
                                      width: 22,
                                      child: Checkbox(
                                        value: _rememberMe,
                                        onChanged: (val) => setState(
                                            () => _rememberMe = val ?? true),
                                        activeColor: AppTheme.primaryColor,
                                        checkColor: Colors.black,
                                        side: BorderSide(
                                          color: Colors.white.withValues(alpha: 0.28),
                                          width: 0.75,
                                        ),
                                        shape: RoundedRectangleBorder(
                                            borderRadius: BorderRadius.circular(5)),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Flexible(
                                      child: Text(
                                        "Remember Me",
                                        overflow: TextOverflow.ellipsis,
                                        style: GoogleFonts.inter(
                                          color: Colors.white.withValues(alpha: 0.6),
                                          fontSize: 12.5,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            Flexible(
                              child: TextButton(
                                onPressed: () {
                                  Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (context) => const ForgotPasswordScreen(),
                                    ),
                                  );
                                },
                                child: Text(
                                  'Forgot Password?',
                                  overflow: TextOverflow.ellipsis,
                                  style: GoogleFonts.inter(
                                    color: AppTheme.primaryColor.withValues(alpha: 0.9),
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 32),

                        if (_isLoading)
                          const Center(child: CircularProgressIndicator(color: AppTheme.primaryColor))
                        else
                          Container(
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(7),
                              gradient: const LinearGradient(
                                begin: Alignment.topLeft,
                                end: Alignment.bottomRight,
                                colors: [
                                  Color(0xFFF3D27A),
                                  Color(0xFFD4AF37),
                                  Color(0xFFB89028),
                                ],
                              ),
                              border: Border.all(
                                color: const Color(0x66FFF3C4),
                                width: 0.6,
                              ),
                              boxShadow: [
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
                              ],
                            ),
                            child: ElevatedButton(
                              onPressed: _signIn,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: Colors.transparent,
                                disabledBackgroundColor: Colors.transparent,
                                shadowColor: Colors.transparent,
                                surfaceTintColor: Colors.transparent,
                                foregroundColor: const Color(0xFF0D0C0A),
                                padding: const EdgeInsets.symmetric(vertical: 15),
                                shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(7)),
                                elevation: 0,
                              ),
                              child: Text('AUTHENTICATE',
                                  style: GoogleFonts.inter(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w800,
                                      letterSpacing: 2.2,
                                      color: const Color(0xFF0D0C0A))),
                            ),
                          ),

                        const SizedBox(height: 14),

                        Container(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(7),
                            gradient: const LinearGradient(
                              begin: Alignment.topLeft,
                              end: Alignment.bottomRight,
                              colors: [
                                Color(0xFF1D1B16),
                                Color(0xFF141416),
                              ],
                            ),
                            border: Border.all(
                              color: AppTheme.primaryColor.withValues(alpha: 0.40),
                              width: 0.6,
                            ),
                          ),
                          child: OutlinedButton(
                            onPressed: () => _showDriverRegistrationModal(context),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFFEBE4D4),
                              side: BorderSide.none,
                              padding: const EdgeInsets.symmetric(vertical: 15),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(7),
                              ),
                            ),
                            child: Text(
                              'CREATE ACCOUNT',
                              style: GoogleFonts.inter(
                                fontWeight: FontWeight.w700,
                                letterSpacing: 2.0,
                                fontSize: 12.5,
                                color: const Color(0xFFEBE4D4),
                              ),
                            ),
                          ),
                        ),

                        const SizedBox(height: 48),
                        Text(
                          'BY LOGGING IN OR REGISTERING, YOU AGREE TO OUR\nTERMS OF SERVICE AND PRIVACY POLICY.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Colors.white.withValues(alpha: 0.2),
                            fontSize: 9,
                            letterSpacing: 1,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 20),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  TextStyle _fieldTextStyle() {
    return GoogleFonts.inter(
      color: Colors.white,
      fontSize: 14.5,
      fontWeight: FontWeight.w500,
    );
  }

  InputDecoration _modernFieldDecoration({
    required String label,
    String? hint,
    IconData? icon,
    Widget? suffixIcon,
  }) {
    final radius = BorderRadius.circular(14);
    return InputDecoration(
      labelText: label,
      hintText: hint,
      labelStyle: GoogleFonts.inter(
        color: Colors.white.withValues(alpha: 0.50),
        fontSize: 13.5,
        fontWeight: FontWeight.w400,
      ),
      floatingLabelStyle: GoogleFonts.inter(
        color: AppTheme.primaryColor,
        fontSize: 12,
        fontWeight: FontWeight.w600,
      ),
      hintStyle: GoogleFonts.inter(
        color: Colors.white.withValues(alpha: 0.22),
        fontSize: 13.5,
      ),
      prefixIcon: icon != null
          ? Icon(icon, color: Colors.white.withValues(alpha: 0.38), size: 18)
          : null,
      prefixIconConstraints: icon != null
          ? const BoxConstraints(minWidth: 42, minHeight: 42)
          : null,
      suffixIcon: suffixIcon,
      filled: true,
      fillColor: const Color(0xFF1A1A1D),
      contentPadding: EdgeInsets.symmetric(
        horizontal: icon != null ? 14 : 16,
        vertical: 15,
      ),
      border: OutlineInputBorder(
        borderRadius: radius,
        borderSide: BorderSide(
          color: Colors.white.withValues(alpha: 0.11),
          width: 0.5,
        ),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: radius,
        borderSide: BorderSide(
          color: Colors.white.withValues(alpha: 0.11),
          width: 0.5,
        ),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: radius,
        borderSide: BorderSide(
          color: AppTheme.primaryColor.withValues(alpha: 0.9),
          width: 1.0,
        ),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: radius,
        borderSide: BorderSide(
          color: AppTheme.errorRed.withValues(alpha: 0.75),
          width: 0.75,
        ),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: radius,
        borderSide: const BorderSide(
          color: AppTheme.errorRed,
          width: 1.0,
        ),
      ),
      errorStyle: GoogleFonts.inter(
        color: AppTheme.errorRed,
        fontSize: 11.5,
      ),
    );
  }
}

class _GradientBorderPainter extends CustomPainter {
  final double radius;
  final double strokeWidth;
  final Gradient gradient;

  const _GradientBorderPainter({
    required this.radius,
    required this.strokeWidth,
    required this.gradient,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final rrect = RRect.fromRectAndRadius(
      rect.deflate(strokeWidth / 2),
      Radius.circular(radius),
    );
    final paint = Paint()
      ..shader = gradient.createShader(rect)
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth;
    canvas.drawRRect(rrect, paint);
  }

  @override
  bool shouldRepaint(covariant _GradientBorderPainter oldDelegate) {
    return oldDelegate.radius != radius ||
        oldDelegate.strokeWidth != strokeWidth ||
        oldDelegate.gradient != gradient;
  }
}

