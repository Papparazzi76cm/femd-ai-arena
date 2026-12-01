import { synchronizeKnockoutSlots } from '../_shared/knockoutSync.ts';
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "X-Automatic-Brackets": "enabled",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const url = new URL(req.url);
    const action = url.searchParams.get("action");
    const token = url.searchParams.get("token");

    if (!token) {
      return new Response(
        JSON.stringify({ error: "Token requerido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Get assignment by token
    const { data: assignment, error: assignError } = await supabaseAdmin
      .from("mesa_assignments")
      .select("*")
      .eq("token", token)
      .maybeSingle();

    if (assignError || !assignment) {
      return new Response(
        JSON.stringify({ error: "Asignación no encontrada" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // GET: Return assignment + match details
    if (req.method === "GET" || action === "get") {
      const { data: match } = await supabaseAdmin
        .from("matches")
        .select("*")
        .eq("id", assignment.match_id)
        .single();

      if (!match) {
        return new Response(
          JSON.stringify({ error: "Partido no encontrado" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Get team names
      const { data: homeTeam } = await supabaseAdmin
        .from("teams")
        .select("id, name, logo_url")
        .eq("id", match.home_team_id)
        .single();

      const { data: awayTeam } = await supabaseAdmin
        .from("teams")
        .select("id, name, logo_url")
        .eq("id", match.away_team_id)
        .single();

      // Get event info
      const { data: event } = await supabaseAdmin
        .from("events")
        .select("id, title, date, location")
        .eq("id", match.event_id)
        .single();

      // Get field + facility info
      let facility = null;
      let field = null;
      if (match.field_id) {
        const { data: fieldData } = await supabaseAdmin
          .from("fields")
          .select("id, name, facility_id")
          .eq("id", match.field_id)
          .single();
        field = fieldData;

        if (fieldData?.facility_id) {
          const { data: facilityData } = await supabaseAdmin
            .from("facilities")
            .select("id, name, address, city")
            .eq("id", fieldData.facility_id)
            .single();
          facility = facilityData;
        }
      }

      // Get category info
      let category = null;
      if (match.category_id) {
        const { data: eventCat } = await supabaseAdmin
          .from("event_categories")
          .select("id, category_id")
          .eq("id", match.category_id)
          .single();
        if (eventCat) {
          const { data: catData } = await supabaseAdmin
            .from("categories")
            .select("id, name, age_group")
            .eq("id", eventCat.category_id)
            .single();
          category = catData;
        }
      }

      return new Response(
        JSON.stringify({
          assignment,
          match,
          homeTeam,
          awayTeam,
          event,
          facility,
          field,
          category,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // POST: Handle actions (accept, reject, update_match)
    if (req.method === "POST") {
      const body = await req.json();

      if (action === "accept") {
        const { error } = await supabaseAdmin
          .from("mesa_assignments")
          .update({ status: "accepted", accepted_at: new Date().toISOString() })
          .eq("id", assignment.id);

        if (error) throw error;

        return new Response(
          JSON.stringify({ success: true, message: "Asignación aceptada" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (action === "reject") {
        const { error } = await supabaseAdmin
          .from("mesa_assignments")
          .update({ status: "rejected" })
          .eq("id", assignment.id);

        if (error) throw error;

        return new Response(
          JSON.stringify({ success: true, message: "Asignación rechazada" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (action === "update_match") {
        if (assignment.status !== "accepted") {
          return new Response(
            JSON.stringify({ error: "Debes aceptar la asignación primero" }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { updates } = body;
        if (!updates) {
          return new Response(
            JSON.stringify({ error: "No hay actualizaciones" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Only allow specific fields to be updated
        const VALID_STATUSES = [
          "scheduled", "in_progress", "first_half", "half_time",
          "second_half", "finished", "cancelled",
        ];
        const numericFields = [
          "home_score", "away_score",
          "home_yellow_cards", "home_red_cards",
          "away_yellow_cards", "away_red_cards",
        ];

        const safeUpdates: Record<string, unknown> = {};

        for (const key of numericFields) {
          const value = updates[key];
          if (value === undefined) continue;
          if (value === null) { safeUpdates[key] = null; continue; }
          if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 99) {
            return new Response(
              JSON.stringify({ error: `Valor no válido para ${key}` }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
          safeUpdates[key] = value;
        }

        if (updates.status !== undefined) {
          if (typeof updates.status !== "string" || !VALID_STATUSES.includes(updates.status)) {
            return new Response(
              JSON.stringify({ error: "Estado no válido" }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
          safeUpdates.status = updates.status;
        }

        if (updates.started_at !== undefined) {
          if (updates.started_at === null) {
            safeUpdates.started_at = null;
          } else if (
            typeof updates.started_at === "string" &&
            !Number.isNaN(Date.parse(updates.started_at))
          ) {
            safeUpdates.started_at = new Date(updates.started_at).toISOString();
          } else {
            return new Response(
              JSON.stringify({ error: "Fecha de inicio no válida" }),
              { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        }

        if (Object.keys(safeUpdates).length === 0) {
          return new Response(
            JSON.stringify({ error: "No hay actualizaciones válidas" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const { error } = await supabaseAdmin
          .from("matches")
          .update(safeUpdates)
          .eq("id", assignment.match_id);

        if (error) throw error;

        const { data: savedMatch, error: matchReadError } = await supabaseAdmin
          .from('matches').select('event_id').eq('id', assignment.match_id).single();
        if (matchReadError) throw matchReadError;
        const resolved = await synchronizeKnockoutSlots(supabaseAdmin, savedMatch.event_id);

        return new Response(
          JSON.stringify({ success: true, resolved }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (["add_goal", "delete_goal", "add_card", "delete_card", "save_mvp"].includes(action ?? "")) {
        const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        if (assignment.status !== "accepted") return json({ error: "Debes aceptar la asignación primero" }, 403);
        const matchId = assignment.match_id;
        const { data: m } = await supabaseAdmin.from("matches").select("home_team_id, away_team_id").eq("id", matchId).single();
        if (!m) return json({ error: "Partido no encontrado" }, 404);
        const uuidRe = /^[0-9a-f-]{36}$/i;
        const validTeam = (t: unknown) => typeof t === "string" && (t === m.home_team_id || t === m.away_team_id);
        const validMinute = (v: unknown) => v === null || v === undefined || v === "" || (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 200);
        const minuteVal = (v: unknown) => (v === null || v === undefined || v === "") ? null : Number(v);
        const recalcScore = async () => {
          const { data: goals } = await supabaseAdmin.from("match_goals").select("team_id").eq("match_id", matchId);
          const list = goals ?? [];
          await supabaseAdmin.from("matches").update({
            home_score: list.filter((g) => g.team_id === m.home_team_id).length,
            away_score: list.filter((g) => g.team_id === m.away_team_id).length,
          }).eq("id", matchId);
        };
        if (action === "add_goal" || action === "add_card") {
          if (!validTeam(body.team_id) || (body.player_id != null && !uuidRe.test(String(body.player_id))) || !validMinute(body.minute)) return json({ error: "Datos no válidos" }, 400);
          if (action === "add_goal") {
            const { data, error } = await supabaseAdmin.from("match_goals").insert({ match_id: matchId, team_id: body.team_id, player_id: body.player_id ?? null, minute: minuteVal(body.minute), is_own_goal: false }).select().single();
            if (error) throw error;
            await recalcScore();
            return json({ success: true, record: data });
          }
          if (!["yellow", "red"].includes(String(body.card_type)) || !body.player_id) return json({ error: "Datos no válidos" }, 400);
          const { data, error } = await supabaseAdmin.from("match_cards").insert({ match_id: matchId, team_id: body.team_id, player_id: body.player_id, card_type: body.card_type, minute: minuteVal(body.minute) }).select().single();
          if (error) throw error;
          return json({ success: true, record: data });
        }
        if (action === "delete_goal" || action === "delete_card") {
          if (!uuidRe.test(String(body.id))) return json({ error: "Datos no válidos" }, 400);
          const table = action === "delete_goal" ? "match_goals" : "match_cards";
          const { error } = await supabaseAdmin.from(table).delete().eq("id", body.id).eq("match_id", matchId);
          if (error) throw error;
          if (action === "delete_goal") await recalcScore();
          return json({ success: true });
        }
        // save_mvp
        if (!uuidRe.test(String(body.player_id))) return json({ error: "Datos no válidos" }, 400);
        const photo = typeof body.photo_url === "string" && body.photo_url.length < 1000 ? body.photo_url : null;
        const { data: existing } = await supabaseAdmin.from("match_mvps").select("id, photo_url").eq("match_id", matchId).maybeSingle();
        const { error } = existing
          ? await supabaseAdmin.from("match_mvps").update({ player_id: body.player_id, photo_url: photo ?? existing.photo_url }).eq("id", existing.id)
          : await supabaseAdmin.from("match_mvps").insert({ match_id: matchId, player_id: body.player_id, photo_url: photo });
        if (error) throw error;
        return json({ success: true });
      }

      if (action === "reset_match") {
        if (assignment.status !== "accepted") {
          return new Response(
            JSON.stringify({ error: "Debes aceptar la asignación primero" }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
        // Delete all child records for this match
        await supabaseAdmin.from("match_goals").delete().eq("match_id", assignment.match_id);
        await supabaseAdmin.from("match_cards").delete().eq("match_id", assignment.match_id);
        await supabaseAdmin.from("match_mvps").delete().eq("match_id", assignment.match_id);
        // Reset the match itself
        const { error } = await supabaseAdmin
          .from("matches")
          .update({
            status: "scheduled",
            home_score: null,
            away_score: null,
            home_yellow_cards: 0,
            home_red_cards: 0,
            away_yellow_cards: 0,
            away_red_cards: 0,
            started_at: null,
          })
          .eq("id", assignment.match_id);
        if (error) throw error;
        const { data: resetMatch, error: matchReadError } = await supabaseAdmin
          .from('matches').select('event_id').eq('id', assignment.match_id).single();
        if (matchReadError) throw matchReadError;
        const resolved = await synchronizeKnockoutSlots(supabaseAdmin, resetMatch.event_id);
        return new Response(
          JSON.stringify({ success: true, resolved }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ error: "Acción no válida" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: "Método no permitido" }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Error:", error);
    return new Response(
      JSON.stringify({ error: "Error interno del servidor" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
