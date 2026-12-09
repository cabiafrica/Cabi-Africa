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

const EMPTY_COMPANY: CompanyProfile = {
  id: '',
  name: 'No Corporate Account Selected',
  kraPin: '—',
  address: 'Nairobi, Kenya',
  overQuotaCount: 0,
  costCenters: [],
  invoices: [],
};

export const CorporateBillingConsole: React.FC = () => {
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [companyList, setCompanyList] = useState<Array<{ id: string; name: string }>>([]);
  const [companyStore, setCompanyStore] = useState<Record<string, CompanyProfile>>({});
  const [activeInvoicePreview, setActiveInvoicePreview] = useState<CorporateInvoice | null>(null);
  const [editingCenterId, setEditingCenterId] = useState<string | null>(null);
  const [budgetInputStr, setBudgetInputStr] = useState<string>('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);

  const currentCompany = companyStore[selectedCompanyId] || EMPTY_COMPANY;
  const costCenters = currentCompany.costCenters;
  const invoices = currentCompany.invoices;

  const loadCompanyDetails = async (accountId: string, baseProfile?: Partial<CompanyProfile>) => {
    if (!accountId) return;
    setSyncing(true);
    setErrorMessage(null);
    try {
      const [acctRes, ccRes, invRes] = await Promise.all([
        dispatchApiClient.get(`/corporate/accounts/${accountId}`),
        dispatchApiClient.get(`/corporate/cost-centers/${accountId}`),
        dispatchApiClient.get(`/corporate/invoices/${accountId}`),
      ]);

      const acc = acctRes.data?.account || {};
      const rawCenters = Array.isArray(ccRes.data?.costCenters) ? ccRes.data.costCenters : [];
      const rawInvoices = Array.isArray(invRes.data?.invoices) ? invRes.data.invoices : [];

      const mappedCenters: CostCenter[] = rawCenters.map((c: any) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        monthlyBudget: Number(c.monthlyBudget ?? c.allocatedBudget ?? 0),
        currentSpent: Number(c.currentSpend ?? c.currentSpent ?? 0),
        employeeCount: Number(c.employeeCount ?? 0),
      }));

      const mappedInvoices: CorporateInvoice[] = rawInvoices.map((inv: any) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        companyName: inv.companyName || acc.companyName || baseProfile?.name || 'Corporate Client',
        billingPeriod: inv.billingMonth || inv.billingPeriod || 'Current Period',
        subtotal: Number(inv.subtotal || 0),
        vatRate: Number(inv.vatRatePercent ?? 16) / 100,
        vatAmount: Number(inv.vatAmount || 0),
        totalPayable: Number(inv.totalAmount ?? inv.totalPayable ?? 0),
        status: inv.status === 'PAID' ? 'PAID' : inv.status === 'OVERDUE' ? 'OVERDUE' : 'PENDING_APPROVAL',
        issuedAt: inv.issuedAt ? new Date(inv.issuedAt).toISOString().slice(0, 10) : '',
        dueDate: inv.dueDate ? new Date(inv.dueDate).toISOString().slice(0, 10) : '',
      }));

      const overQuotaCount = mappedCenters.filter((c) => c.monthlyBudget > 0 && c.currentSpent > c.monthlyBudget).length;

      setCompanyStore((prev) => ({
        ...prev,
        [accountId]: {
          id: accountId,
          name: acc.companyName || baseProfile?.name || 'Corporate Client',
          kraPin: acc.kraPin || '—',
          address: acc.billingContactEmail || 'Nairobi, Kenya',
          overQuotaCount,
          costCenters: mappedCenters,
          invoices: mappedInvoices,
        },
      }));
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || err?.message || 'Failed to sync corporate billing ledger.');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    let active = true;
    const loadAccounts = async () => {
      setSyncing(true);
      setErrorMessage(null);
      try {
        const res = await dispatchApiClient.get('/corporate/accounts');
        const rows = Array.isArray(res.data?.accounts) ? res.data.accounts : [];
        if (!active) return;
        const list = rows.map((a: any) => ({ id: a.id, name: a.companyName }));
        setCompanyList(list);
        if (list.length > 0) {
          const initialId = list[0].id;
          setSelectedCompanyId(initialId);
          await loadCompanyDetails(initialId, { name: list[0].name });
        }
      } catch (err: any) {
        if (active) {
          setErrorMessage(err?.response?.data?.message || 'Failed to load corporate accounts from dispatch service.');
        }
      } finally {
        if (active) setSyncing(false);
      }
    };
    loadAccounts();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (selectedCompanyId) {
      loadCompanyDetails(selectedCompanyId);
    }
  }, [selectedCompanyId]);

  const totalBudget = costCenters.reduce((acc, c) => acc + c.monthlyBudget, 0);
  const totalSpent = costCenters.reduce((acc, c) => acc + c.currentSpent, 0);
  const totalEmployees = costCenters.reduce((acc, c) => acc + c.employeeCount, 0);
  const spentPct = totalBudget > 0 ? ((totalSpent / totalBudget) * 100).toFixed(1) : '0.0';
  const pendingVatRemittance = invoices
    .filter(i => i.status === 'PENDING_APPROVAL' || i.status === 'OVERDUE')
    .reduce((acc, i) => acc + i.vatAmount, 0);

  const handleMarkInvoicePaid = async (invoiceId: string) => {
    setErrorMessage(null);
    try {
      await dispatchApiClient.post(`/corporate/invoices/${invoiceId}/pay`, {
        paymentReference: `ADMIN_EFT_${Date.now()}`,
      });
      await loadCompanyDetails(selectedCompanyId);
      if (activeInvoicePreview?.id === invoiceId) {
        setActiveInvoicePreview(prev => prev ? { ...prev, status: 'PAID' } : null);
      }
      setActionMessage(`Invoice marked as PAID and persisted to ${currentCompany.name} ledger.`);
      setTimeout(() => setActionMessage(null), 3500);
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to mark invoice as paid.');
    }
  };

  const handleGenerateInvoice = async () => {
    if (!selectedCompanyId) return;
    setErrorMessage(null);
    try {
      const month = new Date().toISOString().slice(0, 7);
      await dispatchApiClient.post(`/corporate/invoices/${selectedCompanyId}/generate`, { billingMonth: month });
      await loadCompanyDetails(selectedCompanyId);
      setActionMessage(`Issued consolidated tax invoice for ${currentCompany.name} (${month}).`);
      setTimeout(() => setActionMessage(null), 3500);
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to generate monthly invoice.');
    }
  };

  const handleSaveBudgetCap = async (centerId: string) => {
    const newBudget = parseInt(budgetInputStr.replace(/[^0-9]/g, ''), 10);
    if (!newBudget || newBudget <= 0) return;
    setErrorMessage(null);
    try {
      await dispatchApiClient.patch(`/corporate/cost-centers/${centerId}/budget`, {
        monthlyBudget: newBudget,
      });
      setEditingCenterId(null);
      await loadCompanyDetails(selectedCompanyId);
      setActionMessage(`Persisted monthly quota cap of KES ${newBudget.toLocaleString()}.`);
      setTimeout(() => setActionMessage(null), 3000);
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to update cost center monthly budget.');
    }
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
    a.download = `corporate-billing-${selectedCompanyId || 'all'}-${Date.now()}.csv`;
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
              {companyList.length === 0 ? (
                <option value="">No corporate accounts yet</option>
              ) : (
                companyList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>

            <button
              onClick={handleGenerateInvoice}
              disabled={!selectedCompanyId || syncing}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-[3px] transition-colors disabled:opacity-50"
            >
              <Receipt className="w-3.5 h-3.5" />
              Issue Invoice
            </button>

            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 rounded-[3px] transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              Export CSV
            </button>

            <button
              onClick={() => loadCompanyDetails(selectedCompanyId)}
              disabled={!selectedCompanyId || syncing}
              className="px-3.5 py-1.5 text-xs font-semibold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black rounded-[3px] transition-all shadow-sm shadow-amber-500/20 whitespace-nowrap shrink-0 active:scale-95 disabled:opacity-50"
            >
              {syncing ? 'Syncing...' : 'Sync Ledger'}
            </button>
          </div>
        }
      />

      {errorMessage && (
        <div className="p-3.5 bg-rose-950/40 border border-rose-800/80 rounded-[4px] text-rose-300 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage(null)} className="text-rose-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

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
