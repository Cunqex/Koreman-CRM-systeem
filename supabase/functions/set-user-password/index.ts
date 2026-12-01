// Koreman zet een nieuw wachtwoord voor een agent of subagent.
//
// Voor als iemand zijn inloggegevens kwijt is, of een uitnodiging nooit heeft
// geaccepteerd: het e-mailadres wordt daarbij meteen als bevestigd gemarkeerd,
// zodat inloggen direct werkt. Het wachtwoord gaat alleen terug naar de admin
// die het instelt; het wordt nergens opgeslagen behalve als hash in Auth.
//
// Alleen een admin met tweestapsverificatie. Niet voor Koreman-accounts of het
// huisaccount.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const MIN_PASSWORD_LENGTH = 10;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Alleen POST.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Niet ingelogd.' }, 401);

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Niet ingelogd.' }, 401);

  const { data: isAdmin, error: adminError } = await caller.rpc('is_admin');
  if (adminError) return json({ error: 'Kon de rechten niet controleren.' }, 500);
  if (!isAdmin) {
    return json({ error: 'Alleen Koreman met tweestapsverificatie kan wachtwoorden instellen.' }, 403);
  }

  let userId: string | undefined;
  let password: string | undefined;
  try {
    ({ user_id: userId, password } = await req.json());
  } catch {
    return json({ error: 'Ongeldige aanvraag.' }, 400);
  }
  if (!userId) return json({ error: 'Geen gebruiker opgegeven.' }, 400);
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    return json({ error: `Het wachtwoord moet minimaal ${MIN_PASSWORD_LENGTH} tekens zijn.` }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: target, error: targetError } = await admin
    .from('profiles')
    .select('id, role, email, is_house_account')
    .eq('id', userId)
    .maybeSingle();
  if (targetError) return json({ error: targetError.message }, 500);
  if (!target) return json({ error: 'Gebruiker niet gevonden.' }, 404);
  if (target.is_house_account || target.role === 'admin') {
    return json({ error: 'Voor dit account kan hier geen wachtwoord worden ingesteld.' }, 400);
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
    password,
    email_confirm: true,
  });
  if (updateError) {
    return json(
      {
        error: /weak|pwned|characters/i.test(updateError.message)
          ? 'Dit wachtwoord voldoet niet aan de eisen (kleine letter, hoofdletter en cijfer).'
          : updateError.message,
      },
      400,
    );
  }

  return json({ user_id: userId, email: target.email });
});
