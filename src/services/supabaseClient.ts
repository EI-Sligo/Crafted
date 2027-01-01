import { createClient, SupabaseClient } from '@supabase/supabase-js';

function isPlaceholderValue(val?: string | null): boolean {
  if (!val) return true;
  const v = val.toLowerCase().trim();
  return (
    v === '' ||
    v.includes('your-project.supabase.co') ||
    v.includes('placeholder') ||
    v === 'your-anon-key-here' ||
    v === 'your-supabase-anon-key-here' ||
    v === 'your_supabase_anon_key' ||
    v === 'your-publishable-key-here' ||
    v === 'your-supabase-publishable-key-here' ||
    v === 'your_supabase_publishable_key'
  );
}

function sanitizeUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  let u = rawUrl.trim().replace(/^["']|["']$/g, ''); // strip quotes
  u = u.replace(/\/+$/, ''); // strip trailing slash
  if (u && !u.startsWith('http://') && !u.startsWith('https://')) {
    u = `https://${u}`;
  }
  return u;
}

function sanitizeKey(rawKey?: string | null): string {
  if (!rawKey) return '';
  return rawKey.trim().replace(/^["']|["']$/g, '').replace(/[\r\n\t]/g, '');
}

export function getActiveSupabaseUrl(): string {
  // Build-time env only. Runtime/localStorage overrides were removed: letting
  // stored values replace the project URL/key is a phishing/misdirection vector.
  const envVal = typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_SUPABASE_URL as string | undefined)
    : undefined;
  return envVal && !isPlaceholderValue(envVal) ? sanitizeUrl(envVal) : '';
}

export function getActiveSupabaseAnonKey(): string {
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : ({} as any);
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (publishableKey && !isPlaceholderValue(publishableKey)) return sanitizeKey(publishableKey);
  const anonKey = env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (anonKey && !isPlaceholderValue(anonKey)) return sanitizeKey(anonKey);
  const genericKey = env.VITE_SUPABASE_KEY as string | undefined;
  if (genericKey && !isPlaceholderValue(genericKey)) return sanitizeKey(genericKey);
  return '';
}

// Modern and legacy aliases
export const getActiveSupabaseKey = getActiveSupabaseAnonKey;
export const getActiveSupabasePublishableKey = getActiveSupabaseAnonKey;

/**
 * Checks whether valid Supabase configuration is present in the environment or runtime storage.
 */
export function isSupabaseConfigured(): boolean {
  const url = getActiveSupabaseUrl();
  const anonKey = getActiveSupabaseAnonKey();

  return Boolean(
    url &&
    anonKey &&
    url.startsWith('https://') &&
    !isPlaceholderValue(url) &&
    !isPlaceholderValue(anonKey)
  );
}

/**
 * Returns diagnostic metadata about current Supabase credentials.
 */
export function getSupabaseConfigDiagnostics() {
  const url = getActiveSupabaseUrl();
  const anonKey = getActiveSupabaseAnonKey();
  const hasBuildEnv = Boolean(import.meta.env.VITE_SUPABASE_URL && !isPlaceholderValue(import.meta.env.VITE_SUPABASE_URL));
  const source: 'env' | 'none' = hasBuildEnv ? 'env' : 'none';

  return {
    isConfigured: isSupabaseConfigured(),
    hasUrl: Boolean(url),
    hasAnonKey: Boolean(anonKey),
    hasBuildEnv,
    source,
    urlPreview: url ? (url.length > 28 ? url.substring(0, 25) + '...' : url) : '(not set)',
    keyPreview: anonKey ? `${anonKey.substring(0, 8)}...${anonKey.substring(anonKey.length - 4)}` : '(not set)',
  };
}

function initClient(): SupabaseClient {
  const configured = isSupabaseConfigured();
  const url = configured ? getActiveSupabaseUrl() : 'https://placeholder.supabase.co';
  const key = configured ? getActiveSupabaseAnonKey() : 'placeholder-anon-key';

  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

let activeClient: SupabaseClient = initClient();

/**
 * Runtime credential override was removed for security; configuration comes
 * from build-time environment variables only. Kept as a no-op for callers.
 */
export function updateSupabaseCredentials(_url: string, _anonKey: string): boolean {
  return false;
}

/**
 * Real-time probe to test connection to Supabase database.
 */
export async function testSupabaseConnection(
  testUrl?: string,
  testKey?: string
): Promise<{ success: boolean; message: string; userCount?: number }> {
  try {
    const targetUrl = testUrl !== undefined ? sanitizeUrl(testUrl) : getActiveSupabaseUrl();
    const targetKey = testKey !== undefined ? sanitizeKey(testKey) : getActiveSupabaseAnonKey();

    if (!targetUrl || !targetKey || isPlaceholderValue(targetUrl) || isPlaceholderValue(targetKey)) {
      return {
        success: false,
        message: 'Please provide both your Supabase Project URL and Anon/Public Key.',
      };
    }

    const client = createClient(targetUrl, targetKey, {
      auth: { persistSession: false },
    });

    // Probe 1: Check if 'profiles' table exists and query count
    const { count, error } = await client
      .from('profiles')
      .select('*', { count: 'exact', head: true });

    if (error) {
      if (error.code === 'PGRST116' || error.message.includes('relation "public.profiles" does not exist') || error.code === '42P01') {
        return {
          success: false,
          message: 'Connected to Supabase, but the "profiles" table was not found. Please run the script in SUPABASE_SCHEMA.md in your Supabase SQL Editor.',
        };
      }
      return {
        success: false,
        message: `Supabase error (${error.code || 'API'}): ${error.message}`,
      };
    }

    return {
      success: true,
      message: 'Successfully connected to live Supabase database!',
      userCount: count || 0,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Network connection to Supabase failed.',
    };
  }
}

/**
 * Shared Supabase Client instance for Crafted TradeNet.
 * Proxied with function binding preserved.
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const val = (activeClient as any)[prop];
    if (typeof val === 'function') {
      return val.bind(activeClient);
    }
    return val;
  },
});

export default supabase;
