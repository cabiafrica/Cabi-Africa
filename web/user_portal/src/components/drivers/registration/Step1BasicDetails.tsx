import React, { useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';

export interface BasicDetailsData {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
  agreeToTerms: boolean;
  referralCode: string;
}

interface Props {
  data: BasicDetailsData;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  errors: Partial<Record<keyof BasicDetailsData, string>>;
}

export const Step1BasicDetails: React.FC<Props> = ({ data, onChange, errors }) => {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const pw = data.password || '';
  const hasMinLen = pw.length >= 8;
  const hasUpper = /[A-Z]/.test(pw);
  const hasLower = /[a-z]/.test(pw);
  const hasDigit = /\d/.test(pw);
  const hasSpecial = /[^A-Za-z0-9]/.test(pw);
  return (
    <div className="space-y-6 animate-fade-in">
      <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-4 border-b border-slate-200 dark:border-white/10 pb-2">
        1. Basic Information
      </h3>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <label htmlFor="firstName" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">First Name *</label>
          <input
            type="text"
            id="firstName"
            name="firstName"
            value={data.firstName}
            onChange={onChange}
            className={`w-full px-4 py-3 rounded-xl border ${errors.firstName ? 'border-red-500' : 'border-slate-200 dark:border-white/10'} focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 transition-all duration-300`}
          />
          {errors.firstName && <p className="mt-1 text-sm text-red-500">{errors.firstName}</p>}
        </div>
        <div>
          <label htmlFor="lastName" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Last Name *</label>
          <input
            type="text"
            id="lastName"
            name="lastName"
            value={data.lastName}
            onChange={onChange}
            className={`w-full px-4 py-3 rounded-xl border ${errors.lastName ? 'border-red-500' : 'border-slate-200 dark:border-white/10'} focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 transition-all duration-300`}
          />
          {errors.lastName && <p className="mt-1 text-sm text-red-500">{errors.lastName}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Email Address *</label>
          <input
            type="email"
            id="email"
            name="email"
            value={data.email}
            onChange={onChange}
            className={`w-full px-4 py-3 rounded-xl border ${errors.email ? 'border-red-500' : 'border-slate-200 dark:border-white/10'} focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 transition-all duration-300`}
          />
          {errors.email && <p className="mt-1 text-sm text-red-500">{errors.email}</p>}
        </div>
        <div>
          <label htmlFor="phone" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Phone Number *</label>
          <input
            type="tel"
            id="phone"
            name="phone"
            value={data.phone}
            onChange={onChange}
            placeholder="+254722123456"
            className={`w-full px-4 py-3 rounded-xl border ${errors.phone ? 'border-red-500' : 'border-slate-200 dark:border-white/10'} focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 transition-all duration-300`}
          />
          {errors.phone && <p className="mt-1 text-sm text-red-500">{errors.phone}</p>}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
        <div>
          <label htmlFor="password" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Password *</label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              id="password"
              name="password"
              value={data.password}
              onChange={onChange}
              minLength={8}
              placeholder="Min. 8 chars with A-Z, a-z, 0-9 & symbol"
              className={`w-full px-4 py-3 pr-11 rounded-xl border ${errors.password ? 'border-red-500' : 'border-slate-200 dark:border-white/10'} focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 transition-all duration-300`}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {errors.password && <p className="mt-1 text-sm text-red-500">{errors.password}</p>}
          <div className="grid grid-cols-2 gap-1.5 pt-2 text-[11px]">
            <span className={hasMinLen ? 'text-emerald-500 font-medium' : 'text-slate-500'}>• 8+ characters</span>
            <span className={hasUpper ? 'text-emerald-500 font-medium' : 'text-slate-500'}>• Uppercase (A-Z)</span>
            <span className={hasLower ? 'text-emerald-500 font-medium' : 'text-slate-500'}>• Lowercase (a-z)</span>
            <span className={hasDigit ? 'text-emerald-500 font-medium' : 'text-slate-500'}>• Number (0-9)</span>
            <span className={`col-span-2 ${hasSpecial ? 'text-emerald-500 font-medium' : 'text-slate-500'}`}>• Special character (!@#$%^&*)</span>
          </div>
        </div>
        <div>
          <label htmlFor="confirmPassword" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Confirm Password *</label>
          <div className="relative">
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              id="confirmPassword"
              name="confirmPassword"
              value={data.confirmPassword}
              onChange={onChange}
              minLength={8}
              placeholder="Re-enter your password"
              className={`w-full px-4 py-3 pr-11 rounded-xl border ${errors.confirmPassword ? 'border-red-500' : 'border-slate-200 dark:border-white/10'} focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 transition-all duration-300`}
            />
            <button
              type="button"
              aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {errors.confirmPassword && <p className="mt-1 text-sm text-red-500">{errors.confirmPassword}</p>}
        </div>
      </div>

      <div className="mt-6">
        <label htmlFor="referralCode" className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-2">Referral Code (Optional)</label>
        <input
          type="text"
          id="referralCode"
          name="referralCode"
          value={data.referralCode}
          onChange={onChange}
          className="w-full px-4 py-3 sm:py-3.5 rounded-xl border border-slate-200 dark:border-white/10 focus:outline-none focus:ring-1 focus:ring-brand-yellow focus:border-brand-yellow/50 bg-slate-50 dark:bg-black/40 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-gray-500 transition-all duration-300"
        />
      </div>

      <div className="flex items-start bg-slate-50 dark:bg-surface-dark border border-slate-200 dark:border-white/10 p-4 rounded-xl mt-6">
        <input
          type="checkbox"
          id="agreeToTerms"
          name="agreeToTerms"
          checked={data.agreeToTerms}
          onChange={onChange}
          className="mt-1 h-4 w-4 text-[#D4AF37] accent-[#D4AF37] focus:ring-[#D4AF37] border-slate-300 rounded"
        />
        <label htmlFor="agreeToTerms" className="ml-3 text-sm text-neutral-700 dark:text-neutral-300">
          I agree to the{' '}
          <Link href="/terms-of-service" target="_blank" className="text-[#D4AF37] underline hover:text-[#ffe088] font-semibold">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link href="/privacy-policy" target="_blank" className="text-[#D4AF37] underline hover:text-[#ffe088] font-semibold">
            Privacy Policy
          </Link>
          . By continuing, I consent to the validation of my identification documents and background checks.
        </label>
      </div>
      {errors.agreeToTerms && <p className="text-sm text-red-500 mt-1">{errors.agreeToTerms}</p>}
    </div>
  );
};
