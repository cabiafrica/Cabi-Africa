import React, { useState } from 'react';
import { Upload, CheckCircle, Loader2, X, ShieldCheck } from 'lucide-react';
import apiClient from '@/lib/apiClient';

export interface DocumentsData {
  nationalIdUrl: string;
  drivingLicenseUrl: string;
  psvBadgeUrl: string;
  passportPhotoUrl: string;
  aiVerified: boolean;
  aiScore: number;
  userId?: string;
}

interface Props {
  data: DocumentsData;
  onChange: (updates: Partial<DocumentsData>) => void;
  errors: Partial<Record<keyof DocumentsData, string>>;
}

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_BYTES = 5 * 1024 * 1024; // 5MB

const FIELD_TO_DOC_TYPE: Record<string, string> = {
  nationalIdUrl: 'nationalId',
  drivingLicenseUrl: 'drivingLicense',
  psvBadgeUrl: 'psvBadge',
  passportPhotoUrl: 'passportPhoto',
};

export const Step2Documents: React.FC<Props> = ({ data, onChange, errors }) => {
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifError, setVerifError] = useState<string | null>(null);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<Partial<Record<keyof DocumentsData, string>>>({});
  const [files, setFiles] = useState<Partial<Record<keyof DocumentsData, File>>>({});

  const handleFileUpload = async (field: keyof DocumentsData, file: File) => {
    setUploadErrors(prev => ({ ...prev, [field]: undefined }));

    if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
      setUploadErrors(prev => ({ ...prev, [field]: 'Unsupported file type. Upload PNG, JPG, WEBP, or PDF.' }));
      return;
    }

    if (file.size > MAX_BYTES) {
      setUploadErrors(prev => ({ ...prev, [field]: 'File exceeds the 5MB maximum size.' }));
      return;
    }

    const token =
      typeof window !== 'undefined'
        ? sessionStorage.getItem('cabi_driver_onboarding_token') ||
          localStorage.getItem('authToken') ||
          localStorage.getItem('token')
        : null;

    if (!token) {
      setUploadErrors(prev => ({
        ...prev,
        [field]: 'Session expired. Please complete Step 1 or sign in before uploading documents.',
      }));
      return;
    }

    setUploadingField(String(field));
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('documentType', FIELD_TO_DOC_TYPE[String(field)] || 'document');

      const response = await fetch('/api/driver-leads/upload-document', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const result = await response.json();
      if (!response.ok || !result.success || !result.url) {
        setUploadErrors(prev => ({
          ...prev,
          [field]: result.message || 'Upload failed. Please try again.',
        }));
        return;
      }

      setFiles(prev => ({ ...prev, [field]: file }));
      onChange({ [field]: result.url });
    } catch {
      setUploadErrors(prev => ({
        ...prev,
        [field]: 'Network error while uploading document. Please try again.',
      }));
    } finally {
      setUploadingField(null);
    }
  };

  const runAIVerification = async () => {
    if (!data.userId) {
      setVerifError('User ID missing. Please complete Step 1 first.');
      return;
    }

    setIsVerifying(true);
    setVerifError(null);

    try {
      const formData = new FormData();
      Object.entries(files).forEach(([key, file]) => {
        if (file) formData.append(key, file);
      });

      const response = await apiClient.post('/verification/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      const result = response.data;
      onChange({
        aiVerified: result.status === 'VERIFIED',
        aiScore: Math.round((result.confidenceScore || 0) * 100)
      });

      if (result.status === 'FAILED') {
        setVerifError(`Verification failed: ${result.rejectionReason}`);
      }
    } catch (err: any) {
      console.error(err);
      setVerifError(err.response?.data?.message || 'Automated pre-check unavailable; our compliance team will review manually.');
    } finally {
      setIsVerifying(false);
    }
  };

  const renderUploadBox = (title: string, field: keyof DocumentsData, isMandatory = true) => {
    const hasFile = !!data[field];
    const isUploading = uploadingField === String(field);
    const fieldError = uploadErrors[field] || errors[field];

    return (
      <div className="space-y-1.5">
        <div className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${hasFile ? 'border-emerald-400 bg-emerald-500/10' : fieldError ? 'border-red-500/70 bg-red-500/5' : 'border-slate-300 dark:border-white/15 hover:border-[#D4AF37]'}`}>
          <div className="flex flex-col items-center justify-center space-y-3">
            {isUploading ? (
              <>
                <Loader2 className="w-8 h-8 text-[#D4AF37] animate-spin" />
                <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">Uploading {title}...</p>
              </>
            ) : hasFile ? (
              <>
                <CheckCircle className="w-9 h-9 text-emerald-500" />
                <p className="font-medium text-emerald-600 dark:text-emerald-400">{title} Uploaded</p>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ [field]: '' });
                    setFiles(prev => ({ ...prev, [field]: undefined }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onChange({ [field]: '' });
                      setFiles(prev => ({ ...prev, [field]: undefined }));
                    }
                  }}
                  className="text-sm text-red-500 hover:underline flex items-center gap-1"
                >
                  <X className="w-4 h-4" /> Remove
                </button>
              </>
            ) : (
              <>
                <div className="w-12 h-12 bg-[#D4AF37]/15 border border-[#D4AF37]/30 rounded-full flex items-center justify-center text-[#D4AF37]">
                  <Upload className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-medium text-slate-900 dark:text-white">{title} {isMandatory ? '*' : ''}</p>
                  <p className="text-xs text-neutral-500 mt-1">PNG, JPG, WEBP or PDF up to 5MB</p>
                </div>
                <input
                  type="file"
                  id={`file-${field}`}
                  aria-label={title}
                  className="hidden"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileUpload(field, file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => document.getElementById(`file-${field}`)?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      document.getElementById(`file-${field}`)?.click();
                    }
                  }}
                  className="px-4 py-2 mt-2 text-sm bg-white dark:bg-surface-dark border border-slate-300 dark:border-white/15 rounded-xl shadow-sm hover:border-[#D4AF37] font-semibold"
                >
                  Browse File
                </button>
              </>
            )}
          </div>
        </div>
        {fieldError && <p className="text-xs text-red-500 font-medium">{fieldError}</p>}
      </div>
    );
  };

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="border-b border-gray-200 dark:border-gray-700 pb-4">
        <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
          2. Identity & Documents
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Upload clear, legible photos of your National ID and Driving License. All documents are securely encrypted for compliance review.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {renderUploadBox('National ID (Front & Back)', 'nationalIdUrl', true)}
        {renderUploadBox('Driving License', 'drivingLicenseUrl', true)}
        {renderUploadBox('Official Passport Photo (Optional)', 'passportPhotoUrl', false)}
        {renderUploadBox('PSV Badge (Optional)', 'psvBadgeUrl', false)}
      </div>

      {(errors.nationalIdUrl || errors.drivingLicenseUrl) && (
        <p className="text-sm text-red-500">Please upload both your National ID and Driving License before proceeding.</p>
      )}

      {/* Optional AI Pre-Verification Section */}
      <div className="mt-8 bg-[#D4AF37]/10 rounded-2xl p-6 border border-[#D4AF37]/30">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h4 className="font-bold text-slate-900 dark:text-[#ffe088] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#D4AF37]" /> Instant Document Pre-Check (Optional)
            </h4>
            <p className="text-sm text-neutral-700 dark:text-neutral-300">
              {data.aiVerified
                ? `Pre-check complete (${data.aiScore}% match).`
                : 'Run an optional automated quality pre-check now, or click Next Step to continue with standard compliance review.'}
            </p>
          </div>

          <button
            type="button"
            onClick={runAIVerification}
            disabled={isVerifying || data.aiVerified || !data.nationalIdUrl || !data.drivingLicenseUrl}
            className="px-6 py-2.5 bg-[#D4AF37] hover:bg-[#ffe088] disabled:bg-neutral-500 disabled:cursor-not-allowed text-black font-extrabold rounded-xl transition-colors flex items-center gap-2 whitespace-nowrap shadow-md"
          >
            {isVerifying ? (
              <><Loader2 className="animate-spin w-4 h-4" /> Verifying...</>
            ) : data.aiVerified ? (
              <><CheckCircle className="w-4 h-4" /> Verified</>
            ) : (
              'Verify Documents'
            )}
          </button>
        </div>
        {verifError && (
          <div className="mt-4 p-3 bg-amber-100 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 text-sm rounded-lg border border-amber-200 dark:border-amber-800/30">
            {verifError}
          </div>
        )}
      </div>
      {errors.aiVerified && <p className="text-sm text-red-500">{errors.aiVerified}</p>}
    </div>
  );
};
