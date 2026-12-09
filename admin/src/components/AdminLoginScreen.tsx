import { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { ArrowRight, Crown, Lock, LogOut, Mail, ShieldAlert } from 'lucide-react';
import { RoxenMark } from '@shared/components/RoxenMark';

interface AdminLoginScreenProps {
  authUser: User | null;
  accessDenied: boolean;
  busy: boolean;
  error: string | null;
  logoUrl?: string;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function AdminLoginScreen({
  authUser,
  accessDenied,
  busy,
  error,
  logoUrl,
  onEmailSignIn,
  onGoogleSignIn,
  onSignOut,
}: AdminLoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    await onEmailSignIn(email.trim(), password);
  };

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
              <p className="text-xs text-cyan-200/75">admin.roxen.com · Restricted Console</p>
            </div>
          </div>
          <div className="roxen-crown-ring w-10 h-10 rounded-full flex items-center justify-center shrink-0">
            <Crown className="w-4 h-4 text-[#FFD43B] fill-[#FFD43B]" />
          </div>
        </div>

        <div className="border-t border-cyan-400/20 pt-5 space-y-4">
          {accessDenied && authUser ? (
            <>
              <div className="flex items-start gap-3 rounded-xl border border-rose-500/35 bg-rose-950/35 p-4 text-rose-200">
                <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-white">Unauthorized Account</p>
                  <p className="text-xs text-rose-200/90 leading-relaxed">
                    <span className="font-mono">{authUser.email || authUser.id}</span> is not listed
                    in the authorized <span className="font-mono">admin_roles</span> registry.
                    Supabase Row Level Security blocks all administrative reads and writes.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[46px] px-4 rounded-full border border-cyan-400/30 hover:border-cyan-300/60 text-sm font-medium text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <h1 className="font-display text-2xl font-bold text-white">
                  Administrator Sign In
                </h1>
                <p className="text-sm text-indigo-200/80 leading-relaxed">
                  Authenticate with an authorized owner or administrator account via Email/Password
                  or Google OAuth. Role permissions are verified by Supabase RLS on every request.
                </p>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-sm text-rose-200">
                  {error}
                </div>
              )}

              <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-3">
                <div>
                  <label htmlFor="admin-email" className="block text-xs text-slate-300 mb-1">
                    Admin Email
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@roxen.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-300"
                  />
                </div>
                <div>
                  <label htmlFor="admin-password" className="block text-xs text-slate-300 mb-1">
                    Password
                  </label>
                  <input
                    id="admin-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter admin password"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#050824] border border-cyan-400/25 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-300"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="roxen-btn-cyan w-full min-h-[46px] px-5 py-2.5 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Mail className="w-4 h-4" />
                  <span>{busy ? 'Signing in...' : 'Sign In with Email'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="flex items-center gap-3 text-xs text-indigo-200/50">
                <span className="flex-1 h-px bg-cyan-400/20" />
                <span>OR</span>
                <span className="flex-1 h-px bg-cyan-400/20" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void onGoogleSignIn()}
                className="roxen-btn-magenta w-full min-h-[46px] px-5 py-2.5 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>{busy ? 'Verifying credentials...' : 'Sign In with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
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
