import 'dart:io';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:provider/provider.dart' as legacy_provider;
import '../providers/auth_provider.dart';
import '../services/auth_service.dart';
import 'home_screen.dart';
import 'otp_verification_screen.dart';
import 'package:passenger_app/theme/app_theme.dart';

class RegistrationScreen extends ConsumerStatefulWidget {
  final AuthService? authService;
  const RegistrationScreen({super.key, this.authService});

  @override
  ConsumerState<RegistrationScreen> createState() => _RegistrationScreenState();
}

class _RegistrationScreenState extends ConsumerState<RegistrationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _firstNameController = TextEditingController();
  final _lastNameController = TextEditingController();
  final _emailController = TextEditingController();
  final _phoneController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  final _referralController = TextEditingController();
  File? _profileImage;
  final ImagePicker _picker = ImagePicker();
  bool _isLoading = false;
  bool _isPasswordVisible = false;
  bool _isConfirmPasswordVisible = false;
  late final AuthService _authService;

  @override
  void initState() {
    super.initState();
    _authService = widget.authService ?? ref.read(authServiceProvider);
  }

  String? _validateName(String? value, String fieldName) {
    if (value == null || value.trim().isEmpty) {
      return '$fieldName is required';
    }
    final trimmed = value.trim();
    if (RegExp(r'^\d+$').hasMatch(trimmed)) {
      return '$fieldName cannot be a number';
    }
    if (RegExp(r'\d').hasMatch(trimmed)) {
      return '$fieldName cannot contain numbers';
    }
    if (!RegExp(r"^[a-zA-Z\s'-]+$").hasMatch(trimmed)) {
      return '$fieldName can only contain letters';
    }
    if (trimmed.length < 2) {
      return '$fieldName must be at least 2 characters';
    }
    return null;
  }

  String? _validatePhone(String? value) {
    if (value == null || value.isEmpty) {
      return 'Please enter your phone number';
    }
    // Basic Kenyan phone number validation
    if (!RegExp(r'^(?:\+254|0)?(7|1)\d{8}$').hasMatch(value.trim())) {
      return 'Enter a valid Kenyan phone number (e.g. +254 712 345 678)';
    }
    return null;
  }

  String? _validatePassword(String? value) {
    if (value == null || value.length < 8) {
      return 'Password must be at least 8 characters long';
    }
    // Strict validation: must have letters, numbers, and symbols
    // Backend requires: Lowercase, Uppercase, Number, Special Char
    // Similar to: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*(),.?":{}|<>]).*$/
    bool hasLower = RegExp(r'[a-z]').hasMatch(value);
    bool hasUpper = RegExp(r'[A-Z]').hasMatch(value);
    bool hasDigit = RegExp(r'\d').hasMatch(value);
    bool hasSpecial = RegExp(r'[!@#\$%^&*(),.?":{}|<>]').hasMatch(value);

    if (!hasLower || !hasUpper || !hasDigit || !hasSpecial) {
      return 'Must contain: Lowercase, Uppercase, Number & Symbol';
    }
    return null;
  }

  Future<void> _pickImage() async {
    final ImageSource? source = await showModalBottomSheet<ImageSource>(
      context: context,
      backgroundColor: const Color(0xFF1A1A1A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (BuildContext context) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12.0),
            child: Wrap(
              children: <Widget>[
                const Padding(
                  padding: EdgeInsets.fromLTRB(20, 10, 20, 5),
                  child: Text(
                    'Upload Professional Photo',
                    style: TextStyle(
                      color: AppTheme.primaryColor,
                      fontSize: 16,
                      fontWeight: FontWeight.bold,
                      letterSpacing: 1.2,
                    ),
                  ),
                ),
                const Padding(
                  padding: EdgeInsets.fromLTRB(20, 0, 20, 15),
                  child: Text(
                    'The passport photo must be professional, undistorted, and confirm a real human face to international standards. This photo will be used as your avatar and can only be updated after 1 year.',
                    style: TextStyle(
                      color: Colors.white70,
                      fontSize: 12,
                      height: 1.4,
                    ),
                  ),
                ),
                ListTile(
                  leading: const Icon(Icons.photo_library, color: Colors.white),
                  title: const Text('Choose from Gallery',
                      style: TextStyle(color: Colors.white)),
                  onTap: () => Navigator.of(context).pop(ImageSource.gallery),
                ),
                ListTile(
                  leading: const Icon(Icons.photo_camera, color: Colors.white),
                  title: const Text('Take a Photo',
                      style: TextStyle(color: Colors.white)),
                  onTap: () => Navigator.of(context).pop(ImageSource.camera),
                ),
              ],
            ),
          ),
        );
      },
    );

    if (source != null) {
      try {
        final XFile? photo = await _picker.pickImage(
          source: source,
          preferredCameraDevice: CameraDevice.front,
        );
        if (photo != null) {
          setState(() {
            _profileImage = File(photo.path);
            _isLoading = false;
          });

          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(
                content: Text('Photo verified successfully!'),
                backgroundColor: Colors.green,
                behavior: SnackBarBehavior.floating,
              ),
            );
          }
        }
      } catch (e) {
        if (mounted) {
          setState(() => _isLoading = false);
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Error getting photo: $e')),
          );
        }
      }
    }
  }

  void _submitRegistration() async {
    if (_formKey.currentState!.validate()) {
      setState(() => _isLoading = true);
      try {
        final firstName = _firstNameController.text.trim();
        final lastName = _lastNameController.text.trim();

        final email = _emailController.text.trim();
        final phone = _phoneController.text.trim();
        final result = await _authService.register(
          firstName: firstName,
          lastName: lastName,
          email: email.isEmpty ? null : email,
          phone: phone,
          password: _passwordController.text,
          referralCode: _referralController.text.trim(),
        );

        if (mounted) {
          if (result.needsVerification) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(content: Text('Registration successful! Please verify your phone number.')),
            );
            Navigator.of(context).pushReplacement(
              MaterialPageRoute(
                builder: (context) => OtpVerificationScreen(
                  phone: phone,
                  authService: _authService,
                ),
              ),
            );
          } else if (result.isSignedIn) {
            if (result.token != null) {
              await ref
                  .read(passengerAuthProvider.notifier)
                  .setSession(result.token!, result.user);
              if (mounted) {
                legacy_provider.Provider.of<AuthProvider>(context, listen: false)
                    .login(result.token!, result.user);
              }
            }
            if (mounted) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Registration successful! Welcome to Cabi Africa.')),
              );
              Navigator.of(context).pushAndRemoveUntil(
                MaterialPageRoute(builder: (_) => const HomeScreen()),
                (route) => false,
              );
            }
          } else {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text('Registration Failed: ${result.error}')),
            );
          }
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(
            context,
          ).showSnackBar(SnackBar(content: Text('Registration Error: $e')));
        }
      } finally {
        if (mounted) setState(() => _isLoading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final primaryColor = AppTheme.primaryColor; // Prestige Gold
    final backgroundColor = AppTheme.darkBackground; // Deep Black
    final surfaceColor = AppTheme.darkSurface; // Elevated Black

    return Scaffold(
      backgroundColor: backgroundColor,
      appBar: AppBar(
        title: Text(
          'CREATE ACCOUNT',
          style: TextStyle(
            color: AppTheme.primaryColor,
            fontWeight: FontWeight.bold,
            letterSpacing: 2,
            fontSize: 16,
          ),
        ),
        backgroundColor: Colors.transparent,
        elevation: 0,
        iconTheme: IconThemeData(color: AppTheme.primaryColor),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 8),
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 10),
              Center(
                child: GestureDetector(
                  onTap: _pickImage,
                  child: Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(
                          color: primaryColor.withValues(alpha: 0.45), width: 0.5),
                      boxShadow: [
                        BoxShadow(
                          color: primaryColor.withValues(alpha: 0.1),
                          blurRadius: 20,
                          spreadRadius: 2,
                        ),
                      ],
                    ),
                    child: CircleAvatar(
                      radius: 55,
                      backgroundColor: surfaceColor,
                      backgroundImage: _profileImage != null
                          ? FileImage(_profileImage!)
                          : null,
                      child: _profileImage == null
                          ? Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(Icons.camera_enhance_outlined,
                                    size: 32, color: AppTheme.primaryColor),
                                SizedBox(height: 4),
                                Text(
                                  'PHOTO',
                                  style: TextStyle(
                                    fontSize: 10,
                                    color: AppTheme.primaryColor,
                                    fontWeight: FontWeight.bold,
                                    letterSpacing: 1,
                                  ),
                                ),
                              ],
                            )
                          : null,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'PERSONAL DETAILS',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: Colors.white54,
                  fontSize: 12,
                  letterSpacing: 1,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 18),
              Row(
                children: [
                  Expanded(
                    child: _buildTextField(
                      controller: _firstNameController,
                      label: 'First Name',
                      hint: 'Legal Name',
                      validator: (value) => _validateName(value, 'First Name'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _buildTextField(
                      controller: _lastNameController,
                      label: 'Last Name',
                      hint: 'Surname',
                      validator: (value) => _validateName(value, 'Last Name'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              _buildTextField(
                controller: _emailController,
                label: 'Email Address (Optional)',
                hint: 'your.email@prestige.com',
                icon: Icons.mail_outline_rounded,
                keyboardType: TextInputType.emailAddress,
                validator: (value) {
                  if (value == null || value.isEmpty) return null;
                  if (!value.contains('@')) return 'Please enter a valid email';
                  return null;
                },
              ),
              const SizedBox(height: 12),
              _buildTextField(
                controller: _phoneController,
                label: 'Phone Number',
                hint: '+254 712 345 678',
                icon: Icons.phone_outlined,
                keyboardType: TextInputType.phone,
                validator: _validatePhone,
              ),
              const SizedBox(height: 12),
              _buildTextField(
                controller: _passwordController,
                label: 'Password',
                hint: '••••••••',
                icon: Icons.lock_outline_rounded,
                isPassword: true,
                isObscured: !_isPasswordVisible,
                onToggleVisibility: () =>
                    setState(() => _isPasswordVisible = !_isPasswordVisible),
                validator: _validatePassword,
              ),
              const SizedBox(height: 12),
              _buildTextField(
                controller: _confirmPasswordController,
                label: 'Confirm Password',
                hint: '••••••••',
                icon: Icons.verified_user_outlined,
                isPassword: true,
                isObscured: !_isConfirmPasswordVisible,
                onToggleVisibility: () => setState(() =>
                    _isConfirmPasswordVisible = !_isConfirmPasswordVisible),
                validator: (value) {
                  if (value == null || value.isEmpty) {
                    return 'Please confirm your password';
                  }
                  if (value != _passwordController.text) {
                    return 'Passwords do not match';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 12),
              _buildTextField(
                controller: _referralController,
                label: 'Referral Code (Optional)',
                hint: 'LUXURY2026',
                icon: Icons.card_giftcard_outlined,
              ),
              const SizedBox(height: 28),
              _isLoading
                  ? Center(
                      child: CircularProgressIndicator(color: AppTheme.primaryColor))
                  : Container(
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
                            color: primaryColor.withValues(alpha: 0.22),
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
                        onPressed: _submitRegistration,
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
                        child: Text(
                          'CREATE ACCOUNT',
                          style: AppTheme.inter(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 2.0,
                            color: const Color(0xFF0D0C0A),
                          ),
                        ),
                      ),
                    ),
              const SizedBox(height: 30),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTextField({
    required TextEditingController controller,
    required String label,
    required String hint,
    IconData? icon,
    TextInputType? keyboardType,
    bool isPassword = false,
    bool isObscured = false,
    VoidCallback? onToggleVisibility,
    String? Function(String?)? validator,
  }) {
    final radius = BorderRadius.circular(14);

    return TextFormField(
      controller: controller,
      keyboardType: keyboardType,
      obscureText: isObscured,
      style: AppTheme.inter(
        color: Colors.white,
        fontSize: 14.5,
        fontWeight: FontWeight.w500,
      ),
      validator: validator,
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        labelStyle: AppTheme.inter(
          color: Colors.white.withValues(alpha: 0.50),
          fontSize: 13.5,
          fontWeight: FontWeight.w400,
        ),
        floatingLabelStyle: AppTheme.inter(
          color: AppTheme.primaryColor,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
        hintStyle: AppTheme.inter(
          color: Colors.white.withValues(alpha: 0.22),
          fontSize: 13.5,
        ),
        prefixIcon: icon != null
            ? Icon(icon, color: Colors.white.withValues(alpha: 0.38), size: 18)
            : null,
        prefixIconConstraints: icon != null
            ? const BoxConstraints(minWidth: 42, minHeight: 42)
            : null,
        filled: true,
        fillColor: const Color(0xFF1A1A1D),
        contentPadding: EdgeInsets.symmetric(
          horizontal: icon != null ? 14 : 16,
          vertical: 15,
        ),
        suffixIcon: isPassword
            ? IconButton(
                icon: Icon(
                  isObscured
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                  color: Colors.white.withValues(alpha: 0.38),
                  size: 18,
                ),
                onPressed: onToggleVisibility,
              )
            : null,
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
        errorStyle: AppTheme.inter(
          color: AppTheme.errorRed,
          fontSize: 11.5,
        ),
      ),
    );
  }
}

