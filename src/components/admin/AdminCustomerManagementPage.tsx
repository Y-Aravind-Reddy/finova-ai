import React, { useState, useEffect, useCallback } from 'react';
import { Users, Search, Building2, RotateCw, ChevronLeft, ChevronRight, Database } from 'lucide-react';
import { UserAccount } from '../../data/finovaDatasets';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';

interface DirectoryRow {
  accountId: string;
  customerId: string;
  customerName: string;
  customerSegment: string | null;
  accountType: string | null;
  accountStatus: AccountStatus;
  kycStatus: string | null;
  branchCity: string | null;
  tenantId: string;
  txCount: number;
  lastTxDate: string | null;
  statusUpdatedAt: string | null;
}

type AccountStatus = 'Active' | 'Dormant' | 'Frozen' | 'Closed';

const ACCOUNT_STATUSES: AccountStatus[] = ['Active', 'Dormant', 'Frozen', 'Closed'];
const SEGMENTS = ['Retail', 'Premium', 'Private Banking', 'Business', 'Corporate'];
const PAGE_SIZE = 50;

const STATUS_STYLES: Record<AccountStatus, string> = {
  Active: 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300',
  Dormant: 'bg-zinc-800 border-zinc-600 text-zinc-300',
  Frozen: 'bg-sky-950/70 border-sky-500/50 text-sky-300',
  Closed: 'bg-red-950/60 border-red-500/50 text-red-300',
};

/**
 * Bank customer accounts from public.customer_accounts via the
 * get_customer_directory RPC (paged, server-side search + filters).
 * Admins change account_status through set_customer_account_status.
 */
