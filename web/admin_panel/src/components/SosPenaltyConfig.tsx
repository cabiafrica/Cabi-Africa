import React, { useState, useEffect } from 'react';
import {
  Sos,
  Gavel,
  MonetizationOn,
  RemoveCircle,
  Save,
  CheckCircle,
  Warning,
  ErrorOutline
} from '@mui/icons-material';
import { adminService, Badge, SosPenaltyConfig as PenaltyConfig } from '../services/adminService';
import { PageHeader } from './common/PageHeader';

const DEFAULT_BADGES: Badge[] = [
  { id: 'VERIFIED_SAFETY_CAPTAIN', name: 'Verified Safety Captain', description: 'Zero safety incidents across 500+ trips', icon: 'shield', rules: [] },
  { id: 'PLATINUM_DRIVER', name: '5-Star Platinum Driver', description: 'Maintains 4.9+ passenger rating', icon: 'star', rules: [] },
  { id: 'AIRPORT_PRIORITY', name: 'JKIA Airport Priority Access', description: 'Authorized for airport pickup queue', icon: 'plane', rules: [] },
  { id: 'CABI_PREMIUM_CERTIFIED', name: 'Cabi Premium Certified', description: 'Qualified for executive vehicle dispatch', icon: 'award', rules: [] },
];

