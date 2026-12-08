import Link from 'next/link';
import {
  ShieldCheck,
  Landmark,
  Percent,
  Lock,
  Award,
  PhoneCall,
  ArrowLeft,
  CheckCircle2,
  Scale,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';

export default function SaccoTermsPage() {
  return (
    <MainLayout
      title="Partner SACCO Terms & Conditions | CABI Africa"
      description="Official Terms and Conditions governing driver participation in the CABI Partner SACCO Savings & Match Program."
    >
      <div className="bg-slate-50 dark:bg-surface-dark transition-colors duration-300 min-h-screen py-12 sm:py-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-8">
            <Link
              href="/terms-of-service"
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-neutral-600 dark:text-neutral-400 hover:text-[#D4AF37] dark:hover:text-[#D4AF37] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Terms of Service</span>
            </Link>
          </div>

          <div className="rounded-3xl bg-white dark:bg-card-dark border border-slate-200 dark:border-white/10 p-6 sm:p-10 shadow-sm mb-8 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-[#D4AF37]/10 rounded-full blur-3xl pointer-events-none" />

            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37] text-[11px] font-extrabold uppercase tracking-widest mb-4">
              <Landmark className="w-3.5 h-3.5 text-[#D4AF37]" />
              Driver Welfare • SACCO Terms &amp; Conditions
            </div>

            <h1 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight mb-4">
              Partner SACCO{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#ffe088] via-[#FACC15] to-[#D4AF37]">
                Terms &amp; Conditions
              </span>
            </h1>

            <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-2xl">
              These Terms and Conditions govern optional enrollment by independent CABI driver-partners into the CABI Partner SACCO Savings &amp; Welfare Program facilitated by{' '}
              <strong>CABI FAST AFRICA LIMITED</strong> in partnership with licensed, SASRA-regulated Kenyan SACCO institutions.
            </p>

            <div className="mt-6 pt-6 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center gap-4 text-xs text-neutral-500 dark:text-neutral-400">
              <span><strong>Facilitator:</strong> CABI FAST AFRICA LIMITED</span>
              <span>•</span>
              <span><strong>Governing Law:</strong> Republic of Kenya (SACCO Societies Act)</span>
              <span>•</span>
              <span><strong>Enrollment:</strong> Optional for Driver Partners</span>
            </div>
          </div>

          <div className="bg-white dark:bg-card-dark border border-slate-200 dark:border-white/10 rounded-3xl p-6 sm:p-10 shadow-sm space-y-8 text-neutral-700 dark:text-neutral-300 leading-relaxed text-sm sm:text-base">
            <section>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-3 mb-3">
                <span className="w-7 h-7 rounded-lg bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center">
                  <Percent className="w-4 h-4" />
                </span>
                1. Automated Per-Trip Savings &amp; CABI Match
              </h2>
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 space-y-2.5 text-xs sm:text-sm">
                <p className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-slate-900 dark:text-white">2% Driver Share Contribution:</strong> Upon opting in, 2% of each completed trip&apos;s net driver fare is automatically remitted to your designated Partner SACCO share &amp; deposit account.
                  </span>
                </p>
                <p className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-slate-900 dark:text-white">3% CABI Match Bonus (First 6 Months):</strong> CABI contributes an additional 3% promotional match on qualifying trips during your initial six (6) months of active enrollment, creating a combined 5% savings rate.
                  </span>
                </p>
              </div>
            </section>

            <section>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-3 mb-3">
                <span className="w-7 h-7 rounded-lg bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </span>
                2. Minimum Six-Month Lock-In Period
              </h2>
              <p>
                Enrolled Partner SACCO contributions are subject to a mandatory minimum{' '}
                <strong className="text-slate-900 dark:text-white">six (6) month lock-in period</strong>{' '}
                from the date of first remittance. This period enables members to build qualifying deposit balances eligible for SACCO dividends, asset financing, and low-interest credit facilities under the partner SACCO&apos;s by-laws. Early withdrawal or unenrollment prior to completing 6 months forfeits unvested CABI bonus matching.
              </p>
            </section>

            <section>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-3 mb-3">
                <span className="w-7 h-7 rounded-lg bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center">
                  <Award className="w-4 h-4" />
                </span>
                3. Post-6-Month Bonus Continuity &amp; Badge Tiers
              </h2>
              <p>
                After the initial six (6) month introductory window, driver partners who maintain an active{' '}
                <strong className="text-slate-900 dark:text-white">Star or Elite Driver Badge</strong>{' '}
                in good standing remain eligible for ongoing CABI bonus matching tiers as published in the Driver Portal SACCO Dashboard. Standard 2% driver savings remittances continue uninterrupted unless the driver chooses to pause or opt out after the lock-in period.
              </p>
            </section>

            <section>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-3 mb-3">
                <span className="w-7 h-7 rounded-lg bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                4. Statutory Pension Contribution
              </h2>
              <p>
                Separate from optional Partner SACCO share enrollment, a statutory{' '}
                <strong className="text-slate-900 dark:text-white">Ksh 10 per-trip driver pension contribution</strong>{' '}
                applies to completed trips to support long-term driver retirement welfare in alignment with Kenyan social protection frameworks.
              </p>
            </section>

            <section>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-3 mb-3">
                <span className="w-7 h-7 rounded-lg bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center">
                  <Scale className="w-4 h-4" />
                </span>
                5. SACCO Custody, Dividends &amp; Dispute Resolution
              </h2>
              <p className="mb-3">
                CABI acts solely as a technology and remittance facilitator. All member shares, deposits, annual dividends, and loan facilities are custodied and administered directly by the licensed Partner SACCO under the SACCO Societies Regulatory Authority (SASRA) guidelines and the Partner SACCO&apos;s registered by-laws.
              </p>
              <p>
                Full remittance histories and enrollment controls are accessible at any time inside your{' '}
                <Link href="/drivers/sacco/manage" className="text-[#D4AF37] font-semibold hover:underline">
                  Driver SACCO Portal
                </Link>
                .
              </p>
            </section>

            <section className="pt-6 border-t border-slate-200 dark:border-white/10">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-base">
                    Need help with Partner SACCO enrollment?
                  </h3>
                  <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
                    Our Driver Support &amp; Welfare team is available to walk you through SACCO benefits.
                  </p>
                </div>
                <Link
                  href="/contact"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#D4AF37] text-black font-extrabold text-sm shadow hover:bg-[#ffe088] transition-colors shrink-0"
                >
                  <PhoneCall className="w-4 h-4" />
                  Contact Support
                </Link>
              </div>
            </section>
          </div>
        </div>
      </div>
    </MainLayout>
  );
}
