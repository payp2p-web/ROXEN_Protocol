import { Database, KeyRound, ShieldCheck } from 'lucide-react';
import { RoxenMark } from './RoxenMark';

interface SupabaseSetupScreenProps {
  scopeLabel: 'User Website' | 'Admin Website';
}

export function SupabaseSetupScreen({ scopeLabel }: SupabaseSetupScreenProps) {
  return (
    <div className="min-h-dvh flex items-center justify-center p-6 text-[#F4F6FF]">
      <div className="w-full max-w-lg roxen-glass rounded-[28px] p-7 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <RoxenMark size={38} />
            <div>
              <h1 className="font-display text-xl font-bold text-white leading-tight">
                ROXEN · {scopeLabel}
              </h1>
              <p className="text-xs text-cyan-200/75">Supabase Backend Required</p>
            </div>
          </div>
          <div className="w-10 h-10 rounded-full bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center shrink-0">
            <Database className="w-5 h-5 text-[#00F0FF]" />
          </div>
        </div>

        <div className="border-t border-cyan-400/20 pt-5 space-y-4">
          <div className="space-y-2">
            <h2 className="font-display text-lg font-semibold text-white">
              Supabase Setup Required
            </h2>
            <p className="text-sm text-indigo-100/80 leading-relaxed">
              This application connects exclusively to Supabase for wallet verification, sequential
              user IDs, on-chain payment checks, and admin controls. Add your Supabase environment
              keys to continue.
            </p>
          </div>

          <div className="roxen-subcard-cyan rounded-2xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#00F0FF]">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>Required Client Environment Variables</span>
            </div>
            <div className="space-y-1.5 font-mono text-[12px] text-slate-200 bg-[#050824]/90 border border-cyan-400/20 rounded-xl p-3">
              <p>VITE_SUPABASE_URL=https://your-project.supabase.co</p>
              <p>VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-or-anon-key</p>
            </div>
            <p className="text-indigo-200/75 leading-relaxed">
              Never expose Supabase secret or <span className="font-mono">service_role</span> keys
              in frontend environment variables.
            </p>
          </div>

          <div className="rounded-xl border border-fuchsia-400/25 bg-fuchsia-950/20 p-3.5 flex items-start gap-2.5 text-xs text-indigo-100/80 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#F048FF] shrink-0 mt-0.5" />
            <span>
              After adding your keys, ensure SQL migrations and Supabase Edge Functions (
              <span className="font-mono text-cyan-200">wallet-nonce</span>,{' '}
              <span className="font-mono text-cyan-200">wallet-auth</span>,{' '}
              <span className="font-mono text-cyan-200">bind-wallet</span>,{' '}
              <span className="font-mono text-cyan-200">submit-duo-activation</span>,{' '}
              <span className="font-mono text-cyan-200">verify-duo-payment</span>,{' '}
              <span className="font-mono text-cyan-200">admin-actions</span>) are deployed on your
              Supabase project.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
