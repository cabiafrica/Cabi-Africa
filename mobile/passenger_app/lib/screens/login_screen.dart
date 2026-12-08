import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:provider/provider.dart' as legacy_provider;
import '../providers/auth_provider.dart';
import '../theme/app_theme.dart';
import '../widgets/primary_button.dart';
import 'home_screen.dart';
import 'registration_screen.dart';
import 'forgot_password_screen.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _identifierController =
      TextEditingController(); // Replaces _emailController
  final _passwordController = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  bool _isLoading = false;
  bool _obscurePassword = true;
  bool _rememberMe = true;
  String? _errorMessage;

  String _humanizeError(dynamic error) {
    final err = error.toString().toLowerCase();

    // Connection errors (technical indicators) - check first for speed
    if (err.contains('connection error') ||
        err.contains('failed host lookup') ||
        err.contains('socketexception') ||
        err.contains('errno 111') ||
        err.contains('connection refused') ||
        err.contains('network is unreachable')) {
      return "Unable to connect to Cabi servers. Please check your internet connection and try again.";
    }

    // Timeout errors
    if (err.contains('timeout')) {
      return "The request is taking too long. Please check your signal and try again.";
    }

    // Credential errors
    if (err.contains('invalid credentials') ||
        err.contains('invalid login credentials') ||
        err.contains('credentials mismatch') ||
        err.contains('incorrect') ||
        err.contains('wrong password') ||
        err.contains('401') ||
        err.contains('unauthorized')) {
      return "Credentials mismatch";
    }

    // Verification errors
    if (err.contains('email not confirmed') || err.contains('not verified')) {
      return "Your account is not yet active. Please check your email or phone for verification.";
    }

    // General/Server errors
    if (err.contains('500') || err.contains('internalservererror')) {
      return "Something went wrong on our end. Please try again shortly.";
    }

    // Default: Strip technical prefix if it exists
    String cleanMessage = error
        .toString()
        .replaceFirst(RegExp(r'Exception: ', caseSensitive: false), '');

    if (cleanMessage.length < 5 || cleanMessage.contains('{')) {
      return "An unexpected error occurred. Please try again.";
    }

    return cleanMessage;
  }

  Future<void> _authenticate() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    try {
      // Use the updated auth notifier which now takes 'identifier'
      await ref.read(passengerAuthProvider.notifier).login(
            _identifierController.text.trim(),
            _passwordController.text,
            rememberMe: _rememberMe,
          );
      if (mounted) {
        final authState = ref.read(passengerAuthProvider);
        if (authState is Authenticated) {
          legacy_provider.Provider.of<AuthProvider>(context, listen: false)
              .login(authState.token, authState.user);
        }
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(builder: (_) => const HomeScreen()),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _errorMessage = _humanizeError(e));
      }
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final primaryColor = AppTheme.primaryColor;
    final backgroundColor = AppTheme.obsidianCanvas;

    return Scaffold(
      backgroundColor: backgroundColor,
      body: LayoutBuilder(
        builder: (context, constraints) {
          return SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                minHeight: constraints.maxHeight,
              ),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 400),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 20, vertical: 40),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 24, vertical: 32),
                      decoration: BoxDecoration(
                        color: const Color(0xFF141416),
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(
                            color: AppTheme.outlineGold.withValues(alpha: 0.45),
                            width: 0.5),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.45),
                            blurRadius: 28,
                            offset: const Offset(0, 12),
                          ),
                        ],
                      ),
                      child: Form(
                        key: _formKey,
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            // Cabi Emblem
                            Center(
                              child: Container(
                                height: 78,
                                width: 78,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: AppTheme.obsidianCanvas,
                                  border: Border.all(
                                      color: AppTheme.executiveGold, width: 1.0),
                                  boxShadow: [
                                    BoxShadow(
                                      color:
                                          primaryColor.withValues(alpha: 0.22),
                                      blurRadius: 22,
                                      spreadRadius: 1,
                                    ),
                                  ],
                                ),
                                child: ClipOval(
                                  child: Image.asset(
                                    'assets/images/cabi_logo.png',
                                    fit: BoxFit.cover,
                                    errorBuilder: (context, error, stackTrace) =>
                                        Icon(Icons.local_taxi,
                                            color: primaryColor, size: 30),
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 18),
                            Center(
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 10, vertical: 4),
                                decoration: BoxDecoration(
                                  color: AppTheme.primaryContainer,
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(
                                      color: AppTheme.outlineGold, width: 0.5),
                                ),
                                child: Text(
                                  'CABI GO PASSENGER',
                                  style: AppTheme.inter(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w700,
                                    letterSpacing: 1.4,
                                    color: primaryColor,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 14),
                            Text(
                              'Welcome Back',
                              textAlign: TextAlign.center,
                              style: AppTheme.inter(
                                fontSize: 26,
                                fontWeight: FontWeight.w800,
                                color: Colors.white,
                                letterSpacing: -0.4,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'Where will you go today?',
                              textAlign: TextAlign.center,
                              style: AppTheme.inter(
                                fontSize: 14,
                                color: AppTheme.darkTextSecondary,
                              ),
                            ),
                            const SizedBox(height: 24),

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
                                        textAlign: TextAlign.center,
                                        style: AppTheme.inter(
                                          color: AppTheme.errorRed,
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w500,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 14),
                            ],

                            // Identifier Input (Email or Phone)
                            TextFormField(
                              controller: _identifierController,
                              keyboardType: TextInputType.text,
                              decoration: _buildInputDecoration(
                                label: 'Email or Phone Number',
                                hint: 'you@example.com or +254...',
                                icon: Icons.person_outline_rounded,
                                primaryColor: primaryColor,
                              ),
                              style: AppTheme.inter(
                                color: Colors.white,
                                fontSize: 14.5,
                                fontWeight: FontWeight.w500,
                              ),
                              validator: (value) {
                                if (value == null || value.isEmpty) {
                                  return 'Please enter your email or phone number';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 14),

                            // Password Input
                            TextFormField(
                              controller: _passwordController,
                              obscureText: _obscurePassword,
                              decoration: _buildInputDecoration(
                                label: 'Password',
                                hint: '••••••••',
                                icon: Icons.lock_outline_rounded,
                                primaryColor: primaryColor,
                                suffixIcon: IconButton(
                                  icon: Icon(
                                    _obscurePassword
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                    color: Colors.white.withValues(alpha: 0.38),
                                    size: 18,
                                  ),
                                  onPressed: () => setState(() =>
                                      _obscurePassword = !_obscurePassword),
                                ),
                              ),
                              style: AppTheme.inter(
                                color: Colors.white,
                                fontSize: 14.5,
                                fontWeight: FontWeight.w500,
                              ),
                              validator: (value) =>
                                  (value == null || value.length < 6)
                                      ? 'Password must be at least 6 characters'
                                      : null,
                            ),
                            const SizedBox(height: 12),

                            // Remember Me & Forgot Password
                            Wrap(
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    SizedBox(
                                      height: 24,
                                      width: 24,
                                      child: Checkbox(
                                        value: _rememberMe,
                                        onChanged: (val) => setState(
                                            () => _rememberMe = val ?? true),
                                        activeColor: primaryColor,
                                        checkColor: Colors.black,
                                        side: BorderSide(
                                            color: Colors.white.withValues(alpha: 0.28),
                                            width: 0.75),
                                        shape: RoundedRectangleBorder(
                                            borderRadius:
                                                BorderRadius.circular(5)),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    GestureDetector(
                                      onTap: () => setState(
                                          () => _rememberMe = !_rememberMe),
                                      child: Text(
                                        'Remember Me',
                                        style: AppTheme.inter(
                                            color: AppTheme.darkTextSecondary,
                                            fontSize: 13),
                                      ),
                                    ),
                                  ],
                                ),
                                TextButton(
                                  onPressed: () {
                                    Navigator.push(
                                      context,
                                      MaterialPageRoute(
                                        builder: (context) =>
                                            const ForgotPasswordScreen(),
                                      ),
                                    );
                                  },
                                  child: Text('Forgot Password?',
                                      style: AppTheme.inter(
                                          color: primaryColor,
                                          fontWeight: FontWeight.w600,
                                          fontSize: 13)),
                                ),
                              ],
                            ),

                            const SizedBox(height: 24),

                            // Stitch #F59E0B Amber CTA
                            PrimaryButton(
                              label: 'AUTHENTICATE',
                              isLoading: _isLoading,
                              onPressed: _authenticate,
                            ),

                            const SizedBox(height: 22),
                            Wrap(
                              alignment: WrapAlignment.center,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                Text("Don't have an account? ",
                                    style: AppTheme.inter(
                                        color: AppTheme.darkTextSecondary,
                                        fontSize: 13)),
                                TextButton(
                                  onPressed: () {
                                    Navigator.push(
                                        context,
                                        MaterialPageRoute(
                                            builder: (_) =>
                                                const RegistrationScreen()));
                                  },
                                  child: Text('Sign Up',
                                      style: AppTheme.inter(
                                          color: primaryColor,
                                          fontWeight: FontWeight.w700,
                                          fontSize: 13)),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  InputDecoration _buildInputDecoration({
    required String label,
    String? hint,
    required IconData icon,
    required Color primaryColor,
    Widget? suffixIcon,
  }) {
    final radius = BorderRadius.circular(14);
    return InputDecoration(
      labelText: label,
      hintText: hint,
      labelStyle: AppTheme.inter(
        color: Colors.white.withValues(alpha: 0.50),
        fontSize: 13.5,
        fontWeight: FontWeight.w400,
      ),
      floatingLabelStyle: AppTheme.inter(
        color: primaryColor,
        fontSize: 12,
        fontWeight: FontWeight.w600,
      ),
      hintStyle: AppTheme.inter(
        color: Colors.white.withValues(alpha: 0.22),
        fontSize: 13.5,
      ),
      prefixIcon: Icon(
        icon,
        color: Colors.white.withValues(alpha: 0.38),
        size: 18,
      ),
      prefixIconConstraints: const BoxConstraints(minWidth: 42, minHeight: 42),
      suffixIcon: suffixIcon,
      filled: true,
      fillColor: const Color(0xFF1A1A1D),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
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
          color: primaryColor.withValues(alpha: 0.9),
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
      errorStyle: AppTheme.inter(
        color: AppTheme.errorRed,
        fontSize: 11.5,
      ),
    );
  }
}

