// Verwijdert een agent of subagent definitief (account + profiel).
//
// Alleen als er nog niets aan het account hangt: geen architecten,
// activiteiten, orders, commissieregels, contracten of subagenten. Die vormen
// samen de bewijsvoering; zolang ze bestaan blijft het account staan en kan
// Koreman het alleen deactiveren of de architecten eerst overdragen.
//
// Alleen een admin met tweestapsverificatie mag dit. Admins en het
// huisaccount Koreman kunnen niet verwijderd worden.

import { createClient } from 'jsr:@supabase/supabase-js@2';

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

const LINKED: { table: string; column: string; label: [string, string] }[] = [
  { table: 'architects', column: 'agent_id', label: ['architect', 'architecten'] },
  { table: 'activities', column: 'agent_id', label: ['activiteit', 'activiteiten'] },
  { table: 'orders', column: 'agent_id', label: ['order', 'orders'] },
  { table: 'commission_entries', column: 'agent_id', label: ['commissieregel', 'commissieregels'] },
  { table: 'contracts', column: 'agent_id', label: ['contract', 'contracten'] },
  { table: 'profiles', column: 'parent_agent_id', label: ['subagent', 'subagenten'] },
  { table: 'samples', column: 'agent_id', label: ['staal', 'stalen'] },
];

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
    return json({ error: 'Alleen Koreman met tweestapsverificatie kan accounts verwijderen.' }, 403);
  }

  let userId: string | undefined;
  try {
    ({ user_id: userId } = await req.json());
  } catch {
    return json({ error: 'Ongeldige aanvraag.' }, 400);
  }
  if (!userId) return json({ error: 'Geen gebruiker opgegeven.' }, 400);
  if (userId === userData.user.id) return json({ error: 'Je kunt jezelf niet verwijderen.' }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: target, error: targetError } = await admin
    .from('profiles')
    .select('id, role, full_name, is_house_account')
    .eq('id', userId)
    .maybeSingle();
  if (targetError) return json({ error: targetError.message }, 500);
  if (!target) return json({ error: 'Gebruiker niet gevonden.' }, 404);
  if (target.is_house_account) return json({ error: 'Het huisaccount Koreman kan niet weg.' }, 400);
  if (target.role === 'admin') {
    return json({ error: 'Een Koreman-account kan hier niet verwijderd worden.' }, 400);
  }

  const blockers: string[] = [];
  for (const link of LINKED) {
    const { count, error } = await admin
      .from(link.table)
      .select('id', { count: 'exact', head: true })
      .eq(link.column, userId);
    if (error) return json({ error: error.message }, 500);
    if (count && count > 0) blockers.push(`${count} ${count === 1 ? link.label[0] : link.label[1]}`);
  }

  if (blockers.length > 0) {
    return json(
      {
        error:
          `${target.full_name} heeft nog ${blockers.join(', ')}. Dat is bewijsvoering en blijft ` +
          'bewaard, dus het account kan niet weg. Deactiveer het account, of draag de ' +
          'architecten eerst over aan een andere agent.',
        blockers,
      },
      409,
    );
  }

  // Profiel gaat mee via ON DELETE CASCADE op auth.users.
  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) return json({ error: deleteError.message }, 400);

  return json({ deleted: userId });
});
