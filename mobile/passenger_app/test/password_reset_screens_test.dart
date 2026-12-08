import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:passenger_app/screens/forgot_password_screen.dart';
import 'package:passenger_app/screens/reset_password_screen.dart';
import 'package:passenger_app/theme/app_theme.dart';

void main() {
  setUpAll(() {
    AppTheme.useGoogleFonts = false;
  });

  group('Passenger ForgotPasswordScreen & ResetPasswordScreen', () {
    testWidgets('validates empty/invalid input and accepts @cabi.africa emails', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: const ForgotPasswordScreen(),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('ACCOUNT RECOVERY'), findsOneWidget);
      expect(find.text('SEND RESET CODE'), findsOneWidget);

      // 1. Empty submission shows required error
      await tester.tap(find.text('SEND RESET CODE'));
      await tester.pumpAndSettle();
      expect(find.text('Please enter your email or phone number'), findsOneWidget);

      // 2. Invalid identifier shows validation error
      await tester.enterText(find.byType(TextFormField), 'not-an-email');
      await tester.tap(find.text('SEND RESET CODE'));
      await tester.pumpAndSettle();
      expect(find.text('Enter a valid email address or phone number'), findsOneWidget);

      // 3. @cabi.africa (6-char TLD) passes client validation and forwards identifier to ResetPasswordScreen
      await tester.enterText(find.byType(TextFormField), 'rider@cabi.africa');
      await tester.tap(find.text('Already have a verification code?'));
      await tester.pumpAndSettle();

      expect(find.byType(ResetPasswordScreen), findsOneWidget);
      expect(find.text('SET NEW PASSWORD'), findsOneWidget);
      expect(find.text('rider@cabi.africa'), findsOneWidget);
    });

    testWidgets('ResetPasswordScreen enforces 6-digit OTP identifier, strong password, and confirm match', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.darkTheme,
          home: const ResetPasswordScreen(),
        ),
      );
      await tester.pumpAndSettle();

      final fields = find.byType(TextFormField);
      expect(fields, findsNWidgets(4));

      // Enter 6-digit OTP without identifier, weak password, mismatched confirm
      await tester.enterText(fields.at(1), '123456');
      await tester.enterText(fields.at(2), 'weak12');
      await tester.enterText(fields.at(3), 'different');

      await tester.ensureVisible(find.text('UPDATE PASSWORD'));
      await tester.tap(find.text('UPDATE PASSWORD'));
      await tester.pumpAndSettle();

      expect(find.text('Enter the email or phone used to request the 6-digit code'), findsOneWidget);
      expect(find.text('Password must be at least 8 characters'), findsOneWidget);
      expect(find.text('Passwords do not match'), findsOneWidget);

      // Enter valid strong password without symbol -> caught by policy regex
      await tester.enterText(fields.at(0), 'rider@cabi.africa');
      await tester.enterText(fields.at(2), 'StrongPass12');
      await tester.enterText(fields.at(3), 'StrongPass12');

      await tester.tap(find.text('UPDATE PASSWORD'));
      await tester.pumpAndSettle();

      expect(find.text('Include uppercase, lowercase, number, and symbol'), findsOneWidget);
    });
  });
}
