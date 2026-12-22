import { getDatabase } from "@netlify/database";

const db = getDatabase();

export default async (req) => {
  try {
    if (req.method === "GET") {
      const url = new URL(req.url);
      const phaseId = url.searchParams.get("phaseId");
      if (!phaseId) return Response.json({ error: "phaseId obrigatório" }, { status: 400 });

      const rows = await db.sql`
        SELECT ph.id AS phase_id, ph.kind, p.name AS project_name,
               q.status, q.answers, q.custom_qs, q.shifts_breakdown
        FROM phases ph
        JOIN projects p ON p.id = ph.project_id
        LEFT JOIN questionnaire_responses q ON q.phase_id = ph.id
        WHERE ph.id = ${phaseId}
      `;
      if (!rows.length) return Response.json({ error: "Questionário não encontrado" }, { status: 404 });

      const row = rows[0];
      return Response.json({
        phaseId: row.phase_id,
        kind: row.kind,
        projectName: row.project_name,
        status: row.status || "pendente",
        answers: row.answers || {},
        custom: row.custom_qs || [],
        shiftsBreakdown: row.shifts_breakdown || {},
      });
    }

    if (req.method === "POST") {
      const body = await req.json();
      const { phaseId, answers = {}, custom = {}, shiftsBreakdown = {} } = body;
      if (!phaseId) return Response.json({ error: "phaseId obrigatório" }, { status: 400 });

      const existing = await db.sql`
        SELECT custom_qs FROM questionnaire_responses WHERE phase_id = ${phaseId}
      `;
      const prevCustom = existing[0]?.custom_qs || [];
      const updatedCustom = prevCustom.map((c) => ({
        ...c,
        answer: typeof custom[c.id] === "string" ? custom[c.id] : c.answer || "",
      }));

      await db.sql`
        INSERT INTO questionnaire_responses (phase_id, status, raw_payload, answers, custom_qs, shifts_breakdown, answered_at)
        VALUES (${phaseId}, 'respondido', ${JSON.stringify(body)}::jsonb, ${JSON.stringify(answers)}::jsonb, ${JSON.stringify(updatedCustom)}::jsonb, ${JSON.stringify(shiftsBreakdown)}::jsonb, NOW())
        ON CONFLICT (phase_id) DO UPDATE SET
          status = 'respondido',
          raw_payload = EXCLUDED.raw_payload,
          answers = EXCLUDED.answers,
          custom_qs = EXCLUDED.custom_qs,
          shifts_breakdown = EXCLUDED.shifts_breakdown,
          answered_at = NOW()
      `;

      return Response.json({ ok: true });
    }

    return new Response("Method not allowed", { status: 405 });
  } catch (err) {
    console.error("API /api/questionnaire error:", err);
    return Response.json({ error: err.message || "Erro interno" }, { status: 500 });
  }
};

export const config = { path: "/api/questionnaire" };
