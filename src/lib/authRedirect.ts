import { supabase } from './supabase';

/**
 * Verwerkt de terugkeer vanuit een e-maillink (uitnodiging of wachtwoord
 * vergeten) vóór de app start.
 *
 * - Uitnodigingen die Koreman verstuurt, komen terug met tokens in de hash
 *   (#access_token=…&type=invite). Onze client gebruikt PKCE en negeert die,
 *   dus zetten we de sessie hier zelf.
 * - "Wachtwoord vergeten" komt terug met ?code=…; die wisselt supabase-js zelf
 *   in. We wachten daar alleen op.
 * - Met ?next=wachtwoord-herstellen (of type invite/recovery) gaat de gebruiker
 *   daarna naar het scherm om een wachtwoord te kiezen.
 *
 * Daarna wordt de URL opgeschoond, zodat er geen tokens in de adresbalk blijven.
 */
export async function handleAuthRedirect() {
  const url = new URL(window.location.href);
  const hash = url.hash.replace(/^#/, '');
  const next = url.searchParams.get('next');

  const tokenStart = hash.indexOf('access_token=');
  const errorStart = hash.indexOf('error=');
  const hasCode = url.searchParams.has('code');

  if (tokenStart === -1 && errorStart === -1 && !hasCode) return;

  let target = '#/';

  if (tokenStart !== -1) {
    const params = new URLSearchParams(hash.slice(tokenStart));
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    const type = params.get('type');
    let ok = false;
    if (accessToken && refreshToken) {
      try {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        ok = !error;
      } catch {
        ok = false;
      }
    }
    if (!ok) target = '#/login?fout=link';
    else if (next || type === 'invite' || type === 'recovery') target = '#/wachtwoord-herstellen';
  } else if (hasCode) {
    // detectSessionInUrl wisselt de code in; getSession wacht daarop.
    await supabase.auth.getSession();
    if (next) target = '#/wachtwoord-herstellen';
  } else {
    // Verlopen of ongeldige link: terug naar inloggen.
    const params = new URLSearchParams(hash.slice(errorStart));
    target = `#/login?fout=${encodeURIComponent(params.get('error_code') ?? 'link')}`;
  }

  window.history.replaceState(null, '', `${url.pathname}${target}`);
}

/** Waar Supabase na een e-maillink naartoe moet sturen. Zonder hash: die zou botsen met de tokens. */
export function emailRedirectUrl() {
  return `${window.location.origin}${window.location.pathname}?next=wachtwoord-herstellen`;
}
