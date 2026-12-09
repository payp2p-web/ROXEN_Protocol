import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const rawPublishableKey =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() || '';

function isValidSupabaseUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}

export const isSupabaseConfigured =
  isValidSupabaseUrl(rawUrl) && rawPublishableKey.length >= 20;

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawPublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your environment.',
    );
  }
  return supabase;
}

export async function invokeEdgeFunction<TResponse = Record<string, unknown>>(
  functionName: string,
  body: Record<string, unknown>,
): Promise<TResponse> {
  const client = requireSupabase();
  const { data, error } = await client.functions.invoke<TResponse>(functionName, {
    body,
  });

  if (error) {
    let detailedMessage = error.message || `Edge Function "${functionName}" failed.`;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const parsed = (await ctx.json()) as { error?: string; message?: string };
        if (parsed?.error) detailedMessage = parsed.error;
        else if (parsed?.message) detailedMessage = parsed.message;
      } catch {
        // Fallback to original error message if response body is not JSON
      }
    }
    throw new Error(detailedMessage);
  }

  return data as TResponse;
}
