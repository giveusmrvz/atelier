import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Connexion requise." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const pixabayKey = Deno.env.get("PIXABAY_API_KEY");
    if (!supabaseUrl || !anonKey || !pixabayKey) {
      return json({ error: "Configuration serveur incomplète. Vérifie les secrets Supabase." }, 500);
    }

    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return json({ error: "Session invalide. Reconnecte-toi." }, 401);

    const body = await req.json().catch(() => ({}));
    const q = String(body.q || "").trim().slice(0, 100);
    if (!q) return json({ error: "Indique un mot-clé pour lancer la recherche." }, 400);

    const imageType = ["all", "photo", "illustration", "vector"].includes(body.image_type) ? body.image_type : "all";
    const orientation = ["all", "horizontal", "vertical"].includes(body.orientation) ? body.orientation : "all";
    const page = Math.max(1, Math.min(20, Number.parseInt(body.page, 10) || 1));

    const params = new URLSearchParams({
      key: pixabayKey,
      q,
      lang: "fr",
      image_type: imageType,
      orientation,
      safesearch: "true",
      order: "popular",
      per_page: "32",
      page: String(page),
    });

    const response = await fetch("https://pixabay.com/api/?" + params.toString(), {
      headers: { "Accept": "application/json" },
    });
    if (!response.ok) {
      const message = response.status === 429
        ? "Limite de recherche Pixabay atteinte. Réessaie dans une minute."
        : "Pixabay ne répond pas correctement pour le moment.";
      return json({ error: message }, response.status === 429 ? 429 : 502);
    }

    const data = await response.json();
    const hits = (data.hits || []).map((hit: Record<string, unknown>) => ({
      id: hit.id,
      type: hit.type,
      tags: hit.tags,
      pageURL: hit.pageURL,
      previewURL: hit.previewURL,
      webformatURL: hit.webformatURL,
      largeImageURL: hit.largeImageURL || hit.webformatURL,
      width: hit.imageWidth || hit.webformatWidth,
      height: hit.imageHeight || hit.webformatHeight,
      user: hit.user,
    }));

    return new Response(JSON.stringify({ totalHits: data.totalHits || 0, hits }), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (error) {
    console.error("pixabay-search:", error instanceof Error ? error.message : "unknown error");
    return json({ error: "La recherche Pixabay a échoué. Réessaie dans un instant." }, 500);
  }
});
