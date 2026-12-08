import React, { useState } from 'react';
import {
  Box,
  Button,
  TextField,
  Typography,
  Paper,
  CircularProgress,
  Alert,
  Link,
} from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { requestPasswordReset } from './api/authService';

export const ForgotPasswordPage = () => {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const response = await requestPasswordReset(email.trim());
      setSuccessMessage(
        response?.message ||
          'If an account with that email exists, a password reset link and 6-digit code have been sent.'
      );
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 429) {
        setError('Too many reset requests. Please wait a minute and try again.');
      } else {
        // Uniform response to prevent account enumeration
        setSuccessMessage(
          'If an account with that email exists, a password reset link and 6-digit code have been sent.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
      }}
    >
      <Paper
        component="form"
        onSubmit={handleSubmit}
        sx={{ p: 4, display: 'flex', flexDirection: 'column', gap: 2, width: '100%', maxWidth: '400px' }}
      >
        <Typography variant="h4" component="h1" gutterBottom textAlign="center">
          Reset Password
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {successMessage ? (
          <>
            <Alert severity="success">{successMessage}</Alert>
            <Button
              component={RouterLink}
              to={`/reset-password?email=${encodeURIComponent(email.trim())}`}
              variant="outlined"
              fullWidth
            >
              Enter Verification Code
            </Button>
          </>
        ) : (
          <>
            <Typography variant="body2" color="text.secondary" textAlign="center">
              Enter your email address and we will send you a link to reset your password.
            </Typography>
            <TextField
              label="Email Address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              fullWidth
            />
          </>
        )}
        <Button type="submit" variant="contained" fullWidth disabled={loading || !!successMessage} sx={{ mt: 2 }}>
          {loading ? <CircularProgress size={24} /> : 'Send Reset Link'}
        </Button>
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
          <Link component={RouterLink} to="/login" variant="body2">
            Back to Login
          </Link>
        </Box>
      </Paper>
    </Box>
  );
};