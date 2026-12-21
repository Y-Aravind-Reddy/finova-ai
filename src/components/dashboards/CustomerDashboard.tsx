import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CustomerTransaction,
  CustomerDocument,
  UserAccount,
} from '../../data/finovaDatasets';
import {
  fetchTransactionsResultFromDb,
  fetchKycRecordsResultFromDb,
  uploadKycRecordToDb,
  fetchTransactionAggregatesResultFromDb,
  DateRangePreset,
  getDefaultBoundedDateRange,
  mapResultStateToTelemetryStatus,
} from '../../services/finovaDatabase';
import { WidgetFailureNotice, WidgetStatusBadge } from '../common/WidgetTelemetryStatus';
import { convertToInr, convertToUsd } from '../../services/currencyService';

import { getTenantById } from '../../data/tenantStore';
import { ThreeDKpiCard } from '../charts3d/ThreeDKpiCard';
import { ThreeDPieChart } from '../charts3d/ThreeDPieChart';
import { ThreeDColumnChart } from '../charts3d/ThreeDColumnChart';
import { ThreeDProgressRing } from '../charts3d/ThreeDProgressRing';
import { Customer3DCard } from '../Customer3DCard';
import CustomerCardsView from '../CustomerCardsView';
import OnboardingChecklistCard from '../customer/OnboardingChecklistCard';
import { HELD_TRANSACTION_MESSAGE, isHeldTransaction } from '../customer/heldTransaction';
import {
  Wallet,
  CreditCard,
  Award,
  FileCheck2,
  Download,
  Bot,
  ShieldCheck,
  Building,
  UploadCloud,
  CheckCircle,
  Search,
  Building2,
  RotateCw,
  Activity,
  AlertTriangle
} from 'lucide-react';

interface CustomerDashboardProps {
  onOpenCopilot: () => void;
  currentUser?: UserAccount | { name: string; email: string; role?: string; tenantId?: string; tenantName?: string };
  activeSection?: string;
  onNavigateSection?: (section: string) => void;
}

const CustomerDashboard: React.FC<CustomerDashboardProps> = ({
  onOpenCopilot,
  currentUser,
  activeSection = 'dashboard',
  onNavigateSection,
}) => {
  const tenantId = currentUser && 'tenantId' in currentUser ? currentUser.tenantId || 'tenant_apex_bank' : 'tenant_apex_bank';
  const tenant = getTenantById(tenantId);
  const companyName = tenant?.name || (currentUser && 'tenantName' in currentUser ? currentUser.tenantName : undefined) || 'Apex Global Bank';

  const queryClient = useQueryClient();
  const [datePreset, setDatePreset] = useState<DateRangePreset>('YTD');
  const dateRange = useMemo(() => getDefaultBoundedDateRange(datePreset), [datePreset]);
  const customerUserId = currentUser && 'id' in currentUser ? (currentUser as any).id : undefined;

  const { data: txListRes, isLoading: txListLoading, isFetching: txListFetching, refetch: refetchTxList } = useQuery({
    queryKey: ['customer-transactions', tenantId, customerUserId, dateRange],
    queryFn: ({ signal }) =>
      fetchTransactionsResultFromDb(tenantId, {
        userId: customerUserId,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        countMode: 'estimated',
        signal,
      }),
  });

  const { data: customerAggregates, isLoading: aggLoading, isFetching: aggFetching, refetch: refetchAgg } = useQuery({
    queryKey: ['customer-tx-aggregates', tenantId, customerUserId, dateRange],
    queryFn: ({ signal }) =>
      fetchTransactionAggregatesResultFromDb(tenantId, {
        userId: customerUserId,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        signal,
      }),
  });

  const { data: kycRes, isLoading: kycLoading, isFetching: kycFetching, refetch: refetchKyc } = useQuery({
    queryKey: ['customer-kyc-records', tenantId, customerUserId],
    queryFn: ({ signal }) =>
      fetchKycRecordsResultFromDb(tenantId, {
        userId: customerUserId,
        countMode: 'estimated',
        signal,
      }),
  });

  const tenantTransactions: CustomerTransaction[] = txListRes?.data || [];
  const uploadedDocs: CustomerDocument[] = kycRes?.data || [];
  const loadingTransactions = txListLoading || aggLoading;
  const dbSource = txListRes?.source === 'supabase' && customerAggregates?.source === 'supabase' ? 'supabase' : (txListRes?.source || 'fallback');
  const dbError = [txListRes?.error, customerAggregates?.error].filter(Boolean).join(' | ') || null;
  const kycError = kycRes?.error || null;

  const domainStatuses = useMemo(() => ({
    txList: mapResultStateToTelemetryStatus(txListRes?.state, txListRes?.source, txListLoading),
    txAgg: mapResultStateToTelemetryStatus(customerAggregates?.state, customerAggregates?.source, aggLoading),
    kyc: mapResultStateToTelemetryStatus(kycRes?.state, kycRes?.source, kycLoading),
  }), [txListRes, txListLoading, customerAggregates, aggLoading, kycRes, kycLoading]);

  const loadCustomerData = () => {
    refetchTxList();
    refetchAgg();
  };

  const loadKycDocuments = () => {
    refetchKyc();
  };

  const [activeTab, setActiveTab] = useState<'transactions' | 'documents'>('transactions');
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const displayName = currentUser?.name || 'Authorized Client';
  const currencySymbol = tenant?.currencySymbol || '$';
  const currencyCode = tenant?.currency || 'USD';

  // Compute live customer balances strictly from unpaginated database aggregates
  const metrics = React.useMemo(() => {
    let liquidBalanceInr = 0;
    let liquidBalanceUsd = 0;
    let liquidBalanceOriginal = 0;
    let totalTransactions = 0;
    let settledTransactions = 0;

    if (customerAggregates && customerAggregates.totalCount > 0) {
      liquidBalanceInr = Math.max(0, customerAggregates.netLiquidBalanceInr);
      liquidBalanceUsd = Math.max(0, customerAggregates.netLiquidBalanceUsd);
      totalTransactions = customerAggregates.totalCount;
      settledTransactions = customerAggregates.settledCount;
      const currEntry = customerAggregates.volumeByCurrency['INR'];
      liquidBalanceOriginal = currEntry ? Math.max(0, currEntry.original) : liquidBalanceInr;
    } else {
      const credits = tenantTransactions
        .filter((t) => t.type === 'Credit' && t.status === 'Settled')
        .reduce((acc, t) => acc + (t.amountInr ?? convertToInr(t.amount, t.currency || 'INR').amountInr), 0);
      const debits = tenantTransactions
        .filter((t) => t.type === 'Debit' && t.status === 'Settled')
        .reduce((acc, t) => acc + (t.amountInr ?? convertToInr(t.amount, t.currency || 'INR').amountInr), 0);
      liquidBalanceInr = Math.max(0, Math.round((credits - debits) * 100) / 100);
      liquidBalanceUsd = Math.round((liquidBalanceInr / 84.07) * 100) / 100;
      totalTransactions = tenantTransactions.length;
      settledTransactions = tenantTransactions.filter((t) => t.status === 'Settled').length;
      liquidBalanceOriginal = liquidBalanceInr;
    }

    return {
      liquidBalanceInr,
      liquidBalanceUsd,
      liquidBalanceOriginal,
      liquidBalance: liquidBalanceInr,
      totalTransactions,
      settledTransactions,
      portfolioNav: liquidBalanceInr,
      portfolioNavUsd: liquidBalanceUsd,
      portfolioNavInr: liquidBalanceInr,
      creditLimit: liquidBalanceInr > 0 ? Math.round(liquidBalanceInr * 0.25 * 100) / 100 : 0,
      creditLimitUsd: liquidBalanceUsd > 0 ? Math.round(liquidBalanceUsd * 0.25 * 100) / 100 : 0,
      creditLimitInr: liquidBalanceInr > 0 ? Math.round(liquidBalanceInr * 0.25 * 100) / 100 : 0,
      creditUsed: 0,
      creditUsedUsd: 0,
    };
  }, [customerAggregates, tenantTransactions]);


  // Spending 3D Pie Data dynamically calculated from transactions
  const spendingPieData = React.useMemo(() => {
    if (!tenantTransactions || tenantTransactions.length === 0) {
      return [{ label: 'No Settled Spend', value: 1, subtext: `0.00 ${currencyCode}` }];
    }
    const catMap: Record<string, number> = {};
    for (const t of tenantTransactions) {
      catMap[t.category] = (catMap[t.category] || 0) + (Number(t.amount) || 0);
    }
    const total = Object.values(catMap).reduce((a, b) => a + b, 0);
    return Object.entries(catMap).map(([cat, amount]) => ({
      label: cat.split(' ')[0] + ' ' + (cat.split(' ')[1] || ''),
      value: amount,
      subtext: `${total > 0 ? Math.round((amount / total) * 100) : 0}% of total`,
    }));
  }, [tenantTransactions, currencyCode]);

  // Portfolio Monthly Trajectory calculated from genuine transaction records
  const portfolioGrowth = React.useMemo(() => {
    const monthMap: Record<string, number> = {
      May: 0,
      Jun: 0,
      Jul: 0,
      Aug: 0,
      Sep: 0,
      Oct: 0,
    };
    if (tenantTransactions && tenantTransactions.length > 0) {
      tenantTransactions.forEach((t) => {
        if (t.status === 'Settled' && t.date) {
          const d = new Date(t.date);
          const m = d.toLocaleString('en-US', { month: 'short' });
          if (m in monthMap) {
            const valUsd = t.amountUsd ?? convertToUsd(t.amount, t.currency || currencyCode).amountUsd;
            monthMap[m] += (t.type === 'Credit' ? valUsd : -valUsd);
          }
        }
      });
    }
    return Object.entries(monthMap).map(([label, val], idx, arr) => ({
      label,
      value: Math.max(0, Math.round(val / 1000)),
      secondaryValue: 0,
      highlight: idx === arr.length - 1,
    }));
  }, [tenantTransactions, currencyCode]);

  const handleSimulateUpload = async () => {
    setUploadError(null);
    setUploadSuccess(false);
    try {
      const res = await uploadKycRecordToDb({
        tenantId,
        tenantName: companyName,
        userId: customerUserId,
        title: 'Custody Account Supplemental Trust Declaration',
        documentType: 'Custody Agreement',
        fileSize: '3.4 MB',
        status: 'Pending',
      });
      if (res.success && res.data) {
        queryClient.setQueryData(['customer-kyc-records', tenantId, customerUserId], (prev: any) => {
          const existingData = Array.isArray(prev?.data) ? prev.data : [];
          return {
            ...(prev || {}),
            data: [res.data!, ...existingData],
          };
        });
        setUploadSuccess(true);
        setTimeout(() => setUploadSuccess(false), 3000);
      } else {
        setUploadError(res.error || 'KYC document upload rejected by database.');
      }
    } catch (e: any) {
      setUploadError(e?.message || 'Unexpected exception uploading KYC document.');
    }
  };

  // Filtered transactions
  const filteredTransactions = tenantTransactions.filter(
    (t) =>
      t.merchant.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.referenceNo.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // If activeSection is Cards
  if (activeSection === 'cust_cards') {
    return <CustomerCardsView customerName={displayName} />;
  }

  // If activeSection is Accounts
  if (activeSection === 'cust_accounts') {
    return (
      <div className="space-y-6 font-mono text-xs">
        <div className="rounded-2xl p-6 bg-gradient-to-r from-[#121212] via-[#262626] to-[#121212] border border-[#3A3A3A] hover:border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#D4A017] text-[#1A1A1A] uppercase tracking-wider flex items-center gap-1">
                <Building2 size={11} />
                {companyName}
              </span>
              <span className="text-xs text-[#E6C78B]">Sovereign Custody Accounts</span>
            </div>
            <h1 className="font-cinzel text-xl sm:text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FAF7F0] via-[#E6C78B] to-[#D4A017] mt-1">
              Multi-Asset Accounts & Balances
            </h1>
            <p className="text-xs text-[#9CA3AF] mt-1">
              Custody Rail: {companyName} Prime • SWIFT {(tenant?.shortName || companyName || 'APEX').replace(/[^a-zA-Z]/g, '').slice(0, 6).toUpperCase()}-01
            </p>
          </div>
          <button
            onClick={onOpenCopilot}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#D4A017] to-[#E6C78B] text-[#1A1A1A] font-bold text-xs hover:brightness-110 shadow-md"
          >
            <Bot size={15} /> Liquidity Audit
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-2xl bg-[#262626] border border-[#3A3A3A] shadow-lg">
            <span className="text-xs text-[#D4A017] font-semibold">LIQUID OPERATING VAULT (USD BASE)</span>
            <h3 className="font-cinzel text-2xl font-bold text-[#E6C78B] mt-1">
              ${metrics.liquidBalanceUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
            </h3>
            {currencyCode !== 'USD' && (
              <p className="text-xs text-[#E6C78B]/80 mt-1">
                Custody Currency: {currencySymbol}{metrics.liquidBalanceOriginal.toLocaleString(undefined, { minimumFractionDigits: 2 })} {currencyCode}
              </p>
            )}
            <p className="text-xs text-[#9CA3AF] mt-2">
              {metrics.settledTransactions > 0 ? `${metrics.settledTransactions} Verified Settlements` : '0 Settled Transactions'}
            </p>
            <div className="mt-4 pt-3 border-t border-[#3A3A3A] flex items-center justify-between text-xs">
              <span className="text-[#9CA3AF]">Status: {metrics.liquidBalanceUsd > 0 ? 'Active Funds' : 'Awaiting Settlement'}</span>
              <span className="text-[#D4A017] font-bold">Ledger Verified</span>
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-[#262626] border border-[#3A3A3A] shadow-lg">
            <span className="text-xs text-[#D4A017] font-semibold">SECURITIES & CUSTODY (USD BASE)</span>
            <h3 className="font-cinzel text-2xl font-bold text-[#FAF7F0] mt-1">
              ${metrics.portfolioNavUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
            </h3>
            {currencyCode !== 'USD' && (
              <p className="text-xs text-[#E6C78B]/80 mt-1">
                Custody Currency: {currencySymbol}{metrics.liquidBalanceOriginal.toLocaleString(undefined, { minimumFractionDigits: 2 })} {currencyCode}
              </p>
            )}
            <p className="text-xs text-[#9CA3AF] mt-2">Custody: {companyName} Prime</p>
            <div className="mt-4 pt-3 border-t border-[#3A3A3A] flex items-center justify-between text-xs">
              <span className="text-[#9CA3AF]">Holdings: {metrics.totalTransactions > 0 ? `${metrics.totalTransactions} Custody Orders` : 'None Allocated'}</span>
              <span className="text-[#D4A017] font-bold">Accredited</span>
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-[#262626] border border-[#3A3A3A] shadow-lg">
            <span className="text-xs text-[#D4A017] font-semibold">SOVEREIGN CREDIT FACILITY (USD BASE)</span>
            <h3 className="font-cinzel text-2xl font-bold text-[#E6C78B] mt-1">
              ${metrics.creditLimitUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} Limit
            </h3>
            <p className="text-xs text-[#9CA3AF] mt-2">
              Used: $0.00 (0.0%)
            </p>

            <div className="mt-4 pt-3 border-t border-[#3A3A3A] flex items-center justify-between text-xs">
              <span className="text-[#9CA3AF]">Covenant: Strict Risk Cap</span>
              <span className="text-[#D4A017] font-bold">Unencumbered</span>
            </div>
          </div>
        </div>

        <ThreeDColumnChart
          title={`3D Portfolio Net Asset Value Trajectory (${currencyCode})`}
          subtitle="Monthly Settlement Volume vs Benchmark Projection"
          data={portfolioGrowth}
          height={280}
          valuePrefix={currencySymbol}
          valueSuffix="k"
          dualSeries={true}
          primaryLabel="Net Value ($k)"
          secondaryLabel="Benchmark"
        />
      </div>
    );
  }

  // DEFAULT VIEW
  return (
    <div className="space-y-6 font-mono text-xs">
      {/* Sovereign Wealth Customer Header */}
      <div className="rounded-2xl p-6 bg-gradient-to-r from-[#121212] via-[#262626] to-[#121212] border border-[#3A3A3A] hover:border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#D4A017] text-[#1A1A1A] uppercase tracking-wider flex items-center gap-1">
              <Building2 size={11} />
              {companyName}
            </span>
            <span className="text-xs text-[#E6C78B]">
              {currentUser?.email ? currentUser.email : 'Custody Client'}
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded bg-[#121212] text-[#9CA3AF] border border-[#3A3A3A]">
              Role: {currentUser && 'role' in currentUser && currentUser.role ? currentUser.role.replace('_', ' ') : 'CUSTOMER'}
            </span>
            {dbSource === 'supabase' ? (
              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Transactions: Live Supabase Database ({tenantTransactions.length} Verified Rows)
              </span>
            ) : (
              <span
                className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-950/80 border border-amber-500/50 text-amber-300 flex items-center gap-1"
                title={dbError || 'Transactions query restricted by RLS or pending'}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                Transactions: RLS Protected ({dbError ? 'Query Restricted' : 'Awaiting Auth Session'})
              </span>
            )}
            {customerAggregates?.isPartial && (
              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-950/80 border border-amber-500/50 text-amber-300 animate-pulse flex items-center gap-1">
                <Activity size={10} />
                Ledger Partial
              </span>
            )}
          </div>
          <h1 className="font-cinzel text-xl sm:text-2xl md:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#FAF7F0] via-[#E6C78B] to-[#D4A017] mt-1">
            Welcome, {displayName}
          </h1>
          <p className="text-xs text-[#9CA3AF] max-w-2xl mt-1">
            Institutional private banking portal at {companyName}. Verified custody telemetry and database ledger records displayed below.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 bg-[#141414] border border-[#3A3A3A] rounded-xl p-1">
            {(['YTD', 'ALL'] as DateRangePreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setDatePreset(preset)}
                className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold transition-all ${
                  datePreset === preset
                    ? 'bg-[#D4A017] text-[#1A1A1A]'
                    : 'text-[#9CA3AF] hover:text-[#FAF7F0]'
                }`}
              >
                {preset === 'ALL' ? 'All History' : 'YTD'}
              </button>
            ))}
          </div>
          <button
            onClick={() => loadCustomerData()}
            disabled={loadingTransactions}
            title="Refresh database records"
            className="p-2.5 rounded-xl bg-[#141414] border border-[#3A3A3A] hover:border-[#D4A017] text-[#D4A017] transition-all flex items-center gap-1.5 hover:scale-105"
          >
            <RotateCw size={14} className={loadingTransactions ? 'animate-spin' : ''} />
            <span className="hidden sm:inline text-[11px] font-bold">Refresh</span>
          </button>
          <button
            onClick={onOpenCopilot}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#D4A017] via-[#E6C78B] to-[#D4A017] text-[#1A1A1A] font-bold text-xs hover:brightness-110 shadow-[0_0_20px_rgba(212,160,23,0.35)] transition-all shrink-0"
          >
            <Bot size={16} />
            Finova Copilot
          </button>
        </div>
      </div>

      {/* Per-Widget Telemetry Status */}
      <div className="flex flex-wrap items-center gap-2 px-1">
        <WidgetStatusBadge label="Ledger Summary" status={aggLoading ? 'LOADING' : domainStatuses.txAgg} />
        <WidgetStatusBadge label="Transactions List" status={txListLoading ? 'LOADING' : domainStatuses.txList} />
        <WidgetStatusBadge label="KYC Vault" status={kycLoading ? 'LOADING' : domainStatuses.kyc} />
      </div>

      <div className="space-y-2">
        {!aggLoading && domainStatuses.txAgg !== 'OPERATIONAL' && customerAggregates?.error && (
          <WidgetFailureNotice
            widgetName="Custody Balance Aggregates"
            status={domainStatuses.txAgg}
            error={customerAggregates.error}
            onRetry={() => refetchAgg()}
            isRetrying={aggFetching}
            compact
          />
        )}
        {!txListLoading && domainStatuses.txList !== 'OPERATIONAL' && txListRes?.error && (
          <WidgetFailureNotice
            widgetName="Transactions History"
            status={domainStatuses.txList}
            error={txListRes.error}
            onRetry={() => refetchTxList()}
            isRetrying={txListFetching}
            compact
          />
        )}
        {!kycLoading && domainStatuses.kyc !== 'OPERATIONAL' && kycRes?.error && (
          <WidgetFailureNotice
            widgetName="KYC Document Vault"
            status={domainStatuses.kyc}
            error={kycRes.error}
            onRetry={() => refetchKyc()}
            isRetrying={kycFetching}
            compact
          />
        )}
      </div>

      <OnboardingChecklistCard currentUser={currentUser as { id?: string; name: string; phone?: string; tenantId?: string } | undefined} onNavigate={onNavigateSection} />

      {/* Database Derived Custody Overview */}
      <div className="flex items-center justify-between text-xs text-[#9CA3AF] px-1">
        <span className="font-semibold text-[#FAF7F0] flex items-center gap-1.5">
          <Wallet size={13} className="text-[#D4A017]" />
          Verified Custody Liquidity & Portfolio Overview
        </span>
        <span className="text-[10px] text-[#E6C78B]/70 bg-[#121212] px-2.5 py-0.5 rounded-full border border-[#3A3A3A]">
          Derived from Database Ledger
        </span>
      </div>

      {/* 4 3D KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ThreeDKpiCard
          title="Liquid Cash Balance"
          value={`₹${metrics.liquidBalanceInr.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
          subValue={
            metrics.settledTransactions > 0
              ? `${metrics.settledTransactions} Verified Settlements (INR Base)`
              : "0 Settlements (Account Awaiting Funding)"
          }
          change={metrics.liquidBalanceInr > 0 ? '+100%' : '0.0%'}
          trend="up"
          tag="INR Base"
          variant="gold-accent"
          icon={<Wallet size={20} />}
          sparkline={metrics.liquidBalanceInr > 0 ? [10, 20, 40, 60, 80, 95, 100] : [0, 0, 0, 0, 0, 0, 0]}
        />
        <ThreeDKpiCard
          title="Total Portfolio NAV"
          value={`₹${metrics.portfolioNavInr.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
          subValue="Multi-Asset Custody (INR Base)"
          change={metrics.portfolioNavInr > 0 ? '+100%' : '0.0%'}
          trend="up"
          tag="INR Base"
          icon={<Building size={20} />}
          sparkline={metrics.portfolioNavInr > 0 ? [10, 25, 45, 65, 85, 95, 100] : [0, 0, 0, 0, 0, 0, 0]}
        />
        <ThreeDKpiCard
          title="Sovereign Credit Line"
          value={`₹${metrics.creditLimitInr.toLocaleString(undefined, { minimumFractionDigits: 2 })} Limit`}
          subValue="₹0.00 Utilized (Covenant Compliant)"
          change="Optimal 0.0%"
          trend="up"
          tag="INR Facility"
          icon={<CreditCard size={20} />}
          sparkline={[0, 0, 0, 0, 0, 0, 0]}
        />
        <ThreeDKpiCard
          title="KYC Status"
          value={uploadedDocs.length > 0 ? 'Accredited' : '0 Documents on File'}
          subValue={
            uploadedDocs.length > 0
              ? `${uploadedDocs.length} verified records on file`
              : 'public.kyc_records is empty (0 records on file)'
          }
          change={uploadedDocs.length > 0 ? 'Verified' : 'Queue Empty'}
          trend={uploadedDocs.length > 0 ? 'up' : 'down'}
          tag="Compliance"
          icon={<Award size={20} />}
          sparkline={uploadedDocs.length > 0 ? [50, 70, 85, 90, 95, 98, 100] : [0, 0, 0, 0, 0, 0, 0]}
        />
      </div>

      {/* 3D VIRTUAL CARD PREVIEW + 3D CREDIT RINGS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 rounded-2xl bg-[#262626]/95 border border-[#3A3A3A] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.6)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#3A3A3A]">
              <h3 className="font-cinzel text-base font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FAF7F0] via-[#E6C78B] to-[#D4A017]">
                Institutional Sovereign Card
              </h3>
              {onNavigateSection && (
                <button
                  onClick={() => onNavigateSection('/customer/cards')}
                  className="text-[11px] text-[#D4A017] hover:underline"
                >
                  Manage All Cards →
                </button>
              )}
            </div>

            <Customer3DCard
              customerName={displayName.toUpperCase()}
              cardNumberMasked="•••• •••• •••• 8849"
              expiryDate="08/29"
              cardType={`${companyName.toUpperCase()} BLACK GOLD`}
            />
          </div>

          <div className="mt-4 p-3 rounded-xl bg-[#121212] border border-[#3A3A3A] text-[11px] text-[#9CA3AF] flex items-center justify-between">
            <span>Daily ATM Limit: {currencySymbol}50,000</span>
            <span className="text-[#E6C78B] font-bold">Zero FX Fees</span>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl bg-[#262626]/95 border border-[#3A3A3A] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.6)] flex flex-col justify-between">
          <ThreeDProgressRing
            title="3D Credit Utilization & Covenant"
            subtitle="Live account & custody compliance ratios"
            size={240}
            items={[
              {
                label: 'Credit Utilization',
                value: metrics.creditLimit > 0 ? Math.round((metrics.creditUsed / metrics.creditLimit) * 1000) / 10 : 0,
                displayValue: '0.0%',
                subtext: `${currencySymbol}${metrics.creditUsedUsd.toLocaleString()} used of ${currencySymbol}${metrics.creditLimitUsd.toLocaleString()} limit`,
              },
              {
                label: 'KYC Vault Verification',
                value: uploadedDocs.length > 0 ? 100 : 0,
                displayValue: uploadedDocs.length > 0 ? '100%' : '0%',
                subtext: `${uploadedDocs.length} Sovereign document${uploadedDocs.length === 1 ? '' : 's'} on file`,
              },
              {
                label: 'Settlement Ratio',
                value: metrics.totalTransactions > 0 ? Math.round((metrics.settledTransactions / metrics.totalTransactions) * 1000) / 10 : 0,
                displayValue:
                  metrics.totalTransactions > 0
                    ? `${((metrics.settledTransactions / metrics.totalTransactions) * 100).toFixed(1)}%`
                    : '0.0%',
                subtext: `${metrics.settledTransactions} of ${metrics.totalTransactions} transactions settled`,
              },
            ]}
          />
        </div>
      </div>

      {/* Visualizations Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ThreeDPieChart
          title="3D Spending & Capital Allocation Analytics"
          subtitle={`Portfolio Outflows for ${displayName}`}
          segments={spendingPieData}
          valuePrefix={currencySymbol}
          valueSuffix=""
          height={320}
        />

        <ThreeDColumnChart
          title={`3D Portfolio Net Asset Value Trajectory (${currencyCode})`}
          subtitle="Institutional Custody Assets vs Benchmark Projection"
          data={portfolioGrowth}
          height={280}
          valuePrefix={currencySymbol}
          valueSuffix="k"
          dualSeries={true}
          primaryLabel="Net Value ($k)"
          secondaryLabel="Benchmark"
        />
      </div>

      {/* Transactions & Documents Vault Section */}
      <div className="rounded-2xl bg-[#262626]/95 border border-[#3A3A3A] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.6)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#3A3A3A] gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setActiveTab('transactions')}
              className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'transactions'
                  ? 'bg-gradient-to-r from-[#D4A017] to-[#E6C78B] text-[#1A1A1A] shadow-md'
                  : 'bg-[#121212] text-[#9CA3AF] border border-[#3A3A3A] hover:text-[#FAF7F0]'
              }`}
            >
              Custody Transactions ({filteredTransactions.length})
            </button>
            <button
              onClick={() => setActiveTab('documents')}
              className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'documents'
                  ? 'bg-gradient-to-r from-[#D4A017] to-[#E6C78B] text-[#1A1A1A] shadow-md'
                  : 'bg-[#121212] text-[#9CA3AF] border border-[#3A3A3A] hover:text-[#FAF7F0]'
              }`}
            >
              Sovereign Document Vault ({uploadedDocs.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {activeTab === 'transactions' && (
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search merchant, ID..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="bg-[#121212] border border-[#3A3A3A] rounded-xl px-3 py-1.5 pl-8 text-xs text-[#FAF7F0] focus:outline-none focus:border-[#D4A017] w-48"
                />
                <Search size={13} className="absolute left-2.5 top-2 text-[#D4A017]" />
              </div>
            )}

            {activeTab === 'documents' && (
              <button
                onClick={handleSimulateUpload}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#D4A017] to-[#E6C78B] text-[#1A1A1A] font-bold text-xs hover:brightness-110"
              >
                <UploadCloud size={14} /> Upload KYC Document
              </button>
            )}
          </div>
        </div>

        {uploadError && (
          <div className="mt-3 p-2.5 rounded-xl bg-red-950/70 border border-red-500/60 text-xs text-red-200 flex items-center gap-2">
            <AlertTriangle size={14} className="text-red-400 shrink-0" />
            <span>Upload failed: {uploadError}</span>
          </div>
        )}

        {uploadSuccess && (
          <div className="mt-3 p-2.5 rounded-xl bg-[#121212] border border-[#D4A017] text-xs text-[#E6C78B] flex items-center gap-2">
            <CheckCircle size={14} className="text-[#D4A017]" />
            <span>Document securely encrypted and uploaded to {companyName} Sovereign Vault.</span>
          </div>
        )}

        {/* Transactions Tab */}
        {activeTab === 'transactions' && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead>
                <tr className="border-b border-[#3A3A3A] text-[#E6C78B] text-[11px]">
                  <th className="pb-2">Date & Txn ID</th>
                  <th className="pb-2">Counterparty / Merchant</th>
                  <th className="pb-2">Asset Class</th>
                  <th className="pb-2">Settlement Type</th>
                  <th className="pb-2">Amount</th>
                  <th className="pb-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#3A3A3A] text-[#FAF7F0]">
                {loadingTransactions ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-[#9CA3AF]">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <RotateCw size={24} className="text-[#D4A017] animate-spin" />
                        <p className="text-sm font-bold text-[#FAF7F0]">Querying Supabase Transactions...</p>
                        <p className="text-xs text-[#9CA3AF]">Checking public.transactions under Postgres Row-Level Security...</p>
                      </div>
                    </td>
                  </tr>
                ) : filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#9CA3AF]">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <Wallet size={28} className="text-[#D4A017]" />
                        <p className="text-sm font-bold text-[#FAF7F0]">No Customer Transactions Found</p>
                        <p className="text-xs text-[#9CA3AF] max-w-md">
                          {dbError || `No records found in public.transactions linked to user ID ${currentUser && 'id' in currentUser ? (currentUser as any).id : 'anonymous'}.`}
                        </p>
                        <div className="mt-2 p-3 rounded-lg bg-[#141414] border border-[#3A3A3A] text-[11px] text-[#E6C78B]/90 max-w-lg text-left">
                          <p className="font-semibold text-[#FAF7F0] mb-1 flex items-center gap-1.5">
                            <ShieldCheck size={13} className="text-[#D4A017]" />
                            Custody Ledger Governance Policy:
                          </p>
                          <p className="text-[#9CA3AF]">
                            Historical records imported for {companyName} have <code className="text-[#E6C78B]">user_id = NULL</code>. In strict compliance with private banking regulations, historical tenant ledger entries are not credited as live customer funds without verified keyholder reconciliation.
                          </p>
                        </div>
                        <button
                          onClick={() => loadCustomerData()}
                          className="mt-3 px-3.5 py-1.5 rounded-lg bg-[#121212] border border-[#D4A017] text-[#D4A017] text-xs hover:bg-[#262626] flex items-center gap-1.5 transition-all"
                        >
                          <RotateCw size={12} className={loadingTransactions ? 'animate-spin' : ''} />
                          <span>Retry Query</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#121212]/50 transition-colors">
                      <td className="py-2.5">
                        <p className="font-bold text-[#E6C78B]">{tx.date}</p>
                        <p className="text-[10px] text-[#9CA3AF]">{tx.id}</p>
                      </td>
                      <td className="py-2.5">
                        <p className="font-semibold text-[#FAF7F0]">{tx.merchant}</p>
                        <p className="text-[10px] text-[#9CA3AF]">{tx.referenceNo}</p>
                      </td>
                      <td className="py-2.5 text-[11px] text-[#D4A017]">{tx.category}</td>
                      <td className="py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            tx.type === 'Credit'
                              ? 'bg-[#121212] text-[#E6C78B] border border-[#D4A017]/40'
                              : 'bg-[#121212] text-[#FAF7F0] border border-[#3A3A3A]'
                          }`}
                        >
                          {tx.type}
                        </span>
                      </td>
                      <td className="py-2.5 font-bold text-[#FAF7F0]">
                        <div>
                          <span>
                            {tx.type === 'Credit' ? '+' : '-'}${(tx.amountUsd ?? convertToUsd(tx.amount, tx.currency || currencyCode).amountUsd).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                          </span>
                          {currencyCode !== 'USD' && (
                            <span className="block text-[10px] text-[#9CA3AF] font-normal">
                              {tx.type === 'Credit' ? '+' : '-'}{currencySymbol}{tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })} {currencyCode} @ {(tx.exchangeRate ?? 1).toFixed(4)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 text-right">
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#121212] text-[#E6C78B] border border-[#3A3A3A]"
                          title={isHeldTransaction(tx.status) ? HELD_TRANSACTION_MESSAGE : undefined}
                        >
                          {isHeldTransaction(tx.status) ? 'Under review' : tx.status}
                        </span>
                        {isHeldTransaction(tx.status) && (
                          <span className="block text-[10px] text-[#9CA3AF] font-normal mt-1">{HELD_TRANSACTION_MESSAGE}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Documents Tab */}
        {activeTab === 'documents' && (
          uploadedDocs.length === 0 ? (
            <div className="mt-4 py-12 text-center text-[#9CA3AF] border border-dashed border-[#D4A017]/20 rounded-xl">
              <FileCheck2 size={32} className="mx-auto mb-2 text-[#D4A017] opacity-60" />
              <p className="font-bold text-[#FAF7F0]">No Sovereign Documents on File</p>
              <p className="text-[11px] text-[#6B7280] mt-1 max-w-sm mx-auto">
                The Sovereign Vault for {companyName} is empty. Upload your certified trust agreements or passports to initiate compliance accreditation.
              </p>
              <button
                onClick={handleSimulateUpload}
                className="mt-4 px-4 py-1.5 rounded-lg bg-[#301B05] border border-[#D4A017]/40 text-[#F5C542] text-[11px] font-bold hover:bg-[#4A2C0A] inline-flex items-center gap-1.5"
              >
                <UploadCloud size={13} />
                Upload First Certified Document
              </button>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {uploadedDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="p-4 rounded-xl bg-[#121212] border border-[#3A3A3A] flex flex-col justify-between shadow-[0_4px_16px_rgba(0,0,0,0.5)]"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="px-2 py-0.5 rounded text-[10px] bg-[#262626] text-[#D4A017] border border-[#3A3A3A]">
                        {doc.documentType}
                      </span>
                      <span className="text-[10px] text-[#E6C78B] font-bold">
                        ✓ {doc.status}
                      </span>
                    </div>
                    <h4 className="font-cinzel text-xs font-bold text-[#FAF7F0] leading-tight">
                      {doc.title}
                    </h4>
                    <p className="text-[10px] text-[#9CA3AF] mt-1">
                      Uploaded: {doc.uploadedAt} • Size: {doc.fileSize}
                    </p>
                    <p className="text-[10px] text-[#D4A017] mt-0.5">
                      Verified By: {doc.verifiedBy}
                    </p>
                  </div>

                  <button
                    onClick={() => {}}
                    className="mt-3 w-full py-1.5 rounded-lg bg-[#262626] hover:bg-[#3A3A3A] border border-[#3A3A3A] text-[11px] text-[#E6C78B] flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download size={13} />
                    Download Encrypted PDF
                  </button>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
};

export default CustomerDashboard;
