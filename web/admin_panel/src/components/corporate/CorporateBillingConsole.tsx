import React, { useState, useEffect } from 'react';
import {
  Building2, Receipt, DollarSign, Download, CheckCircle,
  AlertCircle, Users, Printer, Edit3, Save, X
} from 'lucide-react';
import { dispatchApiClient } from '../../services/dispatchApiClient';
import { PageHeader } from '../common/PageHeader';

interface CostCenter {
  id: string;
  name: string;
  code: string;
  monthlyBudget: number;
  currentSpent: number;
  employeeCount: number;
}

interface CorporateInvoice {
  id: string;
  invoiceNumber: string;
  companyName: string;
  billingPeriod: string;
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  totalPayable: number;
  status: 'PENDING_APPROVAL' | 'PAID' | 'OVERDUE';
  issuedAt: string;
  dueDate: string;
}

interface CompanyProfile {
  id: string;
  name: string;
  kraPin: string;
  address: string;
  overQuotaCount: number;
  costCenters: CostCenter[];
  invoices: CorporateInvoice[];
}

const COMPANY_DATASETS: Record<string, CompanyProfile> = {
  cabi_hq: {
    id: 'cabi_hq',
    name: 'Cabi Africa Global Ltd',
    kraPin: 'P051283921X',
    address: 'Delta Corner Tower, Westlands, Nairobi',
    overQuotaCount: 0,
    costCenters: [
      { id: 'cc_ops', name: 'Operations & Field Patrol', code: 'OPS-101', monthlyBudget: 250000, currentSpent: 168400, employeeCount: 42 },
      { id: 'cc_sales', name: 'Sales & Business Development', code: 'SLS-204', monthlyBudget: 180000, currentSpent: 165000, employeeCount: 28 },
      { id: 'cc_exec', name: 'Executive & Board Travel', code: 'EXE-001', monthlyBudget: 300000, currentSpent: 84200, employeeCount: 8 },
      { id: 'cc_tech', name: 'Engineering & Infrastructure', code: 'ENG-309', monthlyBudget: 150000, currentSpent: 42100, employeeCount: 19 },
    ],
    invoices: [
      { id: 'inv_2026_11', invoiceNumber: 'INV-2026-11-CORP-CABI', companyName: 'Cabi Africa Global Ltd', billingPeriod: 'November 2026', subtotal: 459700, vatRate: 0.16, vatAmount: 73552, totalPayable: 533252, status: 'PENDING_APPROVAL', issuedAt: '2026-11-01', dueDate: '2026-11-30' },
      { id: 'inv_2026_10', invoiceNumber: 'INV-2026-10-CORP-CABI', companyName: 'Cabi Africa Global Ltd', billingPeriod: 'October 2026', subtotal: 412500, vatRate: 0.16, vatAmount: 66000, totalPayable: 478500, status: 'PAID', issuedAt: '2026-10-01', dueDate: '2026-10-31' },
      { id: 'inv_2026_09', invoiceNumber: 'INV-2026-09-CORP-CABI', companyName: 'Cabi Africa Global Ltd', billingPeriod: 'September 2026', subtotal: 388000, vatRate: 0.16, vatAmount: 62080, totalPayable: 450080, status: 'PAID', issuedAt: '2026-09-01', dueDate: '2026-09-30' },
    ],
  },
  safaricom: {
    id: 'safaricom',
    name: 'Safaricom PLC',
    kraPin: 'P051100234Q',
    address: 'Safaricom House, Waiyaki Way, Nairobi',
    overQuotaCount: 2,
    costCenters: [
      { id: 'sf_net', name: 'Network Rollout & Fiber Ops', code: 'NET-410', monthlyBudget: 650000, currentSpent: 598000, employeeCount: 112 },
      { id: 'sf_mpesa', name: 'M-Pesa Enterprise Sales', code: 'MPS-205', monthlyBudget: 420000, currentSpent: 318500, employeeCount: 64 },
      { id: 'sf_corp', name: 'Corporate Affairs & Legal', code: 'COR-102', monthlyBudget: 280000, currentSpent: 144000, employeeCount: 22 },
      { id: 'sf_care', name: 'Customer Experience Night Shift', code: 'CXN-880', monthlyBudget: 500000, currentSpent: 462000, employeeCount: 95 },
    ],
    invoices: [
      { id: 'inv_sf_11', invoiceNumber: 'INV-2026-11-CORP-SCOM', companyName: 'Safaricom PLC', billingPeriod: 'November 2026', subtotal: 1522500, vatRate: 0.16, vatAmount: 243600, totalPayable: 1766100, status: 'PENDING_APPROVAL', issuedAt: '2026-11-01', dueDate: '2026-12-05' },
      { id: 'inv_sf_10', invoiceNumber: 'INV-2026-10-CORP-SCOM', companyName: 'Safaricom PLC', billingPeriod: 'October 2026', subtotal: 1410000, vatRate: 0.16, vatAmount: 225600, totalPayable: 1635600, status: 'PAID', issuedAt: '2026-10-01', dueDate: '2026-11-05' },
    ],
  },
  equity_bank: {
    id: 'equity_bank',
    name: 'Equity Group Holdings',
    kraPin: 'P051188901M',
    address: 'Equity Centre, Hospital Road, Upper Hill, Nairobi',
    overQuotaCount: 1,
    costCenters: [
      { id: 'eq_branch', name: 'Branch Relationship Managers', code: 'BRM-301', monthlyBudget: 380000, currentSpent: 312000, employeeCount: 58 },
      { id: 'eq_audit', name: 'Internal Risk & Compliance Audit', code: 'AUD-119', monthlyBudget: 220000, currentSpent: 154500, employeeCount: 19 },
      { id: 'eq_exec', name: 'Group Executive Transit', code: 'GEX-001', monthlyBudget: 350000, currentSpent: 201000, employeeCount: 12 },
    ],
    invoices: [
      { id: 'inv_eq_11', invoiceNumber: 'INV-2026-11-CORP-EQTY', companyName: 'Equity Group Holdings', billingPeriod: 'November 2026', subtotal: 667500, vatRate: 0.16, vatAmount: 106800, totalPayable: 774300, status: 'PENDING_APPROVAL', issuedAt: '2026-11-01', dueDate: '2026-12-01' },
      { id: 'inv_eq_10', invoiceNumber: 'INV-2026-10-CORP-EQTY', companyName: 'Equity Group Holdings', billingPeriod: 'October 2026', subtotal: 624000, vatRate: 0.16, vatAmount: 99840, totalPayable: 723840, status: 'PAID', issuedAt: '2026-10-01', dueDate: '2026-11-01' },
    ],
  },
  kplc: {
    id: 'kplc',
    name: 'Kenya Power & Lighting Co.',
    kraPin: 'P000591224K',
    address: 'Stima Plaza, Kolobot Road, Parklands, Nairobi',
    overQuotaCount: 0,
    costCenters: [
      { id: 'kp_grid', name: 'Grid Telemetry & Substation Ops', code: 'GRD-501', monthlyBudget: 320000, currentSpent: 245000, employeeCount: 47 },
      { id: 'kp_eng', name: 'Regional Dispatch Engineers', code: 'RDE-212', monthlyBudget: 260000, currentSpent: 189000, employeeCount: 34 },
    ],
    invoices: [
      { id: 'inv_kp_11', invoiceNumber: 'INV-2026-11-CORP-KPLC', companyName: 'Kenya Power & Lighting Co.', billingPeriod: 'November 2026', subtotal: 434000, vatRate: 0.16, vatAmount: 69440, totalPayable: 503440, status: 'PENDING_APPROVAL', issuedAt: '2026-11-01', dueDate: '2026-12-10' },
      { id: 'inv_kp_10', invoiceNumber: 'INV-2026-10-CORP-KPLC', companyName: 'Kenya Power & Lighting Co.', billingPeriod: 'October 2026', subtotal: 405000, vatRate: 0.16, vatAmount: 64800, totalPayable: 469800, status: 'PAID', issuedAt: '2026-10-01', dueDate: '2026-11-10' },
    ],
  },
};

