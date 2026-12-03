import { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { FaCheckCircle, FaBuilding, FaCar } from 'react-icons/fa';

import MainLayout from '@/components/layout/MainLayout';

// Import our step components
import { Step1BasicDetails, BasicDetailsData } from '@/components/drivers/registration/Step1BasicDetails';
import { Step2Documents, DocumentsData } from '@/components/drivers/registration/Step2Documents';
import { Step3Vehicle, VehicleData } from '@/components/drivers/registration/Step3Vehicle';

const DRAFT_KEY = 'cabi_driver_reg_draft';
const PLATE_REGEX = /^[A-Z0-9\s-]{4,16}$/;

const INITIAL_FORM_DATA: BasicDetailsData & DocumentsData & VehicleData = {
  // Step 1
  firstName: '', lastName: '', email: '', phone: '', password: '', confirmPassword: '', agreeToTerms: false, referralCode: '',
  // Step 2
  nationalIdUrl: '', drivingLicenseUrl: '', psvBadgeUrl: '', passportPhotoUrl: '', aiVerified: false, aiScore: 0,
  // Step 3
  searchQuery: '', isVehicleFound: null, foundVehicleInfo: null,
  vehicleType: '', vehicleMake: '', vehicleModel: '', vehicleYear: '', licensePlate: '', allowCoDriver: false,
  vehiclePhotos: '', logbookUrl: '', insuranceUrl: '', inspectionUrl: '',
  userId: ''
};

export default function DriverRegistrationPage() {
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(0); // 0: Intro, 1: Basic, 2: Docs, 3: Vehicle, 4: Complete
  const [formData, setFormData] = useState<BasicDetailsData & DocumentsData & VehicleData>(INITIAL_FORM_DATA);
  const [errors, setErrors] = useState<any>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState('');

  // Restore draft on mount (never restore passwords or jump past Step 1 without an active token + userId)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const token =
          sessionStorage.getItem('cabi_driver_onboarding_token') ||
          localStorage.getItem('authToken') ||
          localStorage.getItem('token');

        if (parsed.formData) {
          // Discard any stale blob: document URLs and never load passwords from localStorage
          const cleanUrl = (val: unknown) =>
            typeof val === 'string' && !val.startsWith('blob:') ? val : '';

          setFormData({
            ...INITIAL_FORM_DATA,
            ...parsed.formData,
            password: '',
            confirmPassword: '',
            nationalIdUrl: cleanUrl(parsed.formData.nationalIdUrl),
            drivingLicenseUrl: cleanUrl(parsed.formData.drivingLicenseUrl),
            psvBadgeUrl: cleanUrl(parsed.formData.psvBadgeUrl),
            passportPhotoUrl: cleanUrl(parsed.formData.passportPhotoUrl),
            vehiclePhotos: cleanUrl(parsed.formData.vehiclePhotos),
            logbookUrl: cleanUrl(parsed.formData.logbookUrl),
            insuranceUrl: cleanUrl(parsed.formData.insuranceUrl),
            inspectionUrl: cleanUrl(parsed.formData.inspectionUrl),
          });
        }

        if (typeof parsed.currentStep === 'number' && parsed.currentStep > 0 && parsed.currentStep < 4) {
          if (parsed.currentStep > 1 && (!token || !parsed.formData?.userId)) {
            setCurrentStep(1);
          } else {
            setCurrentStep(parsed.currentStep);
          }
        }
      }
    } catch {
      // ignore malformed draft
    }
  }, []);

  // Auto-save non-sensitive draft fields on updates (NEVER persist passwords to localStorage)
  useEffect(() => {
    if (currentStep > 0 && currentStep < 4) {
      try {
        const { password: _pw, confirmPassword: _cpw, ...safeDraft } = formData;
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ formData: safeDraft, currentStep }));
      } catch {
        // ignore storage errors
      }
    }
  }, [formData, currentStep]);

  const handleResetForm = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
      sessionStorage.removeItem('cabi_driver_onboarding_token');
    } catch {
      // ignore
    }
    setFormData(INITIAL_FORM_DATA);
    setErrors({});
    setCurrentStep(0);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : type === 'number' ? (value === '' ? '' : Number(value)) : value,
    }));
    if (errors[name] || errors.submit) {
      setErrors((prev: any) => ({ ...prev, [name]: undefined, submit: undefined }));
    }
  };

  const handleUpdates = (updates: Partial<typeof formData>) => {
    setFormData(prev => ({ ...prev, ...updates }));
    const keys = Object.keys(updates);
    if (keys.some(key => errors[key]) || errors.submit) {
      setErrors((prev: any) => {
        const next = { ...prev, submit: undefined };
        keys.forEach(key => {
          next[key] = undefined;
        });
        return next;
      });
    }
  };

  const validateStep = (step: number): boolean => {
    const newErrors: any = {};
    if (step === 1) {
      if (!formData.firstName?.trim()) newErrors.firstName = 'First name is required';
      if (!formData.lastName?.trim()) newErrors.lastName = 'Last name is required';
      if (!formData.email?.trim()) newErrors.email = 'Email is required';
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) newErrors.email = 'Please enter a valid email address';
      const cleanedPhone = (formData.phone || '').trim().replace(/[\s\-()]/g, '');
      if (!cleanedPhone) newErrors.phone = 'Phone number is required';
      else if (!/^(?:\+254|0)[17]\d{8}$/.test(cleanedPhone) && !/^\+\d{9,15}$/.test(cleanedPhone)) {
        newErrors.phone = 'Enter a valid international phone number (e.g. +254712345678)';
      }
      const pw = formData.password || '';
      if (!pw) newErrors.password = 'Password is required';
      else if (pw.length < 8) newErrors.password = 'Password must be at least 8 characters long';
      else if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw) || !/[^A-Za-z0-9]/.test(pw)) {
        newErrors.password = 'Password must include uppercase, lowercase, a number, and a special character';
      }
      if (!formData.confirmPassword) newErrors.confirmPassword = 'Please confirm your password';
      else if (formData.password !== formData.confirmPassword) newErrors.confirmPassword = 'Passwords do not match';
      if (!formData.agreeToTerms) newErrors.agreeToTerms = 'You must agree to the Terms & Conditions';
    } else if (step === 2) {
      if (!formData.nationalIdUrl) newErrors.nationalIdUrl = 'National ID is required';
      if (!formData.drivingLicenseUrl) newErrors.drivingLicenseUrl = 'Driving License is required';
    } else if (step === 3) {
      if (formData.isVehicleFound === null) {
        newErrors.searchQuery = 'Please search for your vehicle plate first.';
      } else if (formData.isVehicleFound === true) {
        const info = formData.foundVehicleInfo;
        const canJoin = info && info.ownerAllowsCoDriver && (info.currentDriverCount ?? 0) < 2;
        if (!canJoin) {
          newErrors.searchQuery = 'This vehicle cannot accept additional drivers. Please search for another vehicle plate.';
        }
      } else if (formData.isVehicleFound === false) {
        if (!formData.vehicleType) newErrors.vehicleType = 'Please select a vehicle type';
        const plate = (formData.licensePlate || '').trim().toUpperCase();
        if (!plate) newErrors.licensePlate = 'License plate is required';
        else if (!PLATE_REGEX.test(plate)) newErrors.licensePlate = 'Enter a valid license plate (4-16 alphanumeric characters)';
        if (!formData.vehicleMake?.trim()) newErrors.vehicleMake = 'Vehicle make is required';
        if (!formData.vehicleModel?.trim()) newErrors.vehicleModel = 'Vehicle model is required';
        const currentYear = new Date().getFullYear();
        const yearNum = Number(formData.vehicleYear);
        if (!formData.vehicleYear || !Number.isInteger(yearNum) || yearNum < 1990 || yearNum > currentYear + 1) {
          newErrors.vehicleYear = `Enter a valid year between 1990 and ${currentYear + 1}`;
        }
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = async () => {
    setErrors((prev: any) => ({ ...prev, submit: undefined }));
    if (validateStep(currentStep)) {
      if (currentStep === 1) {
        setIsSubmitting(true);
        try {
          const response = await fetch('/api/driver-leads/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              firstName: formData.firstName,
              lastName: formData.lastName,
              email: formData.email,
              phone: formData.phone,
              password: formData.password,
              referralCode: formData.referralCode,
              agreeToTerms: formData.agreeToTerms,
              city: 'Nairobi',
              recaptchaToken: 'SKIP_DEV'
            })
          });
          const result = await response.json();
          if (!response.ok || !result.success) {
            setErrors((prev: any) => ({
              ...prev,
              submit: result.error || result.message || 'Unable to register account. Please check your details.',
            }));
            return;
          }
          if (result.onboardingToken && typeof window !== 'undefined') {
            sessionStorage.setItem('cabi_driver_onboarding_token', result.onboardingToken);
          }
          if (result.userId) {
            handleUpdates({ userId: result.userId });
          }
          setCurrentStep(2);
        } catch {
          setErrors((prev: any) => ({
            ...prev,
            submit: 'Network error during registration. Please try again.',
          }));
        } finally {
          setIsSubmitting(false);
        }
      } else if (currentStep === 3) {
        setIsSubmitting(true);
        try {
          const token =
            typeof window !== 'undefined'
              ? sessionStorage.getItem('cabi_driver_onboarding_token') ||
                localStorage.getItem('authToken') ||
                localStorage.getItem('token')
              : null;
          if (!token) {
            setErrors((prev: any) => ({
              ...prev,
              submit: 'Your registration session has expired. Please return to Step 1 or sign in to continue.',
            }));
            return;
          }
          const response = await fetch('/api/driver-leads/complete-application', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              userId: formData.userId,
              email: formData.email,
              phone: formData.phone,
              nationalIdUrl: formData.nationalIdUrl,
              drivingLicenseUrl: formData.drivingLicenseUrl,
              psvBadgeUrl: formData.psvBadgeUrl,
              passportPhotoUrl: formData.passportPhotoUrl,
              aiVerified: formData.aiVerified,
              aiScore: formData.aiScore,
              vehicleType: formData.vehicleType || formData.foundVehicleInfo?.type || 'car',
              vehicleMake: formData.vehicleMake || formData.foundVehicleInfo?.make || 'Toyota',
              vehicleModel: formData.vehicleModel || formData.foundVehicleInfo?.model || 'Fielder',
              vehicleYear: formData.vehicleYear || formData.foundVehicleInfo?.year || 2020,
              licensePlate:
                formData.licensePlate ||
                formData.foundVehicleInfo?.plate ||
                formData.foundVehicleInfo?.plateNumber ||
                formData.searchQuery,
              allowCoDriver: formData.allowCoDriver,
              vehiclePhotos: formData.vehiclePhotos,
              logbookUrl: formData.logbookUrl,
              insuranceUrl: formData.insuranceUrl,
              inspectionUrl: formData.inspectionUrl,
            }),
          });
          const resData = await response.json();
          if (!response.ok || !resData.success) {
            setErrors((prev: any) => ({
              ...prev,
              submit: resData.message || 'Failed to submit driver application. Please try again.',
            }));
            return;
          }
          const ref = resData.referenceNumber || `CABI-DRV-${Date.now().toString().slice(-6)}`;
          setReferenceNumber(ref);
          try {
            localStorage.removeItem(DRAFT_KEY);
            sessionStorage.removeItem('cabi_driver_onboarding_token');
          } catch {
            // ignore storage cleanup errors
          }
          setCurrentStep(4);
        } catch {
          setErrors((prev: any) => ({
            ...prev,
            submit: 'Network error while completing application. Please try again.',
          }));
        } finally {
          setIsSubmitting(false);
        }
      } else {
        setCurrentStep(prev => prev + 1);
      }
    }
  };

  const handlePrevious = () => {
    setErrors({});
    setCurrentStep(prev => Math.max(prev - 1, 0));
  };

  const renderIntroStep = () => (
    <div className="space-y-8 animate-fade-in text-center">
      <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white">
        Welcome to the Future of Driving with Cabi
      </h2>
      <p className="text-base sm:text-lg text-neutral-600 dark:text-neutral-400 max-w-2xl mx-auto">
        Join our driver partner network today. Drive with dignity, keep more of what you earn in Ksh through our reusable commission model, and tap into our 2-level referral rewards.
      </p>
      <button 
        type="button"
        onClick={handleNext} 
        className="w-full sm:w-auto mx-auto mt-6 px-8 py-4 bg-[#D4AF37] hover:bg-[#ffe088] text-black font-extrabold rounded-xl shadow-lg transition-all hover:translate-y-[-2px]"
      >
        Start Driver Registration &rarr;
      </button>
    </div>
  );

  const renderSuccessStep = () => (
    <div className="space-y-6 animate-fade-in text-center py-4">
      <div className="w-20 h-20 bg-emerald-500/15 border border-emerald-500/30 rounded-full flex items-center justify-center mx-auto mb-4 text-emerald-500 animate-bounce-short">
        <FaCheckCircle className="text-4xl" />
      </div>
      <div className="inline-block px-3 py-1 bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-full text-xs font-black text-[#D4AF37] uppercase tracking-widest">
        Application Submitted Successfully
      </div>
      <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
        Registration Complete!
      </h2>
      <p className="text-neutral-600 dark:text-neutral-400 max-w-lg mx-auto text-sm sm:text-base">
        Your driver partner application has been received. Our compliance team will review your submitted documents within 2–4 hours.
      </p>

      <div className="bg-slate-50 dark:bg-surface-dark border border-slate-200 dark:border-white/10 rounded-2xl p-6 max-w-md mx-auto text-left space-y-3">
        <div className="flex justify-between items-center text-sm border-b border-slate-200 dark:border-white/10 pb-2">
          <span className="text-neutral-500">Applicant:</span>
          <span className="font-bold text-slate-900 dark:text-white">{formData.firstName} {formData.lastName}</span>
        </div>
        <div className="flex justify-between items-center text-sm border-b border-slate-200 dark:border-white/10 pb-2">
          <span className="text-neutral-500">Phone:</span>
          <span className="font-semibold text-slate-900 dark:text-white">{formData.phone}</span>
        </div>
        <div className="flex justify-between items-center text-sm">
          <span className="text-neutral-500">Application Ref:</span>
          <span className="font-mono text-xs text-[#D4AF37] font-bold">{referenceNumber}</span>
        </div>
      </div>

      <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
        <button 
          type="button"
          onClick={() => router.push('/drivers/dashboard?new_applicant=true')} 
          className="px-8 py-3.5 bg-[#D4AF37] hover:bg-[#ffe088] text-black font-extrabold rounded-xl shadow-lg transition-transform active:scale-95 text-sm"
        >
          Go to Driver Portal &rarr;
        </button>
        <Link 
          href="/faq" 
          className="px-6 py-3.5 bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white font-bold rounded-xl text-sm hover:border-[#D4AF37]/50 transition-colors"
        >
          View Driver FAQ
        </Link>
      </div>
    </div>
  );

  return (
    <MainLayout title="Driver Registration | CABI" description="Join CABI as an executive driver partner. Transparent onboarding, direct Ksh payouts, and Cabi Legacy asset equity.">
      <div className="min-h-screen bg-slate-50 dark:bg-surface-dark py-12 relative overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-[420px] rounded-full bg-[#D4AF37]/10 blur-[140px] pointer-events-none" />
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37] text-xs font-bold mb-3">
              <FaCar className="w-3.5 h-3.5" /> Partner Onboarding • Direct Ksh Payouts
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white mb-2">
              Become a <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#ffe088] via-[#FACC15] to-[#D4AF37]">CABI</span> Driver Partner
            </h1>
            {currentStep > 0 && currentStep < 4 && (
              <div className="flex flex-col items-center gap-2 mt-4">
                <div className="flex items-center justify-center gap-2">
                  <div className={`w-3 h-3 rounded-full ${currentStep >= 1 ? 'bg-[#D4AF37]' : 'bg-slate-300 dark:bg-white/20'}`} />
                  <div className={`w-8 h-1 rounded-full ${currentStep >= 2 ? 'bg-[#D4AF37]' : 'bg-slate-300 dark:bg-white/20'}`} />
                  <div className={`w-3 h-3 rounded-full ${currentStep >= 2 ? 'bg-[#D4AF37]' : 'bg-slate-300 dark:bg-white/20'}`} />
                  <div className={`w-8 h-1 rounded-full ${currentStep >= 3 ? 'bg-[#D4AF37]' : 'bg-slate-300 dark:bg-white/20'}`} />
                  <div className={`w-3 h-3 rounded-full ${currentStep >= 3 ? 'bg-[#D4AF37]' : 'bg-slate-300 dark:bg-white/20'}`} />
                </div>
                <button
                  type="button"
                  onClick={handleResetForm}
                  className="text-xs text-neutral-500 hover:text-[#D4AF37] underline transition-colors"
                >
                  Start Over / Reset Draft
                </button>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-card-dark border border-slate-200 dark:border-[#D4AF37]/25 rounded-3xl shadow-2xl p-6 sm:p-8">
            {errors.submit && (
              <div role="alert" className="mb-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400">
                {errors.submit}
              </div>
            )}
            {currentStep === 0 && renderIntroStep()}
            {currentStep === 1 && <Step1BasicDetails data={formData} onChange={handleInputChange} errors={errors} />}
            {currentStep === 2 && <Step2Documents data={formData} onChange={handleUpdates} errors={errors} />}
            {currentStep === 3 && <Step3Vehicle data={formData} onChange={handleUpdates} errors={errors} />}
            {currentStep === 4 && renderSuccessStep()}

            <div className="mt-8 flex justify-between">
              {currentStep > 0 && currentStep < 4 && (
                <button type="button" onClick={handlePrevious} className="px-6 py-3 border border-slate-300 dark:border-white/15 rounded-xl text-neutral-700 dark:text-neutral-300 hover:border-[#D4AF37]/50 font-semibold text-sm">
                  Previous
                </button>
              )}
              {currentStep > 0 && currentStep < 3 && (
                <button 
                  type="button" 
                  onClick={handleNext} 
                  disabled={isSubmitting}
                  className="ml-auto px-7 py-3 bg-[#D4AF37] hover:bg-[#ffe088] text-black font-extrabold rounded-xl disabled:opacity-50 shadow-lg text-sm transition-all"
                >
                  {isSubmitting ? 'Processing...' : 'Next Step \u2192'}
                </button>
              )}
              {currentStep === 3 && (
                <button 
                  type="button" 
                  onClick={handleNext} 
                  disabled={isSubmitting}
                  className="ml-auto px-8 py-3.5 bg-gradient-to-r from-[#D4AF37] to-[#FACC15] hover:brightness-105 text-black font-black rounded-xl disabled:opacity-50 shadow-lg text-sm transition-all"
                >
                  {isSubmitting ? 'Submitting Application...' : 'Complete Driver Registration \u2192'}
                </button>
              )}
            </div>
          </div>

          <div className="mt-8 text-center space-y-4">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Already registered? <Link href="/login" className="text-[#D4AF37] hover:text-[#ffe088] hover:underline font-semibold">Sign in here</Link>
            </p>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 flex items-center justify-center gap-2">
              <FaBuilding className="text-[#D4AF37]" /> Managing a fleet or group? <Link href="/drivers/group-register" className="text-[#D4AF37] hover:text-[#ffe088] hover:underline font-semibold">Register Driver Group</Link>
            </p>
          </div>

        </div>
      </div>
    </MainLayout>
  );
}
