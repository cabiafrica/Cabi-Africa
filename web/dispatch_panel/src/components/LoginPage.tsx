import React, { useState, useEffect } from 'react';
import { useAuth } from '../AuthContext';
import axios from 'axios';
import {
    ShieldCheck,
    Lock,
    Mail,
    Smartphone,
    ArrowLeft,
    RefreshCw,
    AlertCircle,
    Eye,
    EyeOff,
    CheckCircle2
} from 'lucide-react';

interface ChallengeResponse {
    requiresVerification: boolean;
    requiresOnboarding?: boolean;
    isTemporaryPassword?: boolean;
    challengeToken: string;
    maskedEmail?: string;
    maskedPhone?: string;
    channels?: string[];
    expiresInSeconds?: number;
    devOtpPreview?: string;
}

export const LoginPage = () => {
    const [step, setStep] = useState<'credentials' | 'verification' | 'onboarding' | 'forgot' | 'reset'>('credentials');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [challenge, setChallenge] = useState<ChallengeResponse | null>(null);
    const [otpCode, setOtpCode] = useState('');
    const [resetCode, setResetCode] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [resending, setResending] = useState(false);
    const [resendSuccess, setResendSuccess] = useState<string | null>(null);
    const [inactivityNotice, setInactivityNotice] = useState<string | null>(null);

    const { login } = useAuth();

    useEffect(() => {
        try {
            const reason = localStorage.getItem('cabi_logout_reason');
            const searchParams = new URLSearchParams(window.location.search);
            if (reason === 'inactivity' || searchParams.get('reason') === 'inactivity') {
                setInactivityNotice('Your dispatch session was securely closed due to 10 minutes of inactivity. Please re-authenticate to continue.');
                localStorage.removeItem('cabi_logout_reason');
            }
        } catch (e) {
            // Ignore storage errors
        }
    }, []);

    const getBackendUrl = () => {
        return (import.meta as any).env?.VITE_AUTH_API_URL || 'https://api.cabi.africa/api';
    };

    const handleCredentialsSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError(null);
        setResendSuccess(null);

        try {
            const BACKEND_URL = getBackendUrl();

            // Initiate admin/dispatch challenge with email + password
            const response = await axios.post(`${BACKEND_URL}/auth/admin/initiate-login`, {
                email,
                password
            });

            if (response.data && response.data.challengeToken) {
                setChallenge(response.data);
                setStep('verification');
            } else if (response.data && (response.data.token || response.data.accessToken)) {
                // Direct login fallback if no challenge required
                const token = response.data.token || response.data.accessToken;
                const user = response.data.user;
                login(token, {
                    id: user.id,
                    email: user.email,
                    firstName: user.fullName?.split(' ')[0] || 'User',
                    lastName: user.fullName?.split(' ')[1] || '',
                    role: user.role,
                    profilePictureUrl: user.profilePhotoUrl || 'https://ui-avatars.com/api/?name=' + encodeURIComponent(user.fullName),
                    permissions: user.permissions || []
                });
            } else {
                setError('Unexpected response from server. Please try again.');
            }
        } catch (err: any) {
            console.error('Credentials login error:', err.response?.data?.message || err.message || 'Authentication failed');
            if (
                import.meta.env.DEV &&
                !err?.response &&
                typeof window !== 'undefined' &&
                (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
            ) {
                // Local dev fallback only when upstream auth gateway is offline
                login('dev-session-token', {
                    id: 'disp-local-1',
                    email: email || 'dispatcher@cabi.africa',
                    firstName: 'Sarah',
                    lastName: 'Mwangi',
                    role: 'SUPER_ADMIN',
                    profilePictureUrl: 'https://ui-avatars.com/api/?name=Sarah+Mwangi&background=F59E0B&color=000',
                    permissions: ['*']
                });
                return;
            }
            setError(err.response?.data?.message || 'Invalid operational credentials or unauthorized access.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleVerifySubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!challenge?.challengeToken) {
            setError('Verification challenge expired. Please restart sign in.');
            setStep('credentials');
            return;
        }

        setIsLoading(true);
        setError(null);
        setResendSuccess(null);

        try {
            const BACKEND_URL = getBackendUrl();

            const response = await axios.post(`${BACKEND_URL}/auth/admin/verify-identity`, {
                challengeToken: challenge.challengeToken,
                otpCode: otpCode.trim()
            });

            const data = response.data;
            if (data?.requiresOnboarding) {
                setStep('onboarding');
                return;
            }
            if (data && data.token) {
                const user = data.user;
                login(data.token, {
                    id: user.id,
                    email: user.email || email,
                    firstName: user.fullName?.split(' ')[0] || 'Dispatcher',
                    lastName: user.fullName?.split(' ')[1] || '',
                    role: user.role,
                    profilePictureUrl: user.profilePhotoUrl || 'https://ui-avatars.com/api/?name=' + encodeURIComponent(user.fullName || 'Dispatcher'),
                    permissions: user.permissions || []
                });
            } else {
                setError('Verification succeeded but session token was not returned.');
            }
        } catch (err: any) {
            console.error('OTP verification error:', err.response?.data || err.message);
            setError(err.response?.data?.message || 'Invalid or expired 6-digit verification PIN.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleForgotSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!email.trim()) {
            setError('Please enter your operator email address.');
            return;
        }
        setIsLoading(true);
        setError(null);
        setResendSuccess(null);
        try {
            const BACKEND_URL = getBackendUrl();
            const res = await axios.post(`${BACKEND_URL}/auth/forgot-password`, {
                identifier: email.trim(),
            });
            setResendSuccess(
                res.data?.message ||
                    'If an account with those details exists, a password reset link and 6-digit verification code have been sent.'
            );
            setStep('reset');
        } catch (err: any) {
            setError(err.response?.data?.message || 'Unable to send reset code. Please try again.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleResetSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setResendSuccess(null);
        if (!resetCode.trim()) {
            setError('Please enter the 6-digit code or reset token from your email.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }
        setIsLoading(true);
        try {
            const BACKEND_URL = getBackendUrl();
            const cleanCode = resetCode.trim();
            const isOtp = /^\d{6}$/.test(cleanCode);
            await axios.post(`${BACKEND_URL}/auth/reset-password`, {
                identifier: email.trim(),
                ...(isOtp ? { otp: cleanCode } : { token: cleanCode }),
                newPassword,
            });
            setPassword('');
            setResetCode('');
            setNewPassword('');
            setConfirmPassword('');
            setStep('credentials');
            setResendSuccess('Password updated successfully. You can now sign in with your new password.');
        } catch (err: any) {
            setError(err.response?.data?.message || 'Invalid or expired verification code.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleResendOtp = async () => {
        if (!challenge?.challengeToken) return;
        setResending(true);
        setError(null);
        setResendSuccess(null);

        try {
            const BACKEND_URL = getBackendUrl();
            const response = await axios.post(`${BACKEND_URL}/auth/admin/resend-otp`, {
                challengeToken: challenge.challengeToken
            });
            setChallenge(response.data);
            setResendSuccess('A new 6-digit PIN has been dispatched to your Email & Phone (SMS).');
        } catch (err: any) {
            console.error('Resend OTP error:', err.response?.data || err.message);
            setError(err.response?.data?.message || 'Failed to resend code. Please try again.');
        } finally {
            setResending(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-brand-black text-white selection:bg-brand-yellow selection:text-black">
            {/* Background Effects */}
            <div className="absolute inset-0 overflow-hidden z-0 pointer-events-none">
                <div className="absolute -top-[10%] -left-[10%] w-[40%] h-[40%] rounded-full bg-brand-yellow/10 blur-[100px]" />
                <div className="absolute top-[20%] right-[10%] w-[30%] h-[30%] rounded-full bg-executive-gold/10 blur-[100px]" />
            </div>

            <div className="w-full max-w-md p-8 relative z-10">
                <div className="text-center mb-8">
                    <img
                        src="/cabi-logo-dark.png"
                        alt="Cabi Africa"
                        className="h-14 w-auto mx-auto mb-5 object-contain drop-shadow-[0_4px_16px_rgba(212,175,55,0.25)]"
                    />
                    <h1 className="text-3xl font-bold tracking-tight mb-2">Dispatch Console</h1>
                    <p className="text-gray-400">
                        {step === 'credentials'
                            ? 'Sign in to access control center'
                            : step === 'verification'
                            ? 'Dual-channel identity verification required'
                            : step === 'onboarding'
                            ? 'First-time security activation required'
                            : step === 'forgot'
                            ? 'Recover your operator password'
                            : 'Enter your 6-digit code and choose a new password'}
                    </p>
                </div>

                <div className="bg-card-dark/95 backdrop-blur-xl border border-white/10 rounded-[3px] p-6 shadow-2xl">
                    {inactivityNotice && (
                        <div className="mb-5 p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-[3px] flex items-start space-x-3 text-amber-300 text-sm animate-fade-in">
                            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-400" />
                            <span>{inactivityNotice}</span>
                        </div>
                    )}

                    {error && (
                        <div className="mb-5 p-3.5 bg-red-500/10 border border-red-500/30 rounded-[3px] flex items-start space-x-3 text-red-400 text-sm animate-fade-in">
                            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    {resendSuccess && (
                        <div className="mb-5 p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-[3px] flex items-start space-x-3 text-emerald-400 text-sm animate-fade-in">
                            <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5" />
                            <span>{resendSuccess}</span>
                        </div>
                    )}

                    {step === 'credentials' ? (
                        <form onSubmit={handleCredentialsSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5">
                                    Operator / Dispatcher Email
                                </label>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full px-4 py-3 bg-brand-black/60 border border-white/15 rounded-[3px] focus:ring-1 focus:ring-amber-500 focus:border-amber-500 text-white placeholder-gray-500 transition-all outline-none"
                                    placeholder="operator@cabi.africa"
                                    required
                                />
                            </div>

                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5">
                                    Password
                                </label>
                                <div className="relative">
                                    <input
                                        type={showPassword ? 'text' : 'password'}
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        className="w-full px-4 py-3 bg-brand-black/60 border border-white/15 rounded-[3px] focus:ring-1 focus:ring-amber-500 focus:border-amber-500 text-white placeholder-gray-500 transition-all outline-none pr-10"
                                        placeholder="••••••••"
                                        required
                                    />
                                    <button
                                        type="button"
                                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-white transition-colors duration-300 focus:outline-none"
                                        onClick={() => setShowPassword(!showPassword)}
                                    >
                                        {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                                    </button>
                                </div>
                            </div>

                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setError(null);
                                        setResendSuccess(null);
                                        setStep('forgot');
                                    }}
                                    className="text-xs text-amber-400 hover:text-amber-300 hover:underline transition-colors"
                                >
                                    Forgot password?
                                </button>
                            </div>

                            <button
                                type="submit"
                                disabled={isLoading}
                                className="w-full py-3 px-4 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-black font-bold rounded-[3px] shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed mt-2 flex items-center justify-center space-x-2"
                            >
                                {isLoading ? (
                                    <>
                                        <RefreshCw className="w-5 h-5 animate-spin" />
                                        <span>Authenticating...</span>
                                    </>
                                ) : (
                                    <>
                                        <Lock className="w-5 h-5" />
                                        <span>Sign In & Verify</span>
                                    </>
                                )}
                            </button>

                            {import.meta.env.DEV && typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        login('dev-session-token', {
                                            id: 'disp-local-1',
                                            email: 'dispatcher@cabi.africa',
                                            firstName: 'Sarah',
                                            lastName: 'Mwangi',
                                            role: 'SUPER_ADMIN',
                                            profilePictureUrl: 'https://ui-avatars.com/api/?name=Sarah+Mwangi&background=F59E0B&color=000',
                                            permissions: ['*']
                                        });
                                    }}
                                    className="w-full mt-3 py-2 px-4 rounded-[3px] border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 text-xs font-bold transition-all cursor-pointer"
                                >
                                    ⚡ Quick Dev Session Access
                                </button>
                            )}
                        </form>
                    ) : step === 'verification' ? (
                        <form onSubmit={handleVerifySubmit} className="space-y-5">
                            <div className="flex items-center space-x-3 pb-2 border-b border-white/10">
                                <div className="p-2.5 bg-amber-500/15 text-amber-400 rounded-[3px] border border-amber-500/30">
                                    <ShieldCheck className="w-6 h-6" />
                                </div>
                                <div>
                                    <h2 className="text-base font-bold text-white">Two-Factor Authentication</h2>
                                    <p className="text-xs text-gray-400">Security challenge required for operational access</p>
                                </div>
                            </div>

                            <div className="space-y-2 bg-brand-black/50 p-3.5 rounded-[3px] border border-white/5 text-xs text-gray-300">
                                <p className="font-semibold text-gray-200">A 6-digit PIN has been dispatched to:</p>
                                <div className="flex items-center space-x-2 text-amber-400 font-medium">
                                    <Mail className="w-4 h-4 flex-shrink-0" />
                                    <span>{challenge?.maskedEmail || email}</span>
                                </div>
                                <div className="flex items-center space-x-2 text-amber-500 font-medium">
                                    <Smartphone className="w-4 h-4 flex-shrink-0" />
                                    <span>{challenge?.maskedPhone || 'Registered Mobile Phone (SMS)'}</span>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5 text-center">
                                    Enter 6-Digit PIN
                                </label>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    pattern="[0-9]*"
                                    maxLength={6}
                                    value={otpCode}
                                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                                    placeholder="000000"
                                    className="w-full text-center tracking-[0.5em] font-mono text-2xl py-3 px-4 bg-brand-black/80 border border-amber-500/40 rounded-[3px] focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-white placeholder-gray-600 outline-none transition-all"
                                    autoFocus
                                    required
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={isLoading || otpCode.length !== 6}
                                className="w-full py-3 px-4 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-black font-bold rounded-[3px] shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center space-x-2"
                            >
                                {isLoading ? (
                                    <>
                                        <RefreshCw className="w-5 h-5 animate-spin" />
                                        <span>Verifying PIN...</span>
                                    </>
                                ) : (
                                    <>
                                        <ShieldCheck className="w-5 h-5" />
                                        <span>Verify & Launch Console</span>
                                    </>
                                )}
                            </button>

                            <div className="flex items-center justify-between pt-2 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setStep('credentials');
                                        setOtpCode('');
                                        setError(null);
                                        setResendSuccess(null);
                                    }}
                                    className="text-gray-400 hover:text-white flex items-center space-x-1 transition-colors"
                                >
                                    <ArrowLeft className="w-3.5 h-3.5" />
                                    <span>Change account</span>
                                </button>

                                <button
                                    type="button"
                                    disabled={resending}
                                    onClick={handleResendOtp}
                                    className="text-brand-yellow hover:underline disabled:opacity-50 flex items-center space-x-1"
                                >
                                    {resending && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                                    <span>Resend Code</span>
                                </button>
                            </div>
                        </form>
                    ) : step === 'onboarding' ? (
                        <div className="space-y-5">
                            <div className="flex items-center space-x-3 pb-2 border-b border-white/10">
                                <div className="p-2.5 bg-amber-500/15 text-amber-400 rounded-[3px] border border-amber-500/30">
                                    <ShieldCheck className="w-6 h-6" />
                                </div>
                                <div>
                                    <h2 className="text-base font-bold text-white">Complete Security Setup</h2>
                                    <p className="text-xs text-gray-400">New staff accounts must set a permanent password &amp; MFA</p>
                                </div>
                            </div>
                            <p className="text-xs text-gray-300 leading-relaxed">
                                Your identity was verified, and your account requires one-time security onboarding (permanent password, security questions, and Authenticator MFA) before launching the Dispatch Console.
                            </p>
                            <a
                                href={`https://admin.cabi.africa/login?email=${encodeURIComponent(email.trim())}`}
                                className="w-full py-3 px-4 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-black font-bold rounded-[3px] shadow-lg shadow-amber-500/20 transition-all flex items-center justify-center space-x-2"
                            >
                                <ShieldCheck className="w-5 h-5" />
                                <span>Complete Setup on Admin Portal</span>
                            </a>
                            <button
                                type="button"
                                onClick={() => {
                                    setStep('credentials');
                                    setOtpCode('');
                                    setError(null);
                                }}
                                className="w-full text-xs text-gray-400 hover:text-white flex items-center justify-center space-x-1 transition-colors"
                            >
                                <ArrowLeft className="w-3.5 h-3.5" />
                                <span>Back to Sign In</span>
                            </button>
                        </div>
                    ) : step === 'forgot' ? (
                        <form onSubmit={handleForgotSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5">
                                    Operator / Dispatcher Email
                                </label>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full px-4 py-3 bg-brand-black/60 border border-white/15 rounded-[3px] focus:ring-1 focus:ring-amber-500 focus:border-amber-500 text-white placeholder-gray-500 transition-all outline-none"
                                    placeholder="operator@cabi.africa"
                                    required
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={isLoading}
                                className="w-full py-3 px-4 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-black font-bold rounded-[3px] shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50 flex items-center justify-center space-x-2"
                            >
                                {isLoading ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Mail className="w-5 h-5" />}
                                <span>{isLoading ? 'Sending...' : 'Send Reset Code'}</span>
                            </button>
                            <div className="flex items-center justify-between pt-1 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setError(null);
                                        setResendSuccess(null);
                                        setStep('credentials');
                                    }}
                                    className="text-gray-400 hover:text-white flex items-center space-x-1"
                                >
                                    <ArrowLeft className="w-3.5 h-3.5" />
                                    <span>Back to Sign In</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setError(null);
                                        setStep('reset');
                                    }}
                                    className="text-amber-400 hover:underline"
                                >
                                    Already have a code?
                                </button>
                            </div>
                        </form>
                    ) : (
                        <form onSubmit={handleResetSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5">
                                    Operator Email
                                </label>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full px-4 py-2.5 bg-brand-black/60 border border-white/15 rounded-[3px] text-white outline-none focus:border-amber-500"
                                    placeholder="operator@cabi.africa"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5">
                                    6-Digit Code or Reset Token
                                </label>
                                <input
                                    type="text"
                                    value={resetCode}
                                    onChange={(e) => setResetCode(e.target.value)}
                                    className="w-full px-4 py-2.5 bg-brand-black/60 border border-white/15 rounded-[3px] text-white font-mono outline-none focus:border-amber-500"
                                    placeholder="000000"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5">
                                    New Password
                                </label>
                                <input
                                    type="password"
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    className="w-full px-4 py-2.5 bg-brand-black/60 border border-white/15 rounded-[3px] text-white outline-none focus:border-amber-500"
                                    placeholder="Min 8 chars, upper, lower, number, symbol"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs uppercase tracking-wider font-semibold text-gray-300 mb-1.5">
                                    Confirm New Password
                                </label>
                                <input
                                    type="password"
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    className="w-full px-4 py-2.5 bg-brand-black/60 border border-white/15 rounded-[3px] text-white outline-none focus:border-amber-500"
                                    placeholder="Re-enter password"
                                    required
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={isLoading}
                                className="w-full py-3 px-4 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-black font-bold rounded-[3px] shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50 flex items-center justify-center space-x-2"
                            >
                                {isLoading ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Lock className="w-5 h-5" />}
                                <span>{isLoading ? 'Updating...' : 'Update Password'}</span>
                            </button>
                            <div className="flex items-center justify-between pt-1 text-xs">
                                <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={(e) => handleForgotSubmit(e as any)}
                                    className="text-amber-400 hover:underline font-medium disabled:opacity-50"
                                >
                                    Resend Code
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setError(null);
                                        setResendSuccess(null);
                                        setStep('credentials');
                                    }}
                                    className="text-gray-400 hover:text-white flex items-center space-x-1"
                                >
                                    <ArrowLeft className="w-3.5 h-3.5" />
                                    <span>Back to Sign In</span>
                                </button>
                            </div>
                        </form>
                    )}
                </div>

                <div className="mt-8 text-center">
                    <p className="text-xs text-gray-500">
                        Institutional Grade Security • Cabi Africa Dispatch Network
                    </p>
                </div>
            </div>
        </div>
    );
};

export default LoginPage;
