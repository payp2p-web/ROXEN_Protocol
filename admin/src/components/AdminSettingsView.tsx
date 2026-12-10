import { useEffect, useState } from 'react';
import { Save, ShieldAlert, ShieldPlus, Trash2, Upload } from 'lucide-react';
import {
  DEFAULT_EMPTY_PLATFORM_CONFIG,
  DUO_ACTIVATION_PRICE,
  getRewardTokenSymbol,
  shortenAddress,
} from '@shared/domain';
import {
  encodePlatformLogoFile,
  grantAdminRole,
  revokeAdminRole,
  savePlatformConfig,
} from '@shared/services/adminService';
import {
  type AdminRecord,
  AdminRole,
  type PlatformConfig,
} from '@shared/types';

interface AdminSettingsViewProps {
  platformConfig: PlatformConfig | null;
  admins: AdminRecord[];
  actor: { uid: string; telegramId: string; memberId: number; role: AdminRole };
  onRefresh: () => Promise<void>;
}

export function AdminSettingsView({
  platformConfig,
  admins,
  actor,
  onRefresh,
}: AdminSettingsViewProps) {
  const [form, setForm] = useState({
    ...DEFAULT_EMPTY_PLATFORM_CONFIG,
    ...(platformConfig || {}),
    xrockSymbol: getRewardTokenSymbol(platformConfig),
    duoActivationPrice: DUO_ACTIVATION_PRICE,
    tonNetwork: platformConfig?.tonNetwork || (platformConfig?.chainId === '-3' ? 'testnet' : 'mainnet'),
    referralFallbackPolicy: platformConfig?.referralFallbackPolicy || 'protocol_pool',
  });
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [adminLookupType, setAdminLookupType] = useState<
    'email' | 'memberId' | 'walletAddress' | 'telegramId'
  >('email');
  const [adminLookupValue, setAdminLookupValue] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminDisplayName, setNewAdminDisplayName] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<AdminRole>(AdminRole.MODERATOR);
  const [roleBusy, setRoleBusy] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  useEffect(() => {
    if (platformConfig) {
      setForm({
        ...DEFAULT_EMPTY_PLATFORM_CONFIG,
        ...platformConfig,
        xrockSymbol: getRewardTokenSymbol(platformConfig),
        duoActivationPrice: DUO_ACTIVATION_PRICE,
        tonNetwork:
          platformConfig.tonNetwork || (platformConfig.chainId === '-3' ? 'testnet' : 'mainnet'),
        referralFallbackPolicy: platformConfig.referralFallbackPolicy || 'protocol_pool',
      });
    }
  }, [platformConfig]);

  const isSuperAdmin = actor.role === AdminRole.SUPER_ADMIN;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setFeedback(null);
    setSaving(true);
    try {
      const tonNetwork = form.tonNetwork === 'testnet' ? 'testnet' : 'mainnet';
      const chainId = tonNetwork === 'testnet' ? '-3' : '-239';
      await savePlatformConfig(
        {
          platformName: form.platformName || 'ROXEN',
          logoUrl: form.logoUrl || '',
          telegramUrl: form.telegramUrl || '',
          telegramBotUsername: (form.telegramBotUsername || '').trim().replace(/^@+/, ''),
          networkName: tonNetwork === 'testnet' ? 'TON Testnet' : 'TON Mainnet',
          tonNetwork,
          chainId,
          rpcUrl: form.rpcUrl || '',
          explorerUrl: form.explorerUrl || '',
          walletConnector: 'TON Connect 2.0',
          walletConnectProjectId: form.walletConnectProjectId || '',
          treasuryWalletAddress: form.treasuryWalletAddress || '',
          duoContractAddress: form.duoContractAddress || '',
          duoPaused: Boolean(form.duoPaused),
          referralFallbackPolicy:
            form.referralFallbackPolicy === 'unallocated_hold' ? 'unallocated_hold' : 'protocol_pool',
          allowSharedWallets: Boolean(form.allowSharedWallets),
          xrockSymbol: getRewardTokenSymbol(form as PlatformConfig),
          xrockContractAddress: form.xrockContractAddress || '',
          xrockDecimals:
            form.xrockDecimals === null || form.xrockDecimals === undefined
              ? null
              : Number(form.xrockDecimals),
          duoActivationPrice: DUO_ACTIVATION_PRICE,
          miningTokenName: form.miningTokenName || 'ROXEN Coin',
          miningTokenSymbol: form.miningTokenSymbol || 'ROXEN',
          miningTokenContractAddress: form.miningTokenContractAddress || '',
          miningTokenDecimals:
            form.miningTokenDecimals === null || form.miningTokenDecimals === undefined
              ? null
              : Number(form.miningTokenDecimals),
          miningTokenSupply: form.miningTokenSupply || '',
          miningTokenNetwork: form.miningTokenNetwork || '',
        },
        'Updated TON protocol wallet, DUO contract, Jetton masters, and website branding.',
      );
      setFeedback({ type: 'success', text: 'Protocol settings saved to Cloudflare D1 and audited.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save configuration.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setUploadingLogo(true);
    try {
      const dataUrl = await encodePlatformLogoFile(file);
      setForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      setFeedback({
        type: 'success',
        text: 'Logo prepared for D1 storage. Click Save Configuration to publish.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Logo processing failed.',
      });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setFeedback(null);
    const cleaned = adminLookupValue.trim();
    if (!cleaned) return;
    setRoleBusy(true);
    try {
      await grantAdminRole({
        email: adminLookupType === 'email' ? cleaned : undefined,
        password: adminLookupType === 'email' && newAdminPassword ? newAdminPassword : undefined,
        displayName:
          adminLookupType === 'email' && newAdminDisplayName.trim()
            ? newAdminDisplayName.trim()
            : undefined,
        memberId: adminLookupType === 'memberId' ? Number(cleaned) : undefined,
        walletAddress: adminLookupType === 'walletAddress' ? cleaned : undefined,
        telegramId: adminLookupType === 'telegramId' ? cleaned : undefined,
        role: newAdminRole,
      });
      setAdminLookupValue('');
      setNewAdminPassword('');
      setNewAdminDisplayName('');
      setFeedback({ type: 'success', text: `Granted ${newAdminRole} role and recorded audit log.` });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to grant Admin role.',
      });
    } finally {
      setRoleBusy(false);
    }
  };

  const handleRevokeAdmin = async (rec: AdminRecord) => {
    if (!isSuperAdmin) return;
    setFeedback(null);
    setRoleBusy(true);
    try {
      await revokeAdminRole(rec.uid);
      setFeedback({
        type: 'success',
        text: `Revoked Admin access for ${rec.email || rec.displayName || `Member #${rec.memberId}`}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to revoke Admin role.',
      });
    } finally {
      setRoleBusy(false);
    }
  };

  const inputClass =
    'w-full min-h-[42px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-300 disabled:opacity-60';

  const duoContractConfigured = Boolean(form.duoContractAddress?.trim());

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Protocol Settings &amp; Admin Roles
        </h1>
        <p className="text-sm text-slate-400">
          Dynamic TON network configuration stored in Cloudflare D1. All on-chain wallets,
          Jetton masters, and branding settings can be updated live without redeploying.
        </p>
      </div>

      {!isSuperAdmin && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-950/25 p-4 text-xs text-amber-200 flex items-center gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          Signed in as <span className="font-mono">{actor.role}</span>. Only{' '}
          <span className="font-mono">super_admin</span> may modify Protocol Settings or manage
          administrator roles.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl p-4 text-sm border ${
            feedback.type === 'error'
              ? 'border-rose-500/30 bg-rose-950/30 text-rose-200'
              : 'border-emerald-400/30 bg-emerald-950/25 text-emerald-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
        {/* Platform Branding */}
        <section className="roxen-glass rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Platform Branding
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Platform Brand Name</label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.platformName}
                onChange={(e) => setForm({ ...form, platformName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Logo Image URL or Upload</label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={form.logoUrl || ''}
                  onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                  placeholder="HTTPS image URL or uploaded PNG/SVG data URI"
                  className={`${inputClass} flex-1`}
                />
                {isSuperAdmin && (
                  <label className="min-h-[42px] px-4 rounded-xl border border-cyan-400/25 hover:border-cyan-300/55 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingLogo ? 'Processing...' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/svg+xml"
                      onChange={(e) => void handleLogoUpload(e)}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Telegram Bot Username</label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.telegramBotUsername || ''}
                onChange={(e) =>
                  setForm({ ...form, telegramBotUsername: e.target.value.replace(/^@+/, '') })
                }
                placeholder="RoxenProtocolBot (without @)"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                Official Telegram Community / Channel URL
              </label>
              <input
                type="url"
                disabled={!isSuperAdmin}
                value={form.telegramUrl || ''}
                onChange={(e) => setForm({ ...form, telegramUrl: e.target.value })}
                placeholder="https://t.me/roxen_protocol"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
        </section>

        {/* Blockchain Network & DUO Controls */}
        <section className="roxen-glass rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-white">
              TON Network, DUO Contract &amp; GRAM Jetton
            </h2>
            <span
              className={`text-xs font-mono px-2.5 py-1 rounded-lg ${
                duoContractConfigured
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              DUO Splitter Contract: {duoContractConfigured ? 'Configured' : 'UNDEPLOYED'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">TON Network</label>
              <select
                disabled={!isSuperAdmin}
                value={form.tonNetwork}
                onChange={(e) =>
                  setForm({
                    ...form,
                    tonNetwork: e.target.value === 'testnet' ? 'testnet' : 'mainnet',
                    chainId: e.target.value === 'testnet' ? '-3' : '-239',
                  })
                }
                className={inputClass}
              >
                <option value="mainnet">TON Mainnet (-239)</option>
                <option value="testnet">TON Testnet (-3)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">TON API / RPC Endpoint URL</label>
              <input
                type="url"
                disabled={!isSuperAdmin}
                value={form.rpcUrl || ''}
                onChange={(e) => setForm({ ...form, rpcUrl: e.target.value })}
                placeholder="https://toncenter.com/api/v2"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">TON Explorer Base URL</label>
              <input
                type="url"
                disabled={!isSuperAdmin}
                value={form.explorerUrl || ''}
                onChange={(e) => setForm({ ...form, explorerUrl: e.target.value })}
                placeholder="https://tonviewer.com"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                Admin Protocol TON Wallet Address (Receives DUO pool &amp; 0.01 TON mining claim verification)
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.treasuryWalletAddress || ''}
                onChange={(e) => setForm({ ...form, treasuryWalletAddress: e.target.value })}
                placeholder="UQ... or EQ..."
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Public TON Connect Manifest URL (optional)
              </label>
              <input
                type="url"
                disabled={!isSuperAdmin}
                maxLength={400}
                value={form.walletConnectProjectId || ''}
                onChange={(e) => setForm({ ...form, walletConnectProjectId: e.target.value })}
                placeholder="https://roxen-protocol.pages.dev/tonconnect-manifest.json"
                className={`${inputClass} font-mono`}
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                DUO Splitter Smart Contract Address (Optional — Tact contract in /contracts)
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.duoContractAddress || ''}
                onChange={(e) => setForm({ ...form, duoContractAddress: e.target.value })}
                placeholder="EQ... (leave empty until RoxenDuoSplitter.tact is deployed)"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Missing / Inactive Upline Fallback Policy
              </label>
              <select
                disabled={!isSuperAdmin}
                value={form.referralFallbackPolicy}
                onChange={(e) =>
                  setForm({
                    ...form,
                    referralFallbackPolicy:
                      e.target.value === 'unallocated_hold' ? 'unallocated_hold' : 'protocol_pool',
                  })
                }
                className={inputClass}
              >
                <option value="protocol_pool">Route to NFT Mining Pool</option>
                <option value="unallocated_hold">Hold in Unallocated Balance</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                GRAM Jetton Master Address (or &quot;TON&quot; for native test mode)
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.xrockContractAddress || ''}
                onChange={(e) => setForm({ ...form, xrockContractAddress: e.target.value })}
                placeholder="EQC47093oX5Xhb0xuk2lCr2RhS8rj-vul61u4W2UH5ORmG_O"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">GRAM Decimals</label>
              <input
                type="number"
                disabled={!isSuperAdmin}
                min="0"
                max="18"
                value={form.xrockDecimals ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    xrockDecimals: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                placeholder="9"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-1">
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={Boolean(form.duoPaused)}
                onChange={(e) => setForm({ ...form, duoPaused: e.target.checked })}
              />
              Pause DUO Activations globally
            </label>
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isSuperAdmin}
                checked={Boolean(form.allowSharedWallets)}
                onChange={(e) => setForm({ ...form, allowSharedWallets: e.target.checked })}
              />
              Allow shared TON wallets across multiple accounts (default: 1 wallet per user)
            </label>
          </div>
        </section>

        {/* Separate ROXEN Mining Coin */}
        <section className="roxen-glass rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              ROXEN Coin — NFT Mining &amp; Task Token (Separate from GRAM)
            </h2>
            <p className="text-xs text-slate-400">
              Your ROXEN Jetton Master for NFT Mining and Task rewards. Referral commissions use
              GRAM (0.25 GRAM split: 0.10 / 0.05 / 0.10).
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Mining Coin Name</label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.miningTokenName || ''}
                onChange={(e) => setForm({ ...form, miningTokenName: e.target.value })}
                placeholder="ROXEN Coin"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Mining Coin Symbol</label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.miningTokenSymbol || ''}
                onChange={(e) => setForm({ ...form, miningTokenSymbol: e.target.value })}
                placeholder="ROXEN"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Total Supply</label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.miningTokenSupply || ''}
                onChange={(e) => setForm({ ...form, miningTokenSupply: e.target.value })}
                placeholder="Optional display value"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                ROXEN Jetton Master Address (TON)
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={form.miningTokenContractAddress || ''}
                onChange={(e) =>
                  setForm({ ...form, miningTokenContractAddress: e.target.value })
                }
                placeholder="EQ... or UQ..."
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">ROXEN Decimals</label>
              <input
                type="number"
                disabled={!isSuperAdmin}
                min="0"
                max="18"
                value={form.miningTokenDecimals ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    miningTokenDecimals: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                placeholder="9"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
        </section>

        {isSuperAdmin && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="roxen-primary-btn min-h-[46px] px-6 rounded-xl text-sm font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving configuration...' : 'Save Configuration'}
            </button>
          </div>
        )}
      </form>

      {/* Authorized Admin Roles */}
      <section className="roxen-glass rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Authorized Admin Roles</h2>
          <p className="text-xs text-slate-400">
            Grant role access by creating an Email &amp; Password administrator or promoting an
            existing Member ID, Telegram User ID, or connected TON wallet address.
          </p>
        </div>

        {isSuperAdmin && (
          <form onSubmit={(e) => void handleGrantAdmin(e)} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <select
                value={adminLookupType}
                onChange={(e) => {
                  setAdminLookupType(
                    e.target.value as 'email' | 'memberId' | 'walletAddress' | 'telegramId',
                  );
                  setAdminLookupValue('');
                }}
                className={`${inputClass} md:col-span-3`}
              >
                <option value="email">By Email &amp; Password</option>
                <option value="telegramId">By Telegram ID</option>
                <option value="memberId">By Member ID (#)</option>
                <option value="walletAddress">By TON Wallet</option>
              </select>
              <input
                type={adminLookupType === 'email' ? 'email' : 'text'}
                inputMode={
                  adminLookupType === 'memberId' || adminLookupType === 'telegramId'
                    ? 'numeric'
                    : 'text'
                }
                required
                value={adminLookupValue}
                onChange={(e) => setAdminLookupValue(e.target.value)}
                placeholder={
                  adminLookupType === 'email'
                    ? 'admin@roxen-protocol.pages.dev'
                    : adminLookupType === 'telegramId'
                      ? 'Telegram User ID (e.g. 123456789)'
                      : adminLookupType === 'memberId'
                        ? 'Member ID (e.g. 1)'
                        : 'TON Wallet Address (UQ... / EQ...)'
                }
                className={`${inputClass} md:col-span-4 ${adminLookupType !== 'email' ? 'font-mono' : ''}`}
              />
              <select
                value={newAdminRole}
                onChange={(e) => setNewAdminRole(e.target.value as AdminRole)}
                className={`${inputClass} md:col-span-3`}
              >
                <option value={AdminRole.SUPER_ADMIN}>super_admin</option>
                <option value={AdminRole.FINANCE_ADMIN}>finance_admin</option>
                <option value={AdminRole.MODERATOR}>moderator</option>
                <option value={AdminRole.AUDITOR}>auditor</option>
              </select>
              <button
                type="submit"
                disabled={roleBusy}
                className="md:col-span-2 min-h-[42px] px-4 rounded-xl roxen-btn-magenta text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ShieldPlus className="w-4 h-4" />
                Grant
              </button>
            </div>

            {adminLookupType === 'email' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="password"
                  minLength={8}
                  value={newAdminPassword}
                  onChange={(e) => setNewAdminPassword(e.target.value)}
                  placeholder="Password (min 8 chars for new admin or password reset)"
                  className={inputClass}
                />
                <input
                  type="text"
                  value={newAdminDisplayName}
                  onChange={(e) => setNewAdminDisplayName(e.target.value)}
                  placeholder="Display Name (optional)"
                  className={inputClass}
                />
              </div>
            )}
          </form>
        )}

        {admins.length > 0 && (
          <div className="divide-y divide-cyan-400/15 text-sm">
            {admins.map((rec) => (
              <div key={rec.uid} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-white font-medium truncate">
                    {rec.displayName || 'Administrator'}{' '}
                    {rec.memberId ? (
                      <span className="font-mono text-xs text-cyan-300">#{rec.memberId}</span>
                    ) : null}{' '}
                    {rec.email ? (
                      <span className="font-mono text-xs text-slate-300">· {rec.email}</span>
                    ) : null}
                  </p>
                  <p className="text-xs font-mono text-slate-400">
                    {rec.role}
                    {rec.telegramId && !/^wallet:|^email:/i.test(rec.telegramId)
                      ? ` · TG ${rec.telegramId}`
                      : ''}
                    {rec.walletAddress ? ` · ${shortenAddress(rec.walletAddress)}` : ''}
                  </p>
                </div>
                {isSuperAdmin && rec.uid !== actor.uid && (
                  <button
                    type="button"
                    disabled={roleBusy}
                    onClick={() => void handleRevokeAdmin(rec)}
                    className="p-2 rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                    aria-label={`Revoke admin ${rec.email || rec.displayName || rec.uid}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
