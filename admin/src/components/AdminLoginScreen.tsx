import { useState } from 'react';
import {
  ArrowRight,
  Crown,
  LockKeyhole,
  LogOut,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { RoxenMark } from '@shared/components/RoxenMark';

interface AdminLoginScreenProps {
  bootstrapAvailable: boolean;
  bootstrapSecretRequired: boolean;
  accessDenied: boolean;
  deniedIdentity?: string;
  busy: boolean;
  error: string | null;
  logoUrl?: string;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onWalletSignIn: () => Promise<void>;
  onBootstrapSuperAdmin: (params: {
    email: string;
    password: string;
    displayName?: string;
    bootstrapSecret?: string;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function AdminLoginScreen({
  bootstrapAvailable,
  bootstrapSecretRequired,
  accessDenied,
  deniedIdentity,
  busy,
  error,
  logoUrl,
  onEmailSignIn,
  onWalletSignIn,
  onBootstrapSuperAdmin,
  onSignOut,
}: AdminLoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [bootstrapEmail, setBootstrapEmail] = useState('');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapName, setBootstrapName] = useState('Super Admin');
  const [bootstrapSecret, setBootstrapSecret] = useState('');

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    await onEmailSignIn(email.trim(), password);
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bootstrapEmail.trim() || bootstrapPassword.length < 8) return;
    if (bootstrapSecretRequired && !bootstrapSecret.trim()) return;
    await onBootstrapSuperAdmin({
      email: bootstrapEmail.trim(),
      password: bootstrapPassword,
      displayName: bootstrapName.trim() || 'Super Admin',
      bootstrapSecret: bootstrapSecret.trim() || undefined,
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
              <p className="text-xs text-cyan-200/75">Cloudflare D1 · Web Operations Console</p>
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
                  <p className="font-semibold text-white">Unauthorized Administrator Wallet</p>
                  <p className="text-xs text-rose-200/90 leading-relaxed">
                    {deniedIdentity ? `${deniedIdentity} is` : 'This TON wallet is'} not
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
                  Sign in with your administrator Email &amp; Password or connect an authorized TON
                  wallet.
                </p>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-sm text-rose-200">
                  {error}
                </div>
              )}

              <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
                <div>
                  <label htmlFor="admin-email" className="block text-xs text-slate-300 mb-1">
                    Administrator Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@roxen-protocol.pages.dev"
                      className={`${inputClass} pl-10`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="admin-password" className="block text-xs text-slate-300 mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <LockKeyhole className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`${inputClass} pl-10`}
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="roxen-primary-btn w-full min-h-[46px] px-5 py-2.5 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <span>{busy ? 'Signing in...' : 'Sign In with Email'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="relative flex items-center justify-center text-[11px] text-slate-400">
                <span className="w-full border-t border-cyan-400/15" />
                <span className="px-3 bg-[#090E38] uppercase tracking-wider shrink-0">or</span>
                <span className="w-full border-t border-cyan-400/15" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onWalletSignIn()}
                className="roxen-btn-cyan w-full min-h-[46px] px-5 py-2.5 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                <span>{busy ? 'Waiting for wallet...' : 'Sign In with TON Wallet'}</span>
              </button>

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
                    No Super Admin exists yet. Create your initial Super Admin credentials below to
                    claim and permanently lock setup.
                  </p>
                  {bootstrapSecretRequired && (
                    <input
                      type="password"
                      required
                      value={bootstrapSecret}
                      onChange={(e) => setBootstrapSecret(e.target.value)}
                      placeholder="ADMIN_BOOTSTRAP_SECRET"
                      className={`${inputClass} font-mono text-xs`}
                    />
                  )}
                  <input
                    type="email"
                    required
                    value={bootstrapEmail}
                    onChange={(e) => setBootstrapEmail(e.target.value)}
                    placeholder="Super Admin Email"
                    className={`${inputClass} text-xs`}
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={bootstrapPassword}
                    onChange={(e) => setBootstrapPassword(e.target.value)}
                    placeholder="Password (min 8 characters)"
                    className={`${inputClass} text-xs`}
                  />
                  <input
                    type="text"
                    value={bootstrapName}
                    onChange={(e) => setBootstrapName(e.target.value)}
                    placeholder="Display Name (e.g. Super Admin)"
                    className={`${inputClass} text-xs`}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="roxen-btn-magenta w-full min-h-[42px] px-4 rounded-full text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>{busy ? 'Initializing...' : 'Initialize Super Admin'}</span>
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
