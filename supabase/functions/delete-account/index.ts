import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function respond(message: string, status: number) {
  return new Response(JSON.stringify({ message }), {
    status,
    headers,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== "POST") {
    return respond("Method not allowed.", 405);
  }

  try {
    const token = req.headers.get("Authorization");

    if (!token?.startsWith("Bearer ")) {
      return respond("Please sign in.", 401);
    }

    const url = Deno.env.get("SUPABASE_URL")!;
    const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;

    const admin = createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: { user }, error } =
      await admin.auth.getUser(token.slice(7));

    if (error || !user || !user.email) {
      return respond("Please sign in again.", 401);
    }

    const body = await req.json();

    if (
      body.confirmation !== "DELETE" ||
      typeof body.password !== "string" ||
      !body.password
    ) {
      return respond("Confirmation and password required.", 400);
    }

    const verifier = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const verification = await verifier.auth.signInWithPassword({
      email: user.email,
      password: body.password,
    });

    if (
      verification.error ||
      verification.data.user?.id !== user.id
    ) {
      return respond("Password verification failed.", 403);
    }
const avatar = await admin.storage
  .from("driver-avatars")
  .remove([`${user.id}/avatar.jpg`]);

if (avatar.error) {
  return respond("Unable to remove profile picture.", 500);
}
    const result = await admin.auth.admin.deleteUser(user.id);

    if (result.error) {
      return respond("Unable to delete account.", 500);
    }

    return respond("Account deleted successfully.", 200);
  } catch {
    return respond("Unable to complete request.", 500);
  }
});