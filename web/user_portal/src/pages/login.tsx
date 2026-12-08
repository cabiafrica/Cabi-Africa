import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '../context/AuthContext';
import BrandLogo from '@/components/ui/BrandLogo';
import { User, Lock, Eye, EyeOff, Loader2, Car, UserCircle2 } from 'lucide-react';

export default function LoginPage() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [rememberMe, setRememberMe] = useState(true);
    const [isLoading, setIsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const { login } = useAuth();

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setErrorMessage(null);

        try {
            const response = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
            });

            const data = await response.json();

            if (!response.ok) {
                const isAuthError = response.status === 401 || (data.message && /invalid|credential|unauthorized/i.test(data.message));
                throw new Error(isAuthError ? 'Credentials mismatch' : (data.message || 'Authentication failed'));
            }

            if (data.requiresVerification) {
                setErrorMessage('Administrator and Dispatcher accounts require 2FA sign-in via admin.cabi.africa or dispatch.cabi.africa.');
                return;
            }

            const token = data.token || data.accessToken;
            if (!token || !data.user) {
                throw new Error(data.message || 'Authentication failed');
            }

            // Perform login via context (handles storage and redirect)
            login(token, data.user);
            if (!rememberMe && typeof window !== 'undefined') {
                try {
                    sessionStorage.setItem('cabi_session_only', 'true');
                } catch {
                    // Ignore storage errors
                }
            }
        } catch (error: any) {
            const errStr = (error.message || '').toLowerCase();
            if (errStr.includes('credential') || errStr.includes('invalid') || errStr.includes('mismatch') || errStr.includes('401')) {
                setErrorMessage('Credentials mismatch');
            } else {
                setErrorMessage(error.message || 'Authentication failed. Please try again.');
            }
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-brand-black text-slate-900 dark:text-white relative overflow-hidden font-sans transition-colors duration-300">
            {/* Background Gradient & Effects */}
            <div className="absolute inset-0 z-0">
                <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-slate-100 via-slate-50 to-amber-50/40 dark:from-gray-900 dark:via-brand-black dark:to-black"></div>
                {/* Yellow Ambient Orbs */}
                <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-brand-yellow/10 rounded-full blur-[120px] opacity-60"></div>
                <div className="absolute bottom-[-10%] right-[-10%] w-[500px] h-[500px] bg-yellow-600/10 rounded-full blur-[120px] opacity-60"></div>
            </div>

            {/* Glass Card */}
            <div className="relative z-10 w-full max-w-md px-3 sm:px-6 py-6 sm:py-8 m-2 sm:m-4">
                {/* Card Background with Golden/Yellow Tint Border */}
                <div className="absolute inset-0 bg-white/90 dark:bg-white/5 backdrop-blur-xl rounded-[3px] border border-slate-200 dark:border-white/10 shadow-2xl dark:shadow-[0_8px_32px_0_rgba(0,0,0,0.5)]"></div>

                {/* Glow Border Effect (Golden) */}
                <div className="absolute -inset-[1px] bg-gradient-to-r from-brand-yellow/40 to-yellow-600/40 rounded-[3px] opacity-30 blur-sm group-hover:opacity-100 transition duration-1000"></div>

                <div className="relative p-5 sm:p-8">
                    {/* Logo Section */}
                    <div className="flex flex-col items-center justify-center mb-6 sm:mb-8">
                        <div className="mb-4">
                            <BrandLogo size="lg" />
                        </div>
                        <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-wide">Authenticate</h2>
                        <p className="text-slate-500 dark:text-gray-400 text-xs mt-1 uppercase tracking-widest text-center">Authenticate or create your CABI account</p>
                    </div>

                    {/* Visual Error Banner */}
                    {errorMessage && (
                        <div className="mb-5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold flex items-center gap-2.5 animate-fade-in">
                            <span className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0 animate-pulse" />
                            <span>{errorMessage}</span>
                        </div>
                    )}

                    <form className="space-y-4 sm:space-y-5" onSubmit={handleLogin}>
                        {/* Username/Email Input */}
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none z-10">
                                <User className="h-5 w-5 text-gray-500 group-focus-within:text-brand-yellow transition-colors duration-300" />
                            </div>
                            <input
                                id="email-address"
                                name="email"
                                type="text"
                                autoComplete="email"
                                required
                                className="block w-full !pl-12 pr-4 py-3.5 border border-slate-200 dark:border-white/5 rounded-xl bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 transition-all duration-300 text-sm"
                                placeholder="Email or Phone Number"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                            />
                        </div>

                        {/* Password Input */}
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none z-10">
                                <Lock className="h-5 w-5 text-gray-500 group-focus-within:text-brand-yellow transition-colors duration-300" />
                            </div>
                            <input
                                id="password"
                                name="password"
                                type={showPassword ? "text" : "password"}
                                autoComplete="current-password"
                                required
                                className="block w-full !pl-12 !pr-12 py-3.5 border border-slate-200 dark:border-white/5 rounded-xl bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 transition-all duration-300 text-sm"
                                placeholder="Password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                            />
                            <button
                                type="button"
                                className="absolute inset-y-0 right-0 pr-4 flex items-center text-gray-500 hover:text-brand-yellow transition-colors duration-300 focus:outline-none z-10"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label={showPassword ? "Hide password" : "Show password"}
                            >
                                {showPassword ? (
                                    <EyeOff className="h-5 w-5" />
                                ) : (
                                    <Eye className="h-5 w-5" />
                                )}
                            </button>
                        </div>

                        {/* Remember Me & Forgot Password (Strict single line on mobile) */}
                        <div className="flex items-center justify-between gap-2 text-xs sm:text-sm pt-1">
                            <label htmlFor="remember-me" className="flex items-center gap-2 cursor-pointer select-none text-slate-600 dark:text-gray-400 whitespace-nowrap">
                                <input
                                    id="remember-me"
                                    name="remember-me"
                                    type="checkbox"
                                    checked={rememberMe}
                                    onChange={(e) => setRememberMe(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 dark:border-gray-600 text-brand-yellow focus:ring-brand-yellow bg-white dark:bg-black/50 shrink-0"
                                />
                                <span className="text-xs sm:text-sm">Remember me</span>
                            </label>
                            <Link href="/reset-password" className="font-medium text-brand-yellow hover:text-yellow-400 transition-colors whitespace-nowrap text-xs sm:text-sm shrink-0">
                                Forgot Password?
                            </Link>
                        </div>

                        {/* Login Button */}
                        <button
                            type="submit"
                            disabled={isLoading}
                            className={`w-full flex justify-center py-4 px-4 border border-transparent rounded-xl shadow-lg shadow-brand-yellow/20 text-sm font-bold text-black uppercase tracking-wider bg-brand-yellow hover:bg-yellow-400 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-yellow focus:ring-offset-black transition-all duration-300 transform hover:-translate-y-0.5 mt-4 ${isLoading ? 'opacity-75 cursor-not-allowed' : ''
                                }`}
                        >
                            {isLoading ? (
                                <Loader2 className="animate-spin -ml-1 mr-3 h-5 w-5 text-black" />
                            ) : null}
                            {isLoading ? 'Authenticating...' : 'Authenticate'}
                        </button>
                    </form>

                    <div className="mt-6 sm:mt-8 text-center">
                        <p className="text-gray-400 text-xs sm:text-sm">
                            Don't have an account?{' '}
                            <Link href="/register" className="font-bold text-amber-600 dark:text-brand-yellow hover:text-slate-900 dark:hover:text-white transition-colors uppercase tracking-wide">
                                Register Here
                            </Link>
                        </p>
                    </div>
                </div>
            </div>

            {/* Footer / Copyright */}
            <div className="relative sm:absolute bottom-4 sm:bottom-6 w-full text-center mt-6 sm:mt-0 pb-4 sm:pb-0">
                <p className="text-gray-600 text-xs tracking-wide">© 2026 Cabi Africa. All rights reserved.</p>
            </div>
        </div>
    );
}