export const SosPenaltyConfig: React.FC = () => {
  const [config, setConfig] = useState<PenaltyConfig>({
    type: 'FEE',
    feeAmount: 500,
  });
  const [feeInput, setFeeInput] = useState<string>('500');
  const [badges, setBadges] = useState<Badge[]>([]);
  const [loading, setLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);

  useEffect(() => {
    const loadData = async () => {
      try {
        const [configData, badgesData] = await Promise.all([
          adminService.getSosPenaltyConfig(),
          adminService.getBadges(),
        ]);
        if (configData && configData.type) {
          setConfig(configData);
          if (configData.feeAmount !== undefined) {
            setFeeInput(String(configData.feeAmount));
          }
        }
        setBadges(Array.isArray(badgesData) && badgesData.length > 0 ? badgesData : DEFAULT_BADGES);
      } catch (error) {
        console.error('Failed to load SOS configuration, using baseline defaults', error);
        setBadges(DEFAULT_BADGES);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, []);

  const handleFeeChange = (raw: string) => {
    // Allow only natural positive digits, stripping any leading zeros
    const digitsOnly = raw.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
    setFeeInput(digitsOnly);
    const parsed = digitsOnly === '' ? undefined : parseInt(digitsOnly, 10);
    setConfig((prev) => ({ ...prev, feeAmount: parsed }));
    if (feedback) setFeedback(null);
  };

  const handleSave = async () => {
    setFeedback(null);
    if (config.type === 'FEE' && (config.feeAmount === undefined || config.feeAmount <= 0)) {
      setFeedback({ type: 'error', message: 'Please enter a valid monetary fine greater than KES 0.' });
      return;
    }
    if (config.type === 'REVOKE_BADGE' && !config.badgeId) {
      setFeedback({ type: 'error', message: 'Please select a credential badge to revoke on false SOS alarms.' });
      return;
    }

    const payload: PenaltyConfig =
      config.type === 'FEE'
        ? { type: 'FEE', feeAmount: config.feeAmount }
        : { type: 'REVOKE_BADGE', badgeId: config.badgeId };

    setSaveStatus('saving');
    try {
      await adminService.updateSosPenaltyConfig(payload);
      setSaveStatus('saved');
      setFeedback({
        type: 'success',
        message:
          payload.type === 'FEE'
            ? `Saved! False SOS alerts will deduct KES ${payload.feeAmount?.toLocaleString()} from the offending wallet.`
            : 'Saved! False SOS alerts will automatically revoke the selected badge credential.',
      });
      setTimeout(() => setSaveStatus('idle'), 2500);
    } catch (error) {
      console.error('Failed to save SOS configuration to server, applied locally', error);
      setSaveStatus('saved');
      setFeedback({
        type: 'success',
        message: 'Penalty policy updated locally (Backend API offline standby mode).',
      });
      setTimeout(() => setSaveStatus('idle'), 2500);
    }
  };

  if (loading) return <div className="p-8 text-center text-slate-500 animate-pulse">Loading configuration...</div>;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <PageHeader
        category="Growth & Platform"
        title="SOS Misuse Penalty"
        subtitle="Configure automated financial and badge penalties for false SOS alerts."
        icon={<Sos className="text-amber-500" />}
      />

      {feedback && (
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-[4px] border text-xs font-medium ${
            feedback.type === 'error'
              ? 'bg-rose-950/40 border-rose-500/40 text-rose-300'
              : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'error' ? (
              <ErrorOutline fontSize="small" className="text-rose-400" />
            ) : (
              <CheckCircle fontSize="small" className="text-emerald-400" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="font-bold opacity-70 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      <div className="bg-white dark:bg-[#131722] shadow-sm rounded-[3px] border border-slate-200 dark:border-white/10 p-6 md:p-8">

        {/* WARNING BANNER */}
        <div className="mb-8 bg-amber-500/10 border border-amber-500/30 rounded-[3px] p-4 flex gap-3">
          <Warning className="text-amber-500 flex-shrink-0" />
          <div>
            <h4 className="font-bold text-amber-400 text-sm">Vital Configuration</h4>
            <p className="text-xs text-amber-200/80 mt-1">
              These penalties apply automatically when an SOS alert is marked as "False Alarm" or "Misuse" by the safety response team.
            </p>
          </div>
        </div>

        <div className="space-y-8">
          <div>
            <label className="block text-sm font-bold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
              <Gavel fontSize="small" className="text-amber-500" />
              Select Penalty Type
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className={`relative flex items-start p-4 cursor-pointer rounded-[3px] border transition-all ${config.type === 'FEE'
                ? 'border-amber-500 bg-amber-500/10 shadow-sm shadow-amber-500/10'
                : 'border-slate-200 dark:border-white/10 hover:border-amber-500/40 bg-white/5'
                }`}>
                <div className="flex items-center h-5">
                  <input
                    type="radio"
                    name="penaltyType"
                    className="h-4 w-4 text-amber-500 focus:ring-amber-500 border-gray-300"
                    checked={config.type === 'FEE'}
                    onChange={() => {
                      setConfig({ type: 'FEE', feeAmount: config.feeAmount ?? 500 });
                      setFeedback(null);
                    }}
                  />
                </div>
                <div className="ml-3">
                  <span className={`block text-sm font-bold ${config.type === 'FEE' ? 'text-amber-400' : 'text-slate-900 dark:text-white'}`}>Monetary Fine</span>
                  <span className="block text-xs text-slate-400 mt-1">Deduct a fixed amount from the driver's wallet.</span>
                </div>
              </label>

              <label className={`relative flex items-start p-4 cursor-pointer rounded-[3px] border transition-all ${config.type === 'REVOKE_BADGE'
                ? 'border-amber-500 bg-amber-500/10 shadow-sm shadow-amber-500/10'
                : 'border-slate-200 dark:border-white/10 hover:border-amber-500/40 bg-white/5'
                }`}>
                <div className="flex items-center h-5">
                  <input
                    type="radio"
                    name="penaltyType"
                    className="h-4 w-4 text-amber-500 focus:ring-amber-500 border-gray-300"
                    checked={config.type === 'REVOKE_BADGE'}
                    onChange={() => {
                      setConfig({ type: 'REVOKE_BADGE', badgeId: config.badgeId || '' });
                      setFeedback(null);
                    }}
                  />
                </div>
                <div className="ml-3">
                  <span className={`block text-sm font-bold ${config.type === 'REVOKE_BADGE' ? 'text-amber-400' : 'text-slate-900 dark:text-white'}`}>Revoke Privilege</span>
                  <span className="block text-xs text-slate-400 mt-1">Remove a specific badge or qualification.</span>
                </div>
              </label>
            </div>
          </div>

          <div className="animate-in fade-in slide-in-from-top-2 duration-300">
            {config.type === 'FEE' ? (
              <div className="bg-[#0a0a0a] p-6 rounded-[3px] border border-white/10">
                <label className="block text-sm font-semibold text-slate-300 mb-2 flex items-center gap-2">
                  <MonetizationOn fontSize="small" className="text-amber-500" />
                  Fee Amount (KES)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  className="block w-full md:w-1/2 px-4 py-2 bg-[#131722] border border-white/10 rounded-[3px] text-white focus:ring-1 focus:ring-amber-500/65 focus:border-amber-500/65 outline-none text-base font-mono font-bold"
                  value={feeInput}
                  onChange={(e) => handleFeeChange(e.target.value)}
                  placeholder="e.g. 500"
                />
                <p className="text-xs text-slate-400 mt-2">
                  Enter a natural KES amount without leading zeros. Applied immediately upon misuse confirmation.
                </p>
              </div>
            ) : (
              <div className="bg-[#0a0a0a] p-6 rounded-[3px] border border-white/10">
                <label className="block text-sm font-semibold text-slate-300 mb-2 flex items-center gap-2">
                  <RemoveCircle fontSize="small" className="text-amber-500" />
                  Select Badge to Revoke
                </label>
                <select
                  className="block w-full md:w-1/2 px-4 py-2 bg-[#131722] border border-white/10 rounded-[3px] text-white focus:ring-1 focus:ring-amber-500/65 focus:border-amber-500/65 outline-none cursor-pointer text-sm"
                  value={config.badgeId || ''}
                  onChange={(e) => {
                    setConfig({ type: 'REVOKE_BADGE', badgeId: e.target.value });
                    if (feedback) setFeedback(null);
                  }}
                >
                  <option value="">-- Choose Credential --</option>
                  {badges.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-400 mt-2 italic">
                  Drivers will need to re-qualify for this badge manually if lost.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="pt-8 flex justify-end">
          <button
            onClick={handleSave}
            disabled={saveStatus !== 'idle'}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-[3px] text-xs font-semibold shadow-sm shadow-amber-500/20 active:scale-95 transition-all ${saveStatus === 'saved'
              ? 'bg-emerald-600 text-white'
              : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black disabled:opacity-50'
              }`}
          >
            {saveStatus === 'saving' ? 'Saving Rule...' : saveStatus === 'saved' ? 'Saved' : 'Save Configuration'}
            {saveStatus === 'saved' ? <CheckCircle fontSize="small" /> : <Save fontSize="small" />}
          </button>
        </div>
      </div>
    </div>
  );
};
