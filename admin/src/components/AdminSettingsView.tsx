import { useState } from 'react';
import { Save, ShieldPlus, Trash2, Upload } from 'lucide-react';
import {
  DEFAULT_EMPTY_PLATFORM_CONFIG,
  DUO_ACTIVATION_PRICE,
  getRewardTokenSymbol,
} from '@shared/domain';
import {
  grantAdminRole,
  revokeAdminRole,
  savePlatformConfig,
  uploadPlatformLogo,
} from '@shared/services/adminService';
import {
  type AdminRecord,
  AdminRole,
  BOOTSTRAPPED_OWNER_EMAIL,
  type PlatformConfig,
} from '@shared/types';

interface AdminSettingsViewProps {
  platformConfig: PlatformConfig | null;
  admins: AdminRecord[];
  actor: { uid: string; email: string };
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
  });
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<AdminRole>(AdminRole.ADMIN);
  const [roleBusy, setRoleBusy] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null,
  );

  const isOwner = actor.email.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      await savePlatformConfig(
        {
          platformName: form.platformName || 'ROXEN',
          logoUrl: form.logoUrl || '',
          telegramUrl: form.telegramUrl || '',
          networkName: form.networkName || '',
          chainId: form.chainId || '',
          rpcUrl: form.rpcUrl || '',
          explorerUrl: form.explorerUrl || '',
          walletConnector: form.walletConnector || '',
          walletConnectProjectId: form.walletConnectProjectId || '',
          treasuryWalletAddress: form.treasuryWalletAddress || '',
          allowSharedWallets: Boolean(form.allowSharedWallets),
          xrockSymbol: getRewardTokenSymbol(form as PlatformConfig),
          xrockContractAddress: form.xrockContractAddress || '',
          xrockDecimals:
            form.xrockDecimals === null || form.xrockDecimals === undefined
              ? null
              : Number(form.xrockDecimals),
          duoActivationPrice: DUO_ACTIVATION_PRICE,
          miningTokenName: form.miningTokenName || '',
          miningTokenSymbol: form.miningTokenSymbol || '',
          miningTokenContractAddress: form.miningTokenContractAddress || '',
          miningTokenDecimals:
            form.miningTokenDecimals === null || form.miningTokenDecimals === undefined
              ? null
              : Number(form.miningTokenDecimals),
          miningTokenSupply: form.miningTokenSupply || '',
          miningTokenNetwork: form.miningTokenNetwork || '',
          withdrawalMinXrock:
            form.withdrawalMinXrock === null || form.withdrawalMinXrock === undefined
              ? null
              : Number(form.withdrawalMinXrock),
          withdrawalMinMiningToken:
            form.withdrawalMinMiningToken === null || form.withdrawalMinMiningToken === undefined
              ? null
              : Number(form.withdrawalMinMiningToken),
        },
        actor,
        'Updated platform branding, Telegram URL, blockchain network, and token contracts.',
      );
      setFeedback({ type: 'success', text: 'Platform configuration saved and audited.' });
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
      const url = await uploadPlatformLogo(file);
      setForm((prev) => ({ ...prev, logoUrl: url }));
      setFeedback({ type: 'success', text: 'Logo uploaded. Click Save Configuration to publish.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Logo upload failed.',
      });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!newAdminUid.trim() || !newAdminEmail.trim()) return;
    setRoleBusy(true);
    try {
      await grantAdminRole({
        uid: newAdminUid.trim(),
        email: newAdminEmail.trim(),
        role: newAdminRole,
        actor,
      });
      setNewAdminUid('');
      setNewAdminEmail('');
      setFeedback({ type: 'success', text: 'Authorized Admin role added.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add Admin role.',
      });
    } finally {
      setRoleBusy(false);
    }
  };

  const handleRevokeAdmin = async (rec: AdminRecord) => {
    setFeedback(null);
    setRoleBusy(true);
    try {
      await revokeAdminRole(rec.uid, rec.email, actor);
      setFeedback({ type: 'success', text: `Revoked Admin access for ${rec.email}.` });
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
    'w-full min-h-[42px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-300';

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Blockchain, Branding &amp; Admin Roles
        </h1>
        <p className="text-sm text-slate-400">
          All external network details, contract addresses, decimals, and Telegram URLs remain blank
          until entered by the platform owner.
        </p>
      </div>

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
        {/* Branding & Telegram */}
        <section className="roxen-glass rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Platform Branding &amp; Telegram Community
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Platform Brand Name</label>
              <input
                type="text"
                value={form.platformName}
                onChange={(e) => setForm({ ...form, platformName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Official Telegram Community URL
              </label>
              <input
                type="url"
                value={form.telegramUrl || ''}
                onChange={(e) => setForm({ ...form, telegramUrl: e.target.value })}
                placeholder="https://t.me/your_official_channel"
                className={inputClass}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Logo Image URL or Upload</label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="url"
                  value={form.logoUrl || ''}
                  onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                  placeholder="Optional custom ROXEN logo URL"
                  className={`${inputClass} flex-1`}
                />
                <label className="min-h-[42px] px-4 rounded-xl border border-cyan-400/25 hover:border-cyan-300/55 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/svg+xml"
                    onChange={(e) => void handleLogoUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Blockchain Network & GRAM */}
        <section className="roxen-glass rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            TON Network (The Open Network) &amp; GRAM Jetton
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Network Name</label>
              <input
                type="text"
                value={form.networkName || ''}
                onChange={(e) => setForm({ ...form, networkName: e.target.value })}
                placeholder="TON Mainnet (The Open Network)"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                TON Chain ID (-239 Mainnet / -3 Testnet)
              </label>
              <input
                type="text"
                value={form.chainId || ''}
                onChange={(e) => setForm({ ...form, chainId: e.target.value })}
                placeholder="-239"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Wallet Connector</label>
              <div className="min-h-[42px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 flex items-center text-xs font-medium text-[#00F0FF]">
                TON Connect 2.0 (TON Wallets Only)
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Public TON Manifest URL (optional override)
              </label>
              <input
                type="url"
                maxLength={400}
                value={form.walletConnectProjectId || ''}
                onChange={(e) => setForm({ ...form, walletConnectProjectId: e.target.value })}
                placeholder="https://roxen.com/tonconnect-manifest.json"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="md:col-span-2 lg:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">TON API / RPC Endpoint URL</label>
              <input
                type="url"
                value={form.rpcUrl || ''}
                onChange={(e) => setForm({ ...form, rpcUrl: e.target.value })}
                placeholder="https://tonapi.io"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">TON Explorer Base URL</label>
              <input
                type="url"
                value={form.explorerUrl || ''}
                onChange={(e) => setForm({ ...form, explorerUrl: e.target.value })}
                placeholder="https://tonviewer.com"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                GRAM Jetton Master Contract Address (TON)
              </label>
              <input
                type="text"
                value={form.xrockContractAddress || ''}
                onChange={(e) => setForm({ ...form, xrockContractAddress: e.target.value })}
                placeholder="EQ... or UQ... (Required from owner)"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">GRAM Decimals</label>
              <input
                type="number"
                min="0"
                max="36"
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
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                Treasury Receiver TON Wallet Address ({DUO_ACTIVATION_PRICE} GRAM)
              </label>
              <input
                type="text"
                value={form.treasuryWalletAddress || ''}
                onChange={(e) => setForm({ ...form, treasuryWalletAddress: e.target.value })}
                placeholder="UQ... or EQ... (Required from owner)"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Referral GRAM Payout Mode
              </label>
              <div className="min-h-[42px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 flex items-center text-xs font-medium text-[#34F5B5]">
                Auto direct-to-wallet · Manual withdrawals disabled
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={Boolean(form.allowSharedWallets)}
              onChange={(e) => setForm({ ...form, allowSharedWallets: e.target.checked })}
            />
            Allow one wallet address to be linked to multiple accounts (default: disabled for
            anti-fraud)
          </label>
        </section>

        {/* Separate ROXEN Mining Coin */}
        <section className="roxen-glass rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              ROXEN Coin — NFT Mining Token (Separate from GRAM)
            </h2>
            <p className="text-xs text-slate-400">
              Your own created ROXEN coin for NFT Mining. Referral rewards use GRAM sent directly
              to connected wallets (active DUO required).
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Mining Coin Name</label>
              <input
                type="text"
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
                value={form.miningTokenSymbol || ''}
                onChange={(e) => setForm({ ...form, miningTokenSymbol: e.target.value })}
                placeholder="ROXEN"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Mining Token Network</label>
              <input
                type="text"
                value={form.miningTokenNetwork || ''}
                onChange={(e) => setForm({ ...form, miningTokenNetwork: e.target.value })}
                placeholder="Unconfigured"
                className={inputClass}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">
                Mining Token Contract Address
              </label>
              <input
                type="text"
                value={form.miningTokenContractAddress || ''}
                onChange={(e) => setForm({ ...form, miningTokenContractAddress: e.target.value })}
                placeholder="EQ... or UQ... (Unconfigured)"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Decimals</label>
              <input
                type="number"
                min="0"
                max="36"
                value={form.miningTokenDecimals ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    miningTokenDecimals: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                placeholder="Unconfigured"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Total Supply</label>
              <input
                type="text"
                value={form.miningTokenSupply || ''}
                onChange={(e) => setForm({ ...form, miningTokenSupply: e.target.value })}
                placeholder="Unconfigured"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
        </section>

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
      </form>

      {/* Authorized Admin Roles */}
      <section className="roxen-glass rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Authorized Admin Roles</h2>
          <p className="text-xs text-slate-400">
            Owner account <span className="font-mono text-slate-200">{BOOTSTRAPPED_OWNER_EMAIL}</span>{' '}
            is permanently authorized. Additional admins are stored in{' '}
            <span className="font-mono">/admins/&#123;uid&#125;</span> and enforced by Firestore rules.
          </p>
        </div>

        <form onSubmit={(e) => void handleGrantAdmin(e)} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            required
            value={newAdminUid}
            onChange={(e) => setNewAdminUid(e.target.value)}
            placeholder="Firebase Auth UID"
            className={`${inputClass} md:col-span-4 font-mono`}
          />
          <input
            type="email"
            required
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
            placeholder="admin@domain.com"
            className={`${inputClass} md:col-span-4`}
          />
          <select
            value={newAdminRole}
            onChange={(e) => setNewAdminRole(e.target.value as AdminRole)}
            className={`${inputClass} md:col-span-2`}
          >
            <option value={AdminRole.ADMIN}>ADMIN</option>
            <option value={AdminRole.SUPER_ADMIN}>SUPER_ADMIN</option>
            <option value={AdminRole.AUDITOR}>AUDITOR</option>
          </select>
          <button
            type="submit"
            disabled={roleBusy}
            className="md:col-span-2 min-h-[42px] px-4 rounded-xl roxen-btn-magenta text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldPlus className="w-4 h-4" />
            Grant
          </button>
        </form>

        {admins.length > 0 && (
          <div className="divide-y divide-cyan-400/15 text-sm">
            {admins.map((rec) => (
              <div key={rec.uid} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-white font-medium truncate">{rec.email}</p>
                  <p className="text-xs font-mono text-slate-400">
                    {rec.role} · UID {rec.uid}
                  </p>
                </div>
                {isOwner && rec.uid !== actor.uid && (
                  <button
                    type="button"
                    disabled={roleBusy}
                    onClick={() => void handleRevokeAdmin(rec)}
                    className="p-2 rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                    aria-label={`Revoke admin ${rec.email}`}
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
