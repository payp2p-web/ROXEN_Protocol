import type { User } from 'firebase/auth';
import { ArrowRight, Crown, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { RoxenMark } from '@shared/components/RoxenMark';

interface AdminLoginScreenProps {
  firebaseUser: User | null;
  accessDenied: boolean;
  busy: boolean;
  error: string | null;
  logoUrl?: string;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function AdminLoginScreen({
  firebaseUser,
  accessDenied,
  busy,
  error,
  logoUrl,
  onSignIn,
  onSignOut,
}: AdminLoginScreenProps) {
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
          {accessDenied && firebaseUser ? (
            <>
              <div className="flex items-start gap-3 rounded-xl border border-rose-500/35 bg-rose-950/35 p-4 text-rose-200">
                <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-white">Unauthorized Account</p>
                  <p className="text-xs text-rose-200/90 leading-relaxed">
                    <span className="font-mono">{firebaseUser.email}</span> is not listed in the
                    authorized <span className="font-mono">/admins</span> registry. Server-side
                    Firestore security rules block all administrative reads and writes.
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
                  Authenticate with an authorized owner or administrator account. Role permissions
                  are verified against Firestore security rules on every request.
                </p>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-sm text-rose-200">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignIn()}
                className="roxen-btn-cyan w-full min-h-[48px] px-5 py-3 rounded-full text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>{busy ? 'Verifying credentials...' : 'Sign In with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-200/60 leading-relaxed">
          <span>
            Normal user accounts cannot self-promote or access this console.
          </span>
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
