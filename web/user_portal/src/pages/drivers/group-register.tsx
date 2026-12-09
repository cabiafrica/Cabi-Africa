import { useState } from 'react';
import Link from 'next/link';
import MainLayout from '@/components/layout/MainLayout';
import { useAuth } from '@/context/AuthContext';
import type { SearchableDriverResult } from '@/lib/driverGroupInviteService';

interface OrganizationData {
    organizationName: string;
    contactPerson: string;
    contactEmail: string;
    contactPhone: string;
    organizationType: 'wealth_group' | 'sacco' | 'fleet' | 'cooperative' | 'other' | '';
    referralCode: string;
}

interface SentInvitation {
    driverProfileId: string;
    driverName: string;
    status: 'PENDING';
    inviteUrl: string;
    expiresAt: string;
}

const ORG_TYPE_LABELS: Record<string, string> = {
    wealth_group: 'Wealth Creation Group',
    sacco: 'SACCO',
    fleet: 'Fleet Operator',
    cooperative: 'Cooperative',
    other: 'Other Organization',
};

export default function GroupRegistrationPage() {
    const { user, loading: authLoading } = useAuth();
    const [currentStep, setCurrentStep] = useState(1);
    const [organizationData, setOrganizationData] = useState<OrganizationData>({
        organizationName: '',
        contactPerson: '',
        contactEmail: '',
        contactPhone: '',
        organizationType: '',
        referralCode: '',
    });

    // Existing registered driver search & invite list (no driver registration inside group flow)
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<SearchableDriverResult[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [searchMessage, setSearchMessage] = useState<string | null>(null);
    const [selectedDrivers, setSelectedDrivers] = useState<SearchableDriverResult[]>([]);

    const [errors, setErrors] = useState<Record<string, string>>({});
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [createdGroup, setCreatedGroup] = useState<{
        organizationId: string;
        groupName: string;
        invitations: SentInvitation[];
    } | null>(null);

    const totalSteps = 3;

    const isValidPhoneInput = (val: string): boolean => {
        const cleaned = val.trim().replace(/[\s\-().]/g, '');
        return /^(?:\+254|0)[17]\d{8}$/.test(cleaned) || /^\+\d{9,15}$/.test(cleaned);
    };

    const handleOrgInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setOrganizationData((prev) => ({ ...prev, [name]: value }));
        if (errors[name]) {
            setErrors((prev) => {
                const copy = { ...prev };
                delete copy[name];
                return copy;
            });
        }
    };

    const handleSearchDrivers = async (overrideQuery?: string) => {
        const q = (overrideQuery !== undefined ? overrideQuery : searchQuery).trim();
        setSearchMessage(null);
        if (q.length < 2) {
            setSearchResults([]);
            setSearchMessage('Enter at least 2 characters (Driver ID, phone number, email, license number, or name).');
            return;
        }

        setIsSearching(true);
        try {
            const token =
                typeof window !== 'undefined'
                    ? localStorage.getItem('authToken') || localStorage.getItem('token') || localStorage.getItem('cabi_token')
                    : null;
            const res = await fetch(`/api/driver-leads/search-drivers?q=${encodeURIComponent(q)}`, {
                headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            });
            const json = await res.json();
            if (!res.ok || !json.success) {
                setSearchResults([]);
                setSearchMessage(
                    res.status === 401
                        ? 'Please sign in first to search registered drivers.'
                        : json.error || json.message || 'Unable to search drivers right now.'
                );
                return;
            }
            const list: SearchableDriverResult[] = Array.isArray(json.drivers) ? json.drivers : [];
            setSearchResults(list);
            if (list.length === 0) {
                setSearchMessage('No registered drivers matched your search. Drivers must register individually before being invited.');
            }
        } catch {
            setSearchResults([]);
            setSearchMessage('Network error while searching registered drivers.');
        } finally {
            setIsSearching(false);
        }
    };

    const handleSelectDriver = (driver: SearchableDriverResult) => {
        if (driver.alreadyInGroup) return;
        if (selectedDrivers.some((d) => d.driverProfileId === driver.driverProfileId)) return;
        if (selectedDrivers.length >= 50) {
            setSearchMessage('A single invitation batch cannot exceed 50 drivers.');
            return;
        }
        setSelectedDrivers((prev) => [...prev, driver]);
        setErrors((prev) => {
            const copy = { ...prev };
            delete copy.drivers;
            return copy;
        });
    };

    const handleRemoveDriver = (driverProfileId: string) => {
        setSelectedDrivers((prev) => prev.filter((d) => d.driverProfileId !== driverProfileId));
    };

    const validateStep = (step: number): boolean => {
        const newErrors: Record<string, string> = {};

        if (step === 1) {
            if (!organizationData.organizationName.trim()) newErrors.organizationName = 'Group / organization name is required';
            if (!organizationData.contactPerson.trim()) newErrors.contactPerson = 'Contact person is required';
            if (!organizationData.contactEmail.trim()) newErrors.contactEmail = 'Contact email is required';
            else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(organizationData.contactEmail.trim())) {
                newErrors.contactEmail = 'Invalid email format';
            }
            if (!organizationData.contactPhone.trim()) newErrors.contactPhone = 'Contact phone is required';
            else if (!isValidPhoneInput(organizationData.contactPhone)) {
                newErrors.contactPhone = 'Enter a valid phone number (e.g. +254712345678)';
            }
            if (!organizationData.organizationType) newErrors.organizationType = 'Group type is required';
        } else if (step === 2) {
            if (selectedDrivers.length === 0) {
                newErrors.drivers = 'Search and add at least one eligible registered driver to invite.';
            }
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleNext = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        setSubmitError(null);
        if (validateStep(currentStep)) {
            setCurrentStep((prev) => Math.min(prev + 1, totalSteps));
        }
    };

    const handlePrevious = () => {
        setSubmitError(null);
        setCurrentStep((prev) => Math.max(prev - 1, 1));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (currentStep !== totalSteps) return;
        if (!validateStep(1) || !validateStep(2)) return;

        setIsSubmitting(true);
        setSubmitError(null);

        try {
            const token =
                typeof window !== 'undefined'
                    ? localStorage.getItem('authToken') || localStorage.getItem('token') || localStorage.getItem('cabi_token')
                    : null;
            const response = await fetch('/api/driver-leads/group-register', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({
                    organizationName: organizationData.organizationName.trim(),
                    contactPerson: organizationData.contactPerson.trim(),
                    contactEmail: organizationData.contactEmail.trim(),
                    contactPhone: organizationData.contactPhone.trim(),
                    organizationType: organizationData.organizationType,
                    referralCode: organizationData.referralCode?.trim() || undefined,
                    driverProfileIds: selectedDrivers.map((d) => d.driverProfileId),
                }),
            });

            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result.success) {
                throw new Error(result.error || result.message || 'Failed to send driver group invitations');
            }

            setCreatedGroup({
                organizationId: result.organizationId,
                groupName: result.groupName || organizationData.organizationName.trim(),
                invitations: result.invitations || [],
            });
            setCurrentStep(4);
        } catch (error: any) {
            console.error('Group invite error:', error);
            setSubmitError(error?.message || 'An error occurred while creating group invitations.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const renderStepIndicator = () => (
        <div className="mb-8">
            <div className="flex items-center justify-between">
                {[1, 2, 3].map((step) => (
                    <div key={step} className="flex-1 flex items-center">
                        <div
                            className={`flex items-center justify-center w-10 h-10 rounded-full border-2 font-bold ${
                                step <= currentStep
                                    ? 'bg-[#D4AF37] border-[#D4AF37] text-black shadow-md'
                                    : 'bg-slate-100 dark:bg-surface-dark border-slate-300 dark:border-white/15 text-neutral-400'
                            }`}
                        >
                            {step < currentStep ? (
                                <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
                                    <path
                                        fillRule="evenodd"
                                        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                        clipRule="evenodd"
                                    />
                                </svg>
                            ) : (
                                <span className="font-semibold">{step}</span>
                            )}
                        </div>
                        {step < 3 && (
                            <div
                                className={`flex-1 h-1 mx-2 rounded-full ${
                                    step < currentStep ? 'bg-[#D4AF37]' : 'bg-slate-200 dark:bg-white/10'
                                }`}
                            />
                        )}
                    </div>
                ))}
            </div>
            <div className="flex justify-between mt-2">
                <span className={`text-sm ${currentStep >= 1 ? 'text-[#D4AF37] font-bold' : 'text-neutral-500'}`}>
                    Group Details
                </span>
                <span className={`text-sm ${currentStep >= 2 ? 'text-[#D4AF37] font-bold' : 'text-neutral-500'}`}>
                    Find &amp; Invite Drivers
                </span>
                <span className={`text-sm ${currentStep >= 3 ? 'text-[#D4AF37] font-bold' : 'text-neutral-500'}`}>
                    Review &amp; Send
                </span>
            </div>
        </div>
    );

    const renderStep1 = () => (
        <div className="space-y-6">
            <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-2xl p-5">
                <h3 className="text-base font-bold text-slate-900 dark:text-[#ffe088] mb-1">
                    Invite-Only Driver Group Membership
                </h3>
                <p className="text-sm text-neutral-700 dark:text-neutral-300">
                    Create your fleet or wealth group and invite existing registered Cabi Africa drivers. Every driver must accept their invitation before joining, and each driver can belong to at most <strong>1 group</strong>.
                </p>
            </div>

            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Group Information</h2>

            <div className="space-y-5">
                <div>
                    <label htmlFor="organizationName" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                        Group / Organization Name *
                    </label>
                    <input
                        type="text"
                        id="organizationName"
                        name="organizationName"
                        value={organizationData.organizationName}
                        onChange={handleOrgInputChange}
                        className={`w-full px-4 py-3 rounded-xl border ${
                            errors.organizationName ? 'border-red-500' : 'border-slate-300 dark:border-white/10'
                        } focus:outline-none focus:ring-2 focus:ring-[#D4AF37] bg-slate-50 dark:bg-surface-dark dark:text-white`}
                        placeholder="e.g., Nairobi Drivers Wealth Cooperative"
                    />
                    {errors.organizationName && <p className="mt-1 text-sm text-red-500">{errors.organizationName}</p>}
                </div>

                <div>
                    <label htmlFor="organizationType" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                        Group Type *
                    </label>
                    <select
                        id="organizationType"
                        name="organizationType"
                        value={organizationData.organizationType}
                        onChange={handleOrgInputChange}
                        className={`w-full px-4 py-3 rounded-xl border ${
                            errors.organizationType ? 'border-red-500' : 'border-slate-300 dark:border-white/10'
                        } focus:outline-none focus:ring-2 focus:ring-[#D4AF37] bg-slate-50 dark:bg-surface-dark dark:text-white`}
                    >
                        <option value="">Select Group Type</option>
                        <option value="wealth_group">Wealth Creation Group</option>
                        <option value="sacco">SACCO</option>
                        <option value="fleet">Fleet Operator</option>
                        <option value="cooperative">Cooperative</option>
                        <option value="other">Other Organization</option>
                    </select>
                    {errors.organizationType && <p className="mt-1 text-sm text-red-500">{errors.organizationType}</p>}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                        <label htmlFor="contactPerson" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                            Group Admin / Contact Person *
                        </label>
                        <input
                            type="text"
                            id="contactPerson"
                            name="contactPerson"
                            value={organizationData.contactPerson}
                            onChange={handleOrgInputChange}
                            className={`w-full px-4 py-3 rounded-xl border ${
                                errors.contactPerson ? 'border-red-500' : 'border-slate-300 dark:border-white/10'
                            } focus:outline-none focus:ring-2 focus:ring-[#D4AF37] bg-slate-50 dark:bg-surface-dark dark:text-white`}
                            placeholder="Full Name"
                        />
                        {errors.contactPerson && <p className="mt-1 text-sm text-red-500">{errors.contactPerson}</p>}
                    </div>

                    <div>
                        <label htmlFor="contactEmail" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                            Contact Email *
                        </label>
                        <input
                            type="email"
                            id="contactEmail"
                            name="contactEmail"
                            value={organizationData.contactEmail}
                            onChange={handleOrgInputChange}
                            className={`w-full px-4 py-3 rounded-xl border ${
                                errors.contactEmail ? 'border-red-500' : 'border-slate-300 dark:border-white/10'
                            } focus:outline-none focus:ring-2 focus:ring-[#D4AF37] bg-slate-50 dark:bg-surface-dark dark:text-white`}
                            placeholder="admin@organization.co.ke"
                        />
                        {errors.contactEmail && <p className="mt-1 text-sm text-red-500">{errors.contactEmail}</p>}
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                        <label htmlFor="contactPhone" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                            Contact Phone *
                        </label>
                        <input
                            type="tel"
                            id="contactPhone"
                            name="contactPhone"
                            value={organizationData.contactPhone}
                            onChange={handleOrgInputChange}
                            className={`w-full px-4 py-3 rounded-xl border ${
                                errors.contactPhone ? 'border-red-500' : 'border-slate-300 dark:border-white/10'
                            } focus:outline-none focus:ring-2 focus:ring-[#D4AF37] bg-slate-50 dark:bg-surface-dark dark:text-white`}
                            placeholder="+254712345678"
                        />
                        {errors.contactPhone && <p className="mt-1 text-sm text-red-500">{errors.contactPhone}</p>}
                    </div>

                    <div>
                        <label htmlFor="referralCode" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                            Referral Code (Optional)
                        </label>
                        <input
                            type="text"
                            id="referralCode"
                            name="referralCode"
                            value={organizationData.referralCode}
                            onChange={handleOrgInputChange}
                            className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#D4AF37] bg-slate-50 dark:bg-surface-dark dark:text-white"
                            placeholder="Optional partner code"
                        />
                    </div>
                </div>
            </div>
        </div>
    );

    const renderStep2 = () => (
        <div className="space-y-6">
            <div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Search &amp; Invite Registered Drivers</h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                    Search existing Cabi Africa drivers by <strong>Driver ID</strong>, <strong>phone number</strong>, <strong>email</strong>, <strong>license number</strong>, or <strong>name</strong>. Drivers must accept your invitation to join, and cannot belong to more than 1 group.
                </p>
            </div>

            {/* Search Bar */}
            <div className="flex flex-col sm:flex-row gap-3">
                <input
                    type="text"
                    id="driver-search-input"
                    aria-label="Search registered drivers by Driver ID, phone, email, or name"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSearchDrivers();
                        }
                    }}
                    placeholder="Search by Driver ID (e.g. drv-prof-101), phone, email, license #, or name..."
                    className="flex-1 px-4 py-3 rounded-xl border border-slate-300 dark:border-white/15 focus:outline-none focus:ring-2 focus:ring-[#D4AF37] bg-slate-50 dark:bg-surface-dark text-slate-900 dark:text-white"
                />
                <button
                    type="button"
                    onClick={() => handleSearchDrivers()}
                    disabled={isSearching}
                    className="px-6 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#ffe088] disabled:opacity-50 text-black font-extrabold transition-colors shadow-md whitespace-nowrap"
                >
                    {isSearching ? 'Searching...' : 'Search Drivers'}
                </button>
            </div>

            {searchMessage && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-700 dark:text-amber-300">
                    {searchMessage}
                </div>
            )}

            {/* Search Results */}
            {searchResults.length > 0 && (
                <div className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Matching Registered Drivers ({searchResults.length})
                    </h3>
                    <div className="grid gap-3">
                        {searchResults.map((driver) => {
                            const isSelected = selectedDrivers.some((d) => d.driverProfileId === driver.driverProfileId);
                            return (
                                <div
                                    key={driver.driverProfileId}
                                    className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                                        driver.alreadyInGroup
                                            ? 'bg-red-500/5 border-red-500/25'
                                            : 'bg-slate-50 dark:bg-surface-dark border-slate-200 dark:border-white/10'
                                    }`}
                                >
                                    <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-bold text-slate-900 dark:text-white">{driver.fullName}</span>
                                            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-neutral-300">
                                                {driver.driverProfileId}
                                            </span>
                                            {driver.alreadyInGroup ? (
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                                                    Already in a group{driver.currentGroupName ? ` (${driver.currentGroupName})` : ''}
                                                </span>
                                            ) : (
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                                                    Eligible
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-xs text-neutral-600 dark:text-neutral-400 flex flex-wrap gap-x-4 gap-y-1">
                                            <span>License: {driver.licenseNumber}</span>
                                            <span>Phone: {driver.maskedPhone}</span>
                                            <span>Email: {driver.maskedEmail}</span>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        disabled={driver.alreadyInGroup || isSelected}
                                        onClick={() => handleSelectDriver(driver)}
                                        className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-colors whitespace-nowrap ${
                                            driver.alreadyInGroup
                                                ? 'bg-slate-200 dark:bg-white/10 text-slate-500 cursor-not-allowed'
                                                : isSelected
                                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 cursor-default'
                                                : 'bg-[#D4AF37] hover:bg-[#ffe088] text-black shadow-sm'
                                        }`}
                                    >
                                        {driver.alreadyInGroup
                                            ? 'In Another Group'
                                            : isSelected
                                            ? 'Added to Invites ✓'
                                            : '+ Add to Invite List'}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Selected Drivers Invite List */}
            <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Selected Drivers to Invite ({selectedDrivers.length} / 50)
                    </h3>
                    <span className="text-xs text-neutral-500">Status on send: Pending Driver Acceptance</span>
                </div>

                {errors.drivers && <p className="text-sm text-red-500 font-medium">{errors.drivers}</p>}

                {selectedDrivers.length === 0 ? (
                    <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-white/15 text-center text-sm text-neutral-500">
                        No drivers selected yet. Search for registered drivers above to invite them to your group.
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {selectedDrivers.map((driver) => (
                            <div
                                key={driver.driverProfileId}
                                className="p-3.5 rounded-xl bg-slate-50 dark:bg-surface-dark border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3"
                            >
                                <div>
                                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                                        {driver.fullName}{' '}
                                        <span className="font-mono text-xs text-neutral-500">({driver.driverProfileId})</span>
                                    </div>
                                    <div className="text-xs text-neutral-500">
                                        {driver.licenseNumber} • {driver.maskedPhone} • {driver.maskedEmail}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleRemoveDriver(driver.driverProfileId)}
                                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20"
                                >
                                    Remove
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );

    const renderStep3 = () => (
        <div className="space-y-6">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Review &amp; Send Invitations</h2>

            <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-2xl p-6">
                <h3 className="text-lg font-bold text-slate-900 dark:text-[#ffe088] mb-4">Group Summary</h3>
                <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                        <span className="text-neutral-600 dark:text-neutral-400">Group Name:</span>
                        <span className="font-semibold text-slate-900 dark:text-white">{organizationData.organizationName}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-neutral-600 dark:text-neutral-400">Type:</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                            {ORG_TYPE_LABELS[organizationData.organizationType] || organizationData.organizationType}
                        </span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-neutral-600 dark:text-neutral-400">Group Admin:</span>
                        <span className="font-semibold text-slate-900 dark:text-white">{organizationData.contactPerson}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-neutral-600 dark:text-neutral-400">Drivers Invited:</span>
                        <span className="font-semibold text-slate-900 dark:text-white">{selectedDrivers.length}</span>
                    </div>
                </div>
            </div>

            <div className="bg-slate-50 dark:bg-surface-dark border border-slate-200 dark:border-white/10 rounded-2xl p-6 space-y-3">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Pending Driver Invitations</h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Each driver below will receive an Email &amp; SMS invitation link valid for 7 days. They will only be added to the group after accepting, and drivers already in another group will be blocked automatically.
                </p>
                <div className="divide-y divide-slate-200 dark:divide-white/10">
                    {selectedDrivers.map((d) => (
                        <div key={d.driverProfileId} className="py-2.5 flex items-center justify-between text-sm">
                            <span className="font-medium text-slate-900 dark:text-white">
                                {d.fullName} <span className="font-mono text-xs text-neutral-500">({d.driverProfileId})</span>
                            </span>
                            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                Pending Acceptance
                            </span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );

    const renderStep4Success = () => (
        <div className="space-y-6 text-center py-4">
            <div className="w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-500 mx-auto flex items-center justify-center text-3xl font-bold">
                ✓
            </div>
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">
                Group Created &amp; Invitations Sent!
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-lg mx-auto">
                <strong>{createdGroup?.groupName}</strong> has been created. Each invited driver must sign in and accept their invitation before joining the group.
            </p>

            <div className="bg-slate-50 dark:bg-surface-dark border border-slate-200 dark:border-white/10 rounded-2xl p-5 text-left space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                    Invitation Links (7-Day Expiry)
                </div>
                {createdGroup?.invitations.map((inv) => (
                    <div
                        key={inv.driverProfileId}
                        className="p-3 rounded-xl bg-white dark:bg-card-dark border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                        <div>
                            <div className="text-sm font-bold text-slate-900 dark:text-white">{inv.driverName}</div>
                            <div className="text-xs text-amber-600 dark:text-amber-400 font-semibold">Status: {inv.status}</div>
                        </div>
                        <Link
                            href={inv.inviteUrl.replace(/^https?:\/\/[^/]+/, '')}
                            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-[#D4AF37]/20 text-[#926c0a] dark:text-[#ffe088] hover:bg-[#D4AF37]/30 whitespace-nowrap"
                        >
                            Open Driver Invite Link →
                        </Link>
                    </div>
                ))}
            </div>
        </div>
    );

    return (
        <MainLayout
            title="Create Driver Group & Invite Drivers | CABI"
            description="Create a Cabi Africa driver group and invite existing registered drivers. Drivers must accept invitations and can belong to at most one group."
        >
            <div className="min-h-screen bg-slate-50 dark:bg-surface-dark py-12 relative overflow-hidden">
                <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[420px] rounded-full bg-[#D4AF37]/10 blur-[140px] pointer-events-none" />
                <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                    <div className="text-center mb-8">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/30 mb-4">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
                            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                                Driver Group &amp; Fleet Invitations
                            </span>
                        </div>
                        <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-slate-900 dark:text-white tracking-tight mb-2">
                            Driver Group{' '}
                            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#ffe088] via-[#FACC15] to-[#D4AF37]">
                                Setup &amp; Invites
                            </span>
                        </h1>
                        <p className="text-base sm:text-lg text-neutral-600 dark:text-neutral-400">
                            Search existing registered drivers and invite them to join your group
                        </p>
                    </div>

                    <div className="bg-white dark:bg-card-dark border border-slate-200 dark:border-[#D4AF37]/25 rounded-3xl shadow-2xl p-6 sm:p-8">
                        {currentStep <= 3 && renderStepIndicator()}

                        {submitError && (
                            <div className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400">
                                {submitError}
                            </div>
                        )}

                        {currentStep === 4 ? (
                            renderStep4Success()
                        ) : (
                            <form onSubmit={handleSubmit}>
                                {currentStep === 1 && renderStep1()}
                                {currentStep === 2 && renderStep2()}
                                {currentStep === 3 && renderStep3()}

                                <div className="mt-8 flex justify-between">
                                    {currentStep > 1 && (
                                        <button
                                            key="group-prev-btn"
                                            type="button"
                                            onClick={handlePrevious}
                                            className="px-6 py-3 border border-slate-300 dark:border-white/15 rounded-xl text-neutral-700 dark:text-neutral-300 font-bold hover:border-[#D4AF37]/50 transition-colors"
                                        >
                                            Previous
                                        </button>
                                    )}

                                    {currentStep < totalSteps ? (
                                        <button
                                            key="group-next-btn"
                                            type="button"
                                            onClick={handleNext}
                                            className="ml-auto px-7 py-3 bg-[#D4AF37] hover:bg-[#ffe088] text-black font-extrabold rounded-xl transition-colors shadow-lg"
                                        >
                                            Next
                                        </button>
                                    ) : (
                                        <button
                                            key="group-submit-btn"
                                            type="submit"
                                            disabled={isSubmitting}
                                            className="ml-auto px-8 py-3 bg-[#D4AF37] hover:bg-[#ffe088] disabled:bg-neutral-500 text-black font-extrabold rounded-xl transition-colors flex items-center shadow-lg"
                                        >
                                            {isSubmitting ? 'Sending Invitations...' : 'Create Group & Send Invitations'}
                                        </button>
                                    )}
                                </div>
                            </form>
                        )}
                    </div>

                    <div className="mt-8 text-center">
                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                            Need to register a new driver first?{' '}
                            <Link href="/drivers/register" className="text-[#D4AF37] hover:text-[#ffe088] hover:underline font-semibold">
                                Go to Individual Driver Registration
                            </Link>
                        </p>
                    </div>
                </div>
            </div>
        </MainLayout>
    );
}