const CustomerRecordsDirectory: React.FC<{ tenantId: string; companyName: string; canEditStatus: boolean }> = ({
  tenantId,
  companyName,
  canEditStatus,
}) => {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [segmentFilter, setSegmentFilter] = useState<string>('ALL');
  const [rows, setRows] = useState<DirectoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const changeStatus = async (row: DirectoryRow, next: AccountStatus) => {
    if (next === row.accountStatus) return;
    if (
      (next === 'Frozen' || next === 'Closed') &&
      !window.confirm(`Change ${row.customerName} (${row.accountId}) from ${row.accountStatus} to ${next}?`)
    ) {
      return;
    }
    setSavingId(row.accountId);
    setNotice(null);
    const { data, error: rpcErr } = await supabase.rpc('set_customer_account_status', {
      p_account_id: row.accountId,
      p_status: next,
    });
    setSavingId(null);
    if (rpcErr) {
      setNotice({ type: 'error', text: `Could not update ${row.accountId}: ${rpcErr.message}` });
      return;
    }
    const updatedAt = (data as { statusUpdatedAt?: string } | null)?.statusUpdatedAt ?? new Date().toISOString();
    setRows((prev) =>
      prev.map((r) => (r.accountId === row.accountId ? { ...r, accountStatus: next, statusUpdatedAt: updatedAt } : r))
    );
    setStatusCounts((prev) => ({
      ...prev,
      [row.accountStatus]: Math.max(0, (prev[row.accountStatus] || 0) - 1),
      [next]: (prev[next] || 0) + 1,
    }));
    setNotice({ type: 'ok', text: `${row.customerName} · ${row.accountId} is now ${next}.` });
  };

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc('get_customer_directory', {
      p_tenant_id: tenantId,
      p_search: debounced || null,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
      p_status: statusFilter,
      p_segment: segmentFilter,
    });
    if (rpcErr) {
      setError(
        /get_customer_directory|customer_accounts/i.test(rpcErr.message) || rpcErr.code === 'PGRST202'
          ? 'Customer accounts are not set up yet. Run migration 20261139_customer_accounts.sql in Supabase, then import datasets/customer_accounts_import.csv.'
          : rpcErr.message
      );
      setRows([]);
      setTotal(0);
      setStatusCounts({});
    } else {
      const d = (data || {}) as { total?: number; rows?: DirectoryRow[]; statusCounts?: Record<string, number> };
      setRows(Array.isArray(d.rows) ? d.rows : []);
      setTotal(Number(d.total) || 0);
      setStatusCounts(d.statusCounts || {});
    }
    setLoading(false);
  }, [tenantId, debounced, page, statusFilter, segmentFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="rounded-2xl bg-[#262626]/95 border border-[#3A3A3A] p-5 shadow-lg space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-[#3A3A3A]">
        <div>
          <h2 className="text-sm font-bold text-[#FAF7F0] flex items-center gap-2">
            <Database size={14} className="text-[#D4A017]" /> Bank Customer Records
          </h2>
          <p className="text-[10px] text-[#9CA3AF] mt-0.5">
            {loading ? 'Loading…' : `${total.toLocaleString('en-IN')} accounts`} in {companyName}
          </p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3 top-3 text-[#D4A017]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, customer ID or account ID..."
              className="w-full bg-[#121212] border border-[#3A3A3A] rounded-xl pl-9 pr-3 py-2 text-xs text-[#FAF7F0] focus:outline-none focus:border-[#D4A017]"
            />
          </div>
          <button
            onClick={load}
            title="Reload customer records"
            className="p-2 rounded-xl bg-[#121212] border border-[#3A3A3A] hover:border-[#D4A017] text-[#D4A017]"
          >
            <RotateCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[#9CA3AF] mr-1">Status:</span>
          {['ALL', ...ACCOUNT_STATUSES].map((s) => {
            const count =
              s === 'ALL'
                ? Object.values(statusCounts).reduce((a, b) => a + b, 0)
                : statusCounts[s] || 0;
            return (
              <button
                key={s}
                onClick={() => {
                  setStatusFilter(s);
                  setPage(0);
                }}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all ${
                  statusFilter === s
                    ? 'bg-gradient-to-r from-[#D4A017] to-[#E6C78B] text-[#1A1A1A]'
                    : 'bg-[#121212] text-[#9CA3AF] border border-[#3A3A3A] hover:border-[#D4A017]/50'
                }`}
              >
                {s} <span className="opacity-70">{count.toLocaleString('en-IN')}</span>
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-2 text-[#9CA3AF]">
          Segment:
          <select
            value={segmentFilter}
            onChange={(e) => {
              setSegmentFilter(e.target.value);
              setPage(0);
            }}
            className="bg-[#121212] border border-[#3A3A3A] rounded-lg px-2 py-1 text-[11px] text-[#FAF7F0] focus:outline-none focus:border-[#D4A017]"
          >
            <option value="ALL">All segments</option>
            {SEGMENTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>

      {notice && (
        <div
          className={`p-2.5 rounded-xl text-[11px] border ${
            notice.type === 'ok'
              ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
              : 'bg-[#2A0F0F] border-red-500/60 text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {error ? (
        <div className="p-3 rounded-xl bg-[#2A0F0F] border border-red-500/60 text-red-300 text-[11px]">{error}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-[#3A3A3A] text-[10px] uppercase text-[#E6C78B]">
                <th className="pb-3">Customer Name</th>
                <th className="pb-3">Account ID</th>
                <th className="pb-3">Customer Segment</th>
                <th className="pb-3">Account Type</th>
                <th className="pb-3">Account Status</th>
                <th className="pb-3 text-right">Transactions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#3A3A3A] text-[#FAF7F0]">
              {!loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#9CA3AF]">
                    No customer accounts match the current search and filters.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.accountId} className="hover:bg-[#121212]/50 transition-colors">
                    <td className="py-2.5">
                      <p className="font-semibold text-[#FAF7F0]">{r.customerName || '—'}</p>
                      <p className="text-[10px] text-[#9CA3AF]">{r.customerId}</p>
                    </td>
                    <td className="py-2.5 font-bold text-[#E6C78B]">{r.accountId}</td>
                    <td className="py-2.5">{r.customerSegment || '—'}</td>
                    <td className="py-2.5 text-[#FAF7F0]/80">{r.accountType || '—'}</td>
                    <td className="py-2.5">
                      {canEditStatus ? (
                        <select
                          value={r.accountStatus}
                          disabled={savingId === r.accountId}
                          onChange={(e) => changeStatus(r, e.target.value as AccountStatus)}
                          aria-label={`Account status for ${r.accountId}`}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border focus:outline-none cursor-pointer disabled:opacity-50 ${STATUS_STYLES[r.accountStatus]}`}
                        >
                          {ACCOUNT_STATUSES.map((s) => (
                            <option key={s} value={s} className="bg-[#121212] text-[#FAF7F0]">
                              {s}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_STYLES[r.accountStatus]}`}
                        >
                          {r.accountStatus}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-right text-[#9CA3AF]">{r.txCount.toLocaleString('en-IN')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {!error && total > PAGE_SIZE && (
        <div className="flex items-center justify-end gap-2 pt-2 text-[11px] text-[#9CA3AF]">
          <button
            disabled={page === 0 || loading}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="p-1.5 rounded-lg border border-[#3A3A3A] disabled:opacity-40 hover:border-[#D4A017]"
            aria-label="Previous page"
          >
            <ChevronLeft size={14} />
          </button>
          <span>
            Page {page + 1} of {pageCount.toLocaleString('en-IN')}
          </span>
          <button
            disabled={page + 1 >= pageCount || loading}
            onClick={() => setPage((p) => p + 1)}
            className="p-1.5 rounded-lg border border-[#3A3A3A] disabled:opacity-40 hover:border-[#D4A017]"
            aria-label="Next page"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
};

interface AdminCustomerManagementPageProps {
  users: UserAccount[];
  onRefreshUsers?: () => void;
  currentUser?: UserAccount;
}

const AdminCustomerManagementPage: React.FC<AdminCustomerManagementPageProps> = ({
  users,
  onRefreshUsers,
  currentUser,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [tierFilter, setTierFilter] = useState('ALL');

  React.useEffect(() => {
    if (onRefreshUsers) {
      onRefreshUsers();
    }
  }, [onRefreshUsers]);

  const tenantId = currentUser?.tenantId || 'tenant_apex_bank';
  const companyName = currentUser?.tenantName || 'Apex Global Bank';

  // Strictly filter to customers of this tenant workspace
  const customerAccounts = users.filter((u) => {
    if (u.role !== 'CUSTOMER') return false;
    return u.tenantId ? u.tenantId === tenantId : true;
  });

  const filtered = customerAccounts.filter((c) => {
    const matchesSearch =
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesTier = tierFilter === 'ALL' || (c.tier && c.tier.includes(tierFilter));
    return matchesSearch && matchesTier;
  });

  return (
    <div className="space-y-6 font-mono text-xs">
      <div className="rounded-2xl p-6 bg-gradient-to-r from-[#121212] via-[#262626] to-[#121212] border border-[#3A3A3A] hover:border-[#D4A017]/40 shadow-[0_12px_36px_rgba(0,0,0,0.8)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#D4A017] text-[#1A1A1A] uppercase tracking-wider flex items-center gap-1">
              <Building2 size={11} />
              {companyName} Operations
            </span>
            <span className="text-xs text-[#E6C78B]">Accredited Client Directory</span>
          </div>
          <h1 className="font-cinzel text-xl sm:text-2xl md:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#FAF7F0] via-[#E6C78B] to-[#D4A017] mt-1">
            Customer Management
          </h1>
          <p className="text-xs text-[#9CA3AF] max-w-2xl mt-1">
            Manage Tier 3 Sovereign, Tier 2 Platinum, and Tier 1 Gold private wealth client portfolios and KYC compliance standings for {companyName}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onRefreshUsers && (
            <button
              onClick={onRefreshUsers}
              title="Refresh customer client directory"
              className="p-2 rounded-xl bg-[#121212] border border-[#3A3A3A] hover:border-[#D4A017] text-[#D4A017] transition-all hover:rotate-180 duration-300"
            >
              <RotateCw size={14} />
            </button>
          )}
          <div className="p-3 bg-[#121212] rounded-xl border border-[#3A3A3A] text-right">
            <span className="text-[10px] text-[#9CA3AF] block">Portal Login Accounts</span>
            <div className="flex items-center gap-1.5 justify-end">
              <span className="text-sm font-bold text-[#E6C78B]">{customerAccounts.length} Verified</span>
              {customerAccounts.some((c) => c.authSource === 'supabase') && (
                <span className="px-1.5 py-0.2 rounded text-[8px] font-bold bg-emerald-950/80 border border-emerald-500/50 text-emerald-300">
                  Live DB
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <CustomerRecordsDirectory
        tenantId={tenantId}
        companyName={companyName}
        canEditStatus={currentUser?.role === 'ADMIN' || currentUser?.role === 'SUPER_ADMIN'}
      />

      <div className="rounded-2xl bg-[#262626]/95 border border-[#3A3A3A] p-5 shadow-lg space-y-4">
        <h2 className="text-sm font-bold text-[#FAF7F0] flex items-center gap-2">
          <Users size={14} className="text-[#D4A017]" /> Portal Login Accounts
          <span className="text-[10px] font-normal text-[#9CA3AF]">customers who can sign in to the app</span>
        </h2>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pb-3 border-b border-[#3A3A3A]">
          <div className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3 top-3 text-[#D4A017]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search client by name or account ID..."
              className="w-full bg-[#121212] border border-[#3A3A3A] rounded-xl pl-9 pr-3 py-2 text-xs text-[#FAF7F0] focus:outline-none focus:border-[#D4A017]"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[#9CA3AF]">Wealth Tier:</span>
            {['ALL', 'Tier 3', 'Tier 2', 'Tier 1'].map((t) => (
              <button
                key={t}
                onClick={() => setTierFilter(t)}
                className={`px-3 py-1 rounded-lg text-[10px] font-bold transition-all ${
                  tierFilter === t
                    ? 'bg-gradient-to-r from-[#D4A017] to-[#E6C78B] text-[#1A1A1A]'
                    : 'bg-[#121212] text-[#9CA3AF] border border-[#3A3A3A]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="border-b border-[#3A3A3A] text-[10px] uppercase text-[#E6C78B]">
                <th className="pb-3">Client Identifier</th>
                <th className="pb-3">Client Name & Email</th>
                <th className="pb-3">Accreditation Tier</th>
                <th className="pb-3">Jurisdiction</th>
                <th className="pb-3">Status</th>
                <th className="pb-3">Last Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#3A3A3A] text-[#FAF7F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#9CA3AF]">
                    <Users size={22} className="mx-auto mb-2 text-[#D4A017] opacity-60" />
                    <p className="font-semibold text-[#FAF7F0]">No Customers Found</p>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                      No customer accounts match the current filter in {companyName}.
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-[#121212]/50 transition-colors">
                    <td className="py-3 font-bold text-[#E6C78B]">
                      <div className="flex items-center gap-1">
                        <span>{c.id}</span>
                        {c.authSource === 'supabase' && (
                          <span className="px-1 py-0.2 rounded text-[7px] font-bold bg-emerald-950/80 border border-emerald-500/50 text-emerald-300">
                            Live
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-[#FAF7F0]">{c.name}</p>
                        {c.authSource === 'supabase' ? (
                          <span className="px-1.5 py-0.2 rounded text-[8px] font-bold bg-emerald-950/80 border border-emerald-500/50 text-emerald-300">
                            Live DB
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.2 rounded text-[8px] font-bold bg-zinc-800 text-zinc-400 border border-zinc-700">
                            Demo
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-[#9CA3AF]">{c.email}</p>
                    </td>
                    <td className="py-3 text-[#D4A017]">{c.tier || 'Private Wealth Tier 3'}</td>
                    <td className="py-3 text-[#FAF7F0]/80">{c.country || 'Switzerland'}</td>
                    <td className="py-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#121212] text-[#E6C78B] border border-[#3A3A3A]">
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 text-[11px] text-[#9CA3AF]">
                      <span className="text-zinc-500 italic text-[11px]" title="Database schema does not store last_active timestamps">
                        Not Tracked
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AdminCustomerManagementPage;
