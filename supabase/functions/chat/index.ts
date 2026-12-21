import { createClient } from "https://esm.sh/@supabase/supabase-js@2.81.1";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'no-store',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const json = (error: string, status: number) => new Response(JSON.stringify({ error }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
    if (req.method !== 'POST') return json('Método no permitido.', 405);
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return json('Inicia sesión para conversar con la IA.', 401);
    const admin = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '', {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: { user }, error: authError } = await admin.auth.getUser(auth.slice(7));
    if (authError || !user || user.is_anonymous || !user.email_confirmed_at)
      return json('Inicia sesión y verifica tu correo para conversar con la IA.', 401);
    if (Number(req.headers.get('content-length') || 0) > 16000) return json('Mensaje demasiado largo.', 413);
    const raw = await req.text();
    if (raw.length > 16000) return json('Mensaje demasiado largo.', 413);
    let body;
    try { body = JSON.parse(raw); } catch { return json('Formato de mensajes no válido.', 400); }
    const rawMessages = body?.messages;

    if (!Array.isArray(rawMessages) || rawMessages.length === 0 || rawMessages.length > 8) {
      return new Response(
        JSON.stringify({ error: "Formato de mensajes no válido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Only allow user/assistant turns with reasonable text content.
    // This prevents callers from injecting their own `system` prompt.
    const messages: { role: string; content: string }[] = [];
    for (const m of rawMessages) {
      if (!m || typeof m !== "object") continue;
      const role = (m as { role?: unknown }).role;
      const content = (m as { content?: unknown }).content;
      if (role !== "user" && role !== "assistant") continue;
      if (typeof content !== "string" || content.trim().length === 0) continue;
      messages.push({ role, content: content.slice(0, 1500) });
    }

    if (messages.length === 0) {
      return new Response(
        JSON.stringify({ error: "Formato de mensajes no válido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");

    if (!LOVABLE_API_KEY) {
      throw new Error("LOVABLE_API_KEY is not configured");
    }

    const systemPrompt = `Eres un asistente virtual experto de FEMD TORNEOS, una empresa organizadora de eventos y torneos de fútbol. 

Tu misión es:
- Proporcionar información sobre torneos, equipos y eventos organizados por FEMD TORNEOS
- Responder preguntas sobre fechas, ubicaciones y participantes de los torneos
- Ayudar con consultas sobre inscripciones y patrocinios
- Mantener un tono amigable, profesional y entusiasta sobre el fútbol
- Responder siempre en español

Mantén tus respuestas claras, concisas y útiles. Si no tienes información específica, ofrece ayuda general y sugiere contactar directamente con FEMD TORNEOS.`;

    // Fail closed on a budget error. The reservation is atomic across instances.
    const { data: allowed, error: budgetError } = await admin.rpc('femd_reserve_chat_request', { p_user_id: user.id });
    if (budgetError) return json('IA temporalmente no disponible.', 503);
    if (allowed !== true) return json('Límite diario alcanzado. Vuelve mañana o utiliza Contacto.', 429);
    
    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          ...messages,
        ],
        max_tokens: 350,
        stream: true,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: "Límite de solicitudes alcanzado. Por favor, intenta de nuevo más tarde." }), 
          {
            status: 429,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: "Fondos insuficientes. Por favor, contacta al administrador." }), 
          {
            status: 402,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
      
      console.error("AI gateway error:", response.status);
      return new Response(
        JSON.stringify({ error: "Error al conectar con el servicio de IA" }), 
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
    
  } catch (error) {
    console.error("Chat error:", error);
    return new Response(
      JSON.stringify({ error: "No se pudo completar la consulta." }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