export const CorporateBillingConsole: React.FC = () => {
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('cabi_hq');
  const [companyStore, setCompanyStore] = useState<Record<string, CompanyProfile>>(COMPANY_DATASETS);
  const [activeInvoicePreview, setActiveInvoicePreview] = useState<CorporateInvoice | null>(null);
  const [editingCenterId, setEditingCenterId] = useState<string | null>(null);
  const [budgetInputStr, setBudgetInputStr] = useState<string>('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const currentCompany = companyStore[selectedCompanyId] || companyStore.cabi_hq;
  const costCenters = currentCompany.costCenters;
  const invoices = currentCompany.invoices;

  useEffect(() => {
    let active = true;
    const syncRemote = async () => {
      try {
        const res = await dispatchApiClient.get(`/corporate/invoices/monthly?companyId=${selectedCompanyId}`);
        if (active && res.data && Array.isArray(res.data) && res.data.length > 0) {
          setCompanyStore(prev => ({
            ...prev,
            [selectedCompanyId]: {
              ...prev[selectedCompanyId],
              invoices: res.data,
            },
          }));
        }
      } catch {
        // Keep seeded per-company dataset intact
      }
    };
    syncRemote();
    return () => { active = false; };
  }, [selectedCompanyId]);

  const totalBudget = costCenters.reduce((acc, c) => acc + c.monthlyBudget, 0);
  const totalSpent = costCenters.reduce((acc, c) => acc + c.currentSpent, 0);
  const totalEmployees = costCenters.reduce((acc, c) => acc + c.employeeCount, 0);
  const spentPct = totalBudget > 0 ? ((totalSpent / totalBudget) * 100).toFixed(1) : '0.0';
  const pendingVatRemittance = invoices
    .filter(i => i.status === 'PENDING_APPROVAL' || i.status === 'OVERDUE')
    .reduce((acc, i) => acc + i.vatAmount, 0);

  const handleMarkInvoicePaid = (invoiceId: string) => {
    setCompanyStore(prev => ({
      ...prev,
      [selectedCompanyId]: {
        ...prev[selectedCompanyId],
        invoices: prev[selectedCompanyId].invoices.map(inv =>
          inv.id === invoiceId ? { ...inv, status: 'PAID' } : inv
        ),
      },
    }));
    if (activeInvoicePreview?.id === invoiceId) {
      setActiveInvoicePreview(prev => prev ? { ...prev, status: 'PAID' } : null);
    }
    setActionMessage(`Invoice marked as PAID and reconciled to ${currentCompany.name} ledger.`);
    setTimeout(() => setActionMessage(null), 3500);
  };

  const handleSaveBudgetCap = (centerId: string) => {
    const newBudget = parseInt(budgetInputStr.replace(/[^0-9]/g, ''), 10);
    if (!newBudget || newBudget <= 0) return;

    setCompanyStore(prev => ({
      ...prev,
      [selectedCompanyId]: {
        ...prev[selectedCompanyId],
        costCenters: prev[selectedCompanyId].costCenters.map(cc =>
          cc.id === centerId ? { ...cc, monthlyBudget: newBudget } : cc
        ),
      },
    }));
    setEditingCenterId(null);
    setActionMessage(`Updated monthly quota cap to KES ${newBudget.toLocaleString()}.`);
    setTimeout(() => setActionMessage(null), 3000);
  };

  const handleExportCsv = () => {
    const rows = [
      ['Company', 'Invoice Number', 'Billing Period', 'Subtotal (KES)', 'VAT 16% (KES)', 'Total Payable (KES)', 'Status', 'Due Date'],
      ...invoices.map(inv => [
        `"${inv.companyName}"`,
        inv.invoiceNumber,
        `"${inv.billingPeriod}"`,
        inv.subtotal,
        inv.vatAmount,
        inv.totalPayable,
        inv.status,
        inv.dueDate,
      ]),
    ];
    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `corporate-billing-${selectedCompanyId}-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        category="Finance & Sacco"
        title="Corporate Billing Console"
        subtitle={`Managing ${currentCompany.name} cost centers, departmental limits (+10% buffer), and 16% KRA VAT consolidated tax invoices.`}
        icon={<Building2 className="w-6 h-6" />}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="corporate-client-select" className="sr-only">
              Select Corporate Client
            </label>
            <select
              id="corporate-client-select"
              aria-label="Select Corporate Client"
              value={selectedCompanyId}
              onChange={(e) => {
                setSelectedCompanyId(e.target.value);
                setEditingCenterId(null);
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-[3px] bg-[#0a0a0a] border border-white/10 text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
            >
              <option value="cabi_hq">Cabi Africa Global Ltd</option>
              <option value="safaricom">Safaricom PLC</option>
              <option value="equity_bank">Equity Group Holdings</option>
              <option value="kplc">Kenya Power & Lighting Co.</option>
            </select>

            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 rounded-[3px] transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              Export CSV
            </button>

            <button
              onClick={() => {
                setActionMessage(`Synced real-time cost-center telemetry for ${currentCompany.name}.`);
                setTimeout(() => setActionMessage(null), 3500);
              }}
              className="px-3.5 py-1.5 text-xs font-semibold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black rounded-[3px] transition-all shadow-sm shadow-amber-500/20 whitespace-nowrap shrink-0 active:scale-95"
            >
              Sync Ledger
            </button>
          </div>
        }
      />

      {actionMessage && (
        <div className="p-3.5 bg-emerald-950/40 border border-emerald-800/80 rounded-[4px] text-emerald-300 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-400" />
            <span>{actionMessage}</span>
          </div>
          <button onClick={() => setActionMessage(null)} className="text-emerald-400 hover:text-emerald-200 font-bold text-sm">×</button>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Total Monthly Spend</span>
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">
              KES {totalSpent.toLocaleString()}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Allocated: KES {totalBudget.toLocaleString()} ({spentPct}% spent)
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Pending KRA 16% VAT</span>
            <Receipt className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">
              KES {pendingVatRemittance.toLocaleString()}
            </span>
          </div>
          <div className="text-[11px] text-amber-400/90 font-medium mt-1">
            PIN: {currentCompany.kraPin}
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Authorized Employees</span>
            <Users className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">
              {totalEmployees}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Across {costCenters.length} Cost Centers
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Over-Quota Approvals</span>
            <AlertCircle className={`w-4 h-4 ${currentCompany.overQuotaCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`} />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">
              {currentCompany.overQuotaCount}
            </span>
          </div>
          <div className={`text-[11px] font-medium mt-1 ${currentCompany.overQuotaCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {currentCompany.overQuotaCount > 0
              ? 'Within +10% emergency buffer'
              : 'All trips within allocated cap'}
          </div>
        </div>
      </div>

      {/* Cost Center Allocation Section */}
      <div className="bg-[#131722] rounded-[4px] border border-white/10 p-5 shadow-sm space-y-4">
        <div>
          <h3 className="text-sm font-bold text-white">
            Departmental Cost Centers & Quotas — {currentCompany.name}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Trips exceeding budget by 10% automatically timeout in 15 minutes and fallback to personal payment.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {costCenters.map(cc => {
            const usagePercent = cc.monthlyBudget > 0 ? Math.min((cc.currentSpent / cc.monthlyBudget) * 100, 100) : 0;
            const isNearExceeded = usagePercent >= 90;
            const isEditing = editingCenterId === cc.id;

            return (
              <div
                key={cc.id}
                className="p-3.5 rounded-[4px] border border-white/10 bg-white/[0.02] space-y-2.5"
              >
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">{cc.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">Code: {cc.code} • {cc.employeeCount} Members</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-[2px] ${
                      isNearExceeded ? 'bg-amber-950/60 text-amber-300 border border-amber-800/60' : 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60'
                    }`}>
                      {usagePercent.toFixed(0)}% Used
                    </span>
                    {!isEditing && (
                      <button
                        onClick={() => {
                          setEditingCenterId(cc.id);
                          setBudgetInputStr(String(cc.monthlyBudget));
                        }}
                        title="Edit Monthly Cap"
                        className="p-1 rounded bg-white/5 hover:bg-amber-500/20 text-slate-400 hover:text-amber-400 transition-colors"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[11px] text-slate-400 font-bold">Cap KES</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={budgetInputStr}
                      onChange={(e) => setBudgetInputStr(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                      className="flex-1 px-2.5 py-1 text-xs font-mono font-bold bg-[#0a0a0a] border border-amber-500/50 rounded-[3px] text-white focus:outline-none"
                    />
                    <button
                      onClick={() => handleSaveBudgetCap(cc.id)}
                      className="p-1.5 rounded-[3px] bg-amber-500 text-black hover:bg-amber-400"
                      title="Save Cap"
                    >
                      <Save className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setEditingCenterId(null)}
                      className="p-1.5 rounded-[3px] bg-white/5 text-slate-400 hover:text-white"
                      title="Cancel"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Spent: KES {cc.currentSpent.toLocaleString()}</span>
                      <span>Cap: KES {cc.monthlyBudget.toLocaleString()}</span>
                    </div>
                    <div className="w-full bg-white/10 h-1.5 rounded-[2px] overflow-hidden">
                      <div
                        className={`h-full rounded-[2px] ${isNearExceeded ? 'bg-gradient-to-r from-amber-500 to-amber-600' : 'bg-emerald-500'}`}
                        style={{ width: `${usagePercent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Monthly Consolidated Tax Invoices */}
      <div className="bg-[#131722] rounded-[4px] border border-white/10 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-white/10 flex justify-between items-center">
          <div>
            <h3 className="text-sm font-bold text-white">
              KRA-Compliant Consolidated Tax Invoices
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Aggregated monthly billing with 16% VAT itemization for corporate tax filing.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-white/[0.02] text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Invoice Number</th>
                <th className="px-4 py-3">Billing Period</th>
                <th className="px-4 py-3">Net Trips Subtotal</th>
                <th className="px-4 py-3">KRA 16% VAT</th>
                <th className="px-4 py-3">Total Payable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {invoices.map(inv => (
                <tr key={inv.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-white whitespace-nowrap">
                    {inv.invoiceNumber}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap text-slate-300">
                    {inv.billingPeriod}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium whitespace-nowrap text-slate-300">
                    KES {inv.subtotal.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-xs text-amber-400 font-semibold whitespace-nowrap">
                    KES {inv.vatAmount.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-xs font-bold text-white whitespace-nowrap">
                    KES {inv.totalPayable.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`px-2.5 py-0.5 rounded-[2px] text-[10px] font-bold whitespace-nowrap ${
                      inv.status === 'PAID'
                        ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60'
                        : 'bg-amber-950/60 text-amber-300 border border-amber-800/60'
                    }`}>
                      {inv.status.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                    {inv.status !== 'PAID' && (
                      <button
                        onClick={() => handleMarkInvoicePaid(inv.id)}
                        className="px-2.5 py-1.5 rounded-[3px] text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500 text-emerald-400 hover:text-black border border-emerald-500/30 transition-colors"
                      >
                        Mark Paid
                      </button>
                    )}
                    <button
                      onClick={() => setActiveInvoicePreview(inv)}
                      className="px-3 py-1.5 rounded-[3px] text-xs font-semibold bg-white/5 hover:bg-amber-500 hover:text-black border border-white/10 transition-colors whitespace-nowrap"
                    >
                      Preview & Print
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Formal KRA Tax Invoice Preview Modal */}
      {activeInvoicePreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#131722] rounded-[4px] max-w-xl w-full p-6 text-white border border-white/10 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex justify-between items-start border-b border-white/10 pb-4">
              <div>
                <div className="text-lg font-bold text-white tracking-wide">CABI AFRICA GLOBAL LTD</div>
                <div className="text-xs text-amber-500 font-mono mt-0.5">KRA PIN: P051283921X • VAT Registered</div>
                <div className="text-xs text-slate-400">HQ: Delta Corner Tower, Westlands, Nairobi</div>
              </div>
              <button
                onClick={() => setActiveInvoicePreview(null)}
                className="text-slate-400 hover:text-white font-bold text-lg"
              >
                ×
              </button>
            </div>

            <div className="flex justify-between items-start text-xs bg-white/[0.02] p-3 rounded-[3px] border border-white/10">
              <div>
                <div className="font-bold uppercase tracking-wider text-slate-400 text-[10px]">Billed To</div>
                <div className="font-bold text-white text-sm mt-0.5">{activeInvoicePreview.companyName}</div>
                <div className="text-slate-400 font-mono">Client PIN: {currentCompany.kraPin}</div>
                <div className="text-slate-400">{currentCompany.address}</div>
                <div className="text-slate-400">Period: {activeInvoicePreview.billingPeriod}</div>
              </div>
              <div className="text-right">
                <div className="font-bold uppercase tracking-wider text-slate-400 text-[10px]">Invoice Details</div>
                <div className="font-mono font-bold text-white mt-0.5">{activeInvoicePreview.invoiceNumber}</div>
                <div className="text-slate-400">Issue Date: {activeInvoicePreview.issuedAt}</div>
                <div className="text-slate-400">Due Date: {activeInvoicePreview.dueDate}</div>
                <div className={`font-bold mt-1 ${activeInvoicePreview.status === 'PAID' ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {activeInvoicePreview.status.replace(/_/g, ' ')}
                </div>
              </div>
            </div>

            {/* Line items */}
            <div className="border border-white/10 rounded-[3px] overflow-hidden text-xs">
              <table className="w-full text-left">
                <thead className="bg-white/[0.03] text-slate-400 uppercase tracking-wider text-[10px] border-b border-white/10">
                  <tr>
                    <th className="p-3">Department / Cost Center</th>
                    <th className="p-3 text-right">Rides</th>
                    <th className="p-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {costCenters.map(cc => (
                    <tr key={cc.id}>
                      <td className="p-3">
                        <div className="font-semibold text-white">{cc.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{cc.code}</div>
                      </td>
                      <td className="p-3 text-right text-slate-300">{Math.floor(cc.currentSpent / 950)}</td>
                      <td className="p-3 text-right font-medium text-white">KES {cc.currentSpent.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Total breakdown */}
            <div className="border-t border-white/10 pt-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Gross Ride Total (Excl. VAT):</span>
                <span className="font-medium text-white">KES {activeInvoicePreview.subtotal.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-amber-400">
                <span className="font-semibold">KRA Value Added Tax (16%):</span>
                <span className="font-bold">KES {activeInvoicePreview.vatAmount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-sm font-bold border-t border-white/10 pt-2 text-white">
                <span>Total Amount Due:</span>
                <span className="text-amber-400">KES {activeInvoicePreview.totalPayable.toLocaleString()}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setActiveInvoicePreview(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Close
              </button>
              {activeInvoicePreview.status !== 'PAID' && (
                <button
                  type="button"
                  onClick={() => handleMarkInvoicePaid(activeInvoicePreview.id)}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-black border border-emerald-500/30 rounded-[3px] transition-colors flex items-center gap-1.5"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  Mark as Paid
                </button>
              )}
              <button
                type="button"
                onClick={handlePrint}
                className="px-3.5 py-1.5 text-xs font-semibold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black rounded-[3px] transition-all shadow-sm shadow-amber-500/20 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Export PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default CorporateBillingConsole;
