import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Users, CheckCircle2, AlertCircle, ShieldCheck, XCircle } from 'lucide-react';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';

export default function DriverGroupInvitePage() {
    const router = useRouter();
    const { token } = router.query;

    const [isLoading, setIsLoading] = useState(true);
    const [invite, setInvite] = useState<any>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [actionLoading, setActionLoading] = useState(false);
    const [resultMessage, setResultMessage] = useState<string | null>(null);
    const [resultAction, setResultAction] = useState<'accept' | 'decline' | null>(null);

    useEffect(() => {
        if (!token || typeof token !== 'string') return;
        const loadInvite = async () => {
            try {
                const res = await fetch(`/api/driver-groups/invitations/${encodeURIComponent(token)}`);
                const json = await res.json();
                if (res.ok && json.success) {
                    setInvite(json.data);
                } else {
                    setErrorMessage(json.message || 'Invitation not found or expired.');
                }
            } catch {
                setErrorMessage('Failed to load driver group invitation.');
            } finally {
                setIsLoading(false);
            }
        };
        loadInvite();
    }, [token]);

    const handleRespond = async (action: 'accept' | 'decline') => {
        if (!token || typeof token !== 'string') return;
        const authToken =
            typeof window !== 'undefined'
                ? localStorage.getItem('authToken') || localStorage.getItem('token')
                : null;

        if (!authToken) {
            setErrorMessage(
                'Please sign in with your registered Cabi Africa driver account before accepting or declining this group invitation.'
            );
            return;
        }

        setActionLoading(true);
        setErrorMessage(null);
        try {
            const res = await fetch(`/api/driver-groups/invitations/${encodeURIComponent(token)}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${authToken}`,
                },
                body: JSON.stringify({ action }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                setResultAction(action);
                setResultMessage(json.message);
            } else {
                setErrorMessage(json.message || 'Unable to process your response.');
            }
        } catch {
            setErrorMessage('Network error while responding to invitation.');
        } finally {
            setActionLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-brand-black text-slate-900 dark:text-white">
            <Head>
                <title>Driver Group Invitation | CABI Africa</title>
                <meta name="description" content="Review and accept or decline your Cabi Africa driver group invitation." />
                <meta property="og:title" content="Driver Group Invitation | CABI Africa" />
            </Head>

            <Header />

            <main className="pt-28 pb-20 px-4 sm:px-6 lg:px-8 max-w-2xl mx-auto">
                <div className="bg-white dark:bg-surface-dark border border-slate-200 dark:border-white/15 rounded-3xl p-8 shadow-2xl text-center">
                    {isLoading ? (
                        <div className="py-12 text-sm text-slate-500">Loading driver group invitation...</div>
                    ) : resultMessage ? (
                        <div className="py-6 space-y-4">
                            <div
                                className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center ${
                                    resultAction === 'accept'
                                        ? 'bg-emerald-500/20 text-emerald-500'
                                        : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-300'
                                }`}
                            >
                                {resultAction === 'accept' ? (
                                    <CheckCircle2 className="w-8 h-8" />
                                ) : (
                                    <XCircle className="w-8 h-8" />
                                )}
                            </div>
                            <h1 className="text-2xl font-black">
                                {resultAction === 'accept' ? 'Invitation Accepted!' : 'Invitation Declined'}
                            </h1>
                            <p className="text-sm text-slate-600 dark:text-gray-300">{resultMessage}</p>
                            <div className="pt-4">
                                <Link
                                    href="/drivers/dashboard"
                                    className="inline-flex items-center px-6 py-3 rounded-xl bg-brand-yellow hover:bg-brand-yellowHover text-black font-bold text-sm"
                                >
                                    Go to Driver Dashboard
                                </Link>
                            </div>
                        </div>
                    ) : !invite ? (
                        <div className="py-6 space-y-4">
                            <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-500 mx-auto flex items-center justify-center">
                                <AlertCircle className="w-7 h-7" />
                            </div>
                            <h1 className="text-xl font-bold">Invitation Unavailable</h1>
                            <p className="text-sm text-slate-600 dark:text-gray-400">{errorMessage}</p>
                            <div className="pt-4">
                                <Link
                                    href="/login"
                                    className="inline-flex items-center px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white/10 text-white text-xs font-bold"
                                >
                                    Sign In to Driver Account
                                </Link>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            <div className="w-16 h-16 rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 text-[#D4AF37] mx-auto flex items-center justify-center">
                                <Users className="w-8 h-8" />
                            </div>
                            <div>
                                <span className="text-xs font-bold uppercase tracking-widest text-[#D4AF37]">
                                    Driver Group Invitation
                                </span>
                                <h1 className="text-2xl sm:text-3xl font-black mt-1">{invite.groupName}</h1>
                                <p className="text-xs text-slate-600 dark:text-gray-400 mt-2">
                                    Invited by <strong>{invite.invitedByName}</strong>
                                </p>
                            </div>

                            {errorMessage && (
                                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-600 dark:text-red-400">
                                    {errorMessage}
                                </div>
                            )}

                            <div className="bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-4 text-left text-xs space-y-2">
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Invited Driver:</span>
                                    <strong className="text-slate-900 dark:text-white">{invite.driverName}</strong>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Account Email:</span>
                                    <strong className="font-mono text-slate-900 dark:text-white">{invite.driverEmail}</strong>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Status:</span>
                                    <strong className="text-amber-600 dark:text-amber-400">{invite.status}</strong>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-slate-500">Expires:</span>
                                    <span>{new Date(invite.expiresAt).toLocaleDateString()}</span>
                                </div>
                            </div>

                            <div className="flex items-start gap-2 text-left text-xs bg-amber-500/10 border border-amber-500/25 rounded-xl p-3 text-amber-800 dark:text-amber-200">
                                <ShieldCheck className="w-4 h-4 flex-shrink-0 mt-0.5" />
                                <span>
                                    <strong>Single-Group Policy:</strong> A driver can belong to at most 1 group at a time. Accepting this invitation links your driver profile exclusively to <strong>{invite.groupName}</strong>.
                                </span>
                            </div>

                            {invite.status === 'PENDING' ? (
                                <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                                    <button
                                        type="button"
                                        disabled={actionLoading}
                                        onClick={() => handleRespond('accept')}
                                        className="px-6 py-3 rounded-xl bg-brand-yellow hover:bg-brand-yellowHover text-black font-extrabold text-sm disabled:opacity-50"
                                    >
                                        {actionLoading ? 'Processing...' : 'Accept Invitation'}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={actionLoading}
                                        onClick={() => handleRespond('decline')}
                                        className="px-6 py-3 rounded-xl border border-slate-300 dark:border-white/20 text-slate-700 dark:text-gray-300 hover:bg-slate-100 dark:hover:bg-white/10 font-bold text-sm disabled:opacity-50"
                                    >
                                        Decline
                                    </button>
                                </div>
                            ) : (
                                <p className="text-xs text-slate-500">
                                    This invitation has already been processed ({invite.status}).
                                </p>
                            )}

                            <div className="pt-2">
                                <Link href="/login" className="text-xs text-[#D4AF37] underline font-semibold">
                                    Not signed in? Sign in to your driver account first
                                </Link>
                            </div>
                        </div>
                    )}
                </div>
            </main>

            <Footer />
        </div>
    );
}
