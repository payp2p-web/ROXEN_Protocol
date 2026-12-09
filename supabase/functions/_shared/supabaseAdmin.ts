import { createClient, type SupabaseClient, type User } from 'https://esm.sh/@supabase/supabase-js@2.57.4';

export const BOOTSTRAPPED_OWNER_EMAIL = 'sameerad2322@gmail.com';

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Function environment.');
  }
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function getAuthenticatedUser(
  supabaseAdmin: SupabaseClient,
  req: Request,
): Promise<User> {
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    throw new Error('Missing Authorization Bearer token.');
  }
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user) {
    throw new Error('Invalid or expired user session.');
  }
  return data.user;
}

export async function requireAdmin(
  supabaseAdmin: SupabaseClient,
  req: Request,
): Promise<{ user: User; role: 'SUPER_ADMIN' | 'ADMIN' | 'AUDITOR' }> {
  const user = await getAuthenticatedUser(supabaseAdmin, req);
  const email = (user.email || '').toLowerCase();
  const isConfirmedOwner =
    email === BOOTSTRAPPED_OWNER_EMAIL && Boolean(user.email_confirmed_at);

  if (isConfirmedOwner) {
    return { user, role: 'SUPER_ADMIN' };
  }

  const { data: roleRow, error } = await supabaseAdmin
    .from('admin_roles')
    .select('role')
    .eq('user_uuid', user.id)
    .maybeSingle();

  if (error || !roleRow?.role) {
    throw new Error('Administrator authorization required.');
  }

  return {
    user,
    role: roleRow.role as 'SUPER_ADMIN' | 'ADMIN' | 'AUDITOR',
  };
}

export async function writeActivityLog(
  supabaseAdmin: SupabaseClient,
  params: {
    actorUuid: string;
    actorEmail: string;
    action: string;
    targetType: string;
    targetId: string;
    summary: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await supabaseAdmin.from('activity_logs').insert({
    actor_uuid: params.actorUuid,
    actor_email: params.actorEmail.slice(0, 200),
    action: params.action.slice(0, 80),
    target_type: params.targetType.slice(0, 40),
    target_id: params.targetId.slice(0, 128),
    summary: params.summary.slice(0, 400),
    metadata: params.metadata ?? {},
  });
}

export function validateExternalRpcUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:') {
    throw new Error('Configured TON RPC URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Blocked private or internal RPC endpoint host.');
  }
  return parsed;
}
