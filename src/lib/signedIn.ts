import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Whether this client is signed in right now. Row-level security answers a request without a sign-in with no rows, not
 * an error, so a list read before the sign-in is back (a page opened in the background, a refresh that failed) looks
 * like a person with nothing: check this before taking "nothing" as an answer.
 */
export async function signedInNow(client: SupabaseClient): Promise<boolean> {
  try {
    const { data } = await client.auth.getSession();
    return Boolean(data.session?.access_token);
  } catch {
    return false;
  }
}
