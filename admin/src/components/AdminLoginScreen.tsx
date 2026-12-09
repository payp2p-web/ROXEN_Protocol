import { useState } from 'react';
import { ArrowRight, Crown, KeyRound, LogOut, ShieldAlert, ShieldCheck, Smartphone } from 'lucide-react';
import { RoxenMark } from '@shared/components/RoxenMark';

interface AdminLoginScreenProps {
  bootstrapAvailable: boolean;
  hasTelegramInitData: boolean;
  accessDenied: boolean;
  deniedIdentity?: string;
  busy: boolean;
  error: string | null;
  logoUrl?: string;
  botUsername?: string;
  onTelegramSignIn: () => Promise<void>;
  onBotCodeSignIn: (telegramId: string, code: string) => Promise<void>;
  onBootstrapSuperAdmin: (params: {
    bootstrapSecret: string;
    telegramId?: string;
    displayName?: string;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function AdminLoginScreen({
  bootstrapAvailable,
  hasTelegramInitData,
  accessDenied,
  deniedIdentity,
  busy,
  error,
  logoUrl,
  botUsername,
  onTelegramSignIn,
  onBotCodeSignIn,
  onBootstrapSuperAdmin,
  onSignOut,
}: AdminLoginScreenProps) {
  const [telegramId, setTelegramId] = useState('');
  const [botCode, setBotCode] = useState('');

  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [bootstrapTgId, setBootstrapTgId] = useState('');
  const [bootstrapName, setBootstrapName] = useState('Super Admin');

  const handleBotCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!telegramId.trim() || !botCode.trim()) return;
    await onBotCodeSignIn(telegramId.trim(), botCode.trim());
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bootstrapSecret.trim()) return;
    await onBootstrapSuperAdmin({
      bootstrapSecret: bootstrapSecret.trim(),
      telegramId: bootstrapTgId.trim() || undefined,
      displayName: bootstrapName.trim() || 'Super Admin',
    });
  };

  const inputClass =
    'w-full min-h-[44px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-300';

  return (
    <div className="min-h-dvh flex items-center justify-center p-6 text-[#F4F6FF]">
      <div className="w-full max-w-md roxen-glass rounded-[28px] p-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <RoxenMark logoUrl={logoUrl} size={38} />
            <div>
              <p className="font-display text-lg font-bold text-white leading-tight">
                ROXEN Admin
              </p>
              <p className="text-xs text-cyan-200/75">Cloudflare D1 · Restricted Console</p>
            </div>
          </div>
          <div className="roxen-crown-ring w-10 h-10 rounded-full flex items-center justify-center shrink-0">
            <Crown className="w-4 h-4 text-[#FFD43B] fill-[#FFD43B]" />
          </div>
        </div>

        <div className="border-t border-cyan-400/20 pt-5 space-y-5">
          {accessDenied ? (
            <>
              <div className="flex items-start gap-3 rounded-xl border border-rose-500/35 bg-rose-950/35 p-4 text-rose-200">
                <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-white">Unauthorized Telegram Account</p>
                  <p className="text-xs text-rose-200/90 leading-relaxed">
                    {deniedIdentity ? `${deniedIdentity} is` : 'This Telegram account is'} not
                    listed in <span className="font-mono">admin_roles</span>. Only accounts
                    authorized by a Super Admin may access administrative endpoints.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[46px] px-4 rounded-full border border-cyan-400/30 hover:border-cyan-300/60 text-sm font-medium text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Clear Session
              </button>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <h1 className="font-display text-2xl font-bold text-white">
                  Administrator Sign In
                </h1>
                <p className="text-sm text-indigo-200/80 leading-relaxed">
                  Sign in directly inside Telegram Mini App or enter a one-time code issued by
                  {botUsername ? ` @${botUsername.replace(/^@/, '')}` : ' your ROXEN Telegram Bot'}{' '}
                  via <span className="font-mono text-cyan-200">/admin_login</span>.
                </p>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-sm text-rose-200">
                  {error}
                </div>
              )}

              {hasTelegramInitData && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onTelegramSignIn()}
                  className="roxen-btn-cyan w-full min-h-[46px] px-5 py-2.5 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>{busy ? 'Verifying Telegram...' : 'Sign In via Telegram Mini App'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <form onSubmit={(e) => void handleBotCodeSubmit(e)} className="space-y-3">
                <div>
                  <label htmlFor="admin-tg-id" className="block text-xs text-slate-300 mb-1">
                    Telegram Numeric User ID
                  </label>
                  <input
                    id="admin-tg-id"
                    type="text"
                    inputMode="numeric"
                    required
                    value={telegramId}
                    onChange={(e) => setTelegramId(e.target.value)}
                    placeholder="e.g. 581290441"
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="admin-bot-code" className="block text-xs text-slate-300 mb-1">
                    One-Time Telegram Bot Code
                  </label>
                  <input
                    id="admin-bot-code"
                    type="text"
                    required
                    value={botCode}
                    onChange={(e) => setBotCode(e.target.value.toUpperCase())}
                    placeholder="Code from /admin_login"
                    className={`${inputClass} font-mono tracking-wider`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="roxen-primary-btn w-full min-h-[46px] px-5 py-2.5 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{busy ? 'Verifying code...' : 'Sign In with Bot Code'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              {bootstrapAvailable && (
                <form
                  onSubmit={(e) => void handleBootstrapSubmit(e)}
                  className="rounded-2xl border border-amber-400/30 bg-amber-950/20 p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                    <ShieldCheck className="w-4 h-4 text-[#FFD43B]" />
                    One-Time Initial Super Admin Setup
                  </div>
                  <p className="text-xs text-amber-100/80 leading-relaxed">
                    No Super Admin exists yet. Enter your Cloudflare Worker{' '}
                    <span className="font-mono">ADMIN_BOOTSTRAP_SECRET</span> to bind the first
                    Super Admin and permanently lock setup.
                  </p>
                  <input
                    type="password"
                    required
                    value={bootstrapSecret}
                    onChange={(e) => setBootstrapSecret(e.target.value)}
                    placeholder="ADMIN_BOOTSTRAP_SECRET"
                    className={`${inputClass} font-mono text-xs`}
                  />
                  {!hasTelegramInitData && (
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      value={bootstrapTgId}
                      onChange={(e) => setBootstrapTgId(e.target.value)}
                      placeholder="Your Telegram Numeric User ID"
                      className={`${inputClass} font-mono text-xs`}
                    />
                  )}
                  <input
                    type="text"
                    value={bootstrapName}
                    onChange={(e) => setBootstrapName(e.target.value)}
                    placeholder="Super Admin Display Name"
                    className={`${inputClass} text-xs`}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="roxen-btn-magenta w-full min-h-[42px] px-4 rounded-full text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>{busy ? 'Activating Super Admin...' : 'Initialize Super Admin'}</span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-200/60 leading-relaxed">
          <span>Normal user accounts cannot self-promote or access this console.</span>
          {import.meta.env.VITE_STANDALONE_ADMIN !== 'true' && (
            <a href="/" className="text-[#00F0FF] hover:underline whitespace-nowrap">
              User Website
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
