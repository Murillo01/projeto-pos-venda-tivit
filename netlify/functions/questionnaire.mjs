import crypto from "node:crypto";
import { getDatabase } from "@netlify/database";

const db = getDatabase();

export default async (req) => {
  try {
    if (req.method === "GET") {
      const url = new URL(req.url);
      const token = url.searchParams.get("token");
      if (!token) {
        return Response.json({ error: "Link inválido ou expirado." }, { status: 400 });
      }

      const rows = await db.sql`
        SELECT l.token, l.used_at, ph.id AS phase_id, ph.kind, p.name AS project_name, p.code AS project_code,
               q.status, q.answers, q.custom_qs, q.shifts_breakdown
        FROM questionnaire_links l
        JOIN phases ph ON ph.id = l.phase_id
        JOIN projects p ON p.id = ph.project_id
        LEFT JOIN questionnaire_responses q ON q.phase_id = ph.id
        WHERE l.token = ${token}
      `;
      if (!rows.length) {
        return Response.json({ error: "Link não encontrado." }, { status: 404 });
      }

      const row = rows[0];
      if (row.used_at) {
        return Response.json(
          { error: "already_used", usedAt: row.used_at, projectName: row.project_name },
          { status: 410 }
        );
      }

      return Response.json({
        token: row.token,
        phaseId: row.phase_id,
        kind: row.kind,
        projectName: row.project_name,
        projectCode: row.project_code || "",
        status: row.status || "enviado",
        answers: row.answers || {},
        custom: row.custom_qs || [],
        shiftsBreakdown: row.shifts_breakdown || {},
      });
    }

    if (req.method === "POST") {
      const body = await req.json();

      // Gerar novo link de uso único
      if (body.action === "create-link") {
        const { phaseId } = body;
        if (!phaseId) return Response.json({ error: "phaseId obrigatório" }, { status: 400 });

        const token = crypto.randomUUID().replace(/-/g, "");
        await db.sql`
          INSERT INTO questionnaire_links (token, phase_id)
          VALUES (${token}, ${phaseId})
        `;
        await db.sql`
          INSERT INTO questionnaire_responses (phase_id, status, sent_at)
          VALUES (${phaseId}, 'enviado', NOW())
          ON CONFLICT (phase_id) DO UPDATE SET
            status = CASE WHEN questionnaire_responses.status = 'respondido' THEN 'respondido' ELSE 'enviado' END,
            sent_at = COALESCE(questionnaire_responses.sent_at, NOW())
        `;
        return Response.json({ token });
      }

      // Submissão do cliente via link de uso único
      const { token, answers = {}, custom = {}, shiftsBreakdown = {}, attachments = [] } = body;
      if (!token) return Response.json({ error: "Token obrigatório" }, { status: 400 });

      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");

        const linkRes = await client.query(
          `UPDATE questionnaire_links
           SET used_at = NOW()
           WHERE token = $1 AND used_at IS NULL
           RETURNING phase_id`,
          [token]
        );
        if (!linkRes.rows.length) {
          await client.query("ROLLBACK");
          return Response.json({ error: "already_used" }, { status: 410 });
        }

        const phaseId = linkRes.rows[0].phase_id;
        const existing = await client.query(
          `SELECT custom_qs FROM questionnaire_responses WHERE phase_id = $1`,
          [phaseId]
        );
        const prevCustom = existing.rows[0]?.custom_qs || [];
        const updatedCustom = prevCustom.map((c) => ({
          ...c,
          answer: typeof custom[c.id] === "string" ? custom[c.id] : c.answer || "",
        }));

        await client.query(
          `INSERT INTO questionnaire_responses (phase_id, status, raw_payload, answers, custom_qs, shifts_breakdown, answered_at)
           VALUES ($1, 'respondido', $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, NOW())
           ON CONFLICT (phase_id) DO UPDATE SET
             status = 'respondido',
             raw_payload = EXCLUDED.raw_payload,
             answers = EXCLUDED.answers,
             custom_qs = EXCLUDED.custom_qs,
             shifts_breakdown = EXCLUDED.shifts_breakdown,
             answered_at = NOW()`,
          [
            phaseId,
            JSON.stringify(body),
            JSON.stringify(answers),
            JSON.stringify(updatedCustom),
            JSON.stringify(shiftsBreakdown),
          ]
        );

        const verRes = await client.query(
          `SELECT COALESCE(MAX(version), 0) + 1 AS next_ver FROM questionnaire_versions WHERE phase_id = $1`,
          [phaseId]
        );
        const nextVer = verRes.rows[0].next_ver;
        await client.query(
          `INSERT INTO questionnaire_versions (id, phase_id, version, source, token, answers, custom_qs, shifts_breakdown)
           VALUES ($1, $2, $3, 'link_cliente', $4, $5::jsonb, $6::jsonb, $7::jsonb)`,
          [
            crypto.randomUUID().slice(0, 12),
            phaseId,
            nextVer,
            token,
            JSON.stringify(answers),
            JSON.stringify(updatedCustom),
            JSON.stringify(shiftsBreakdown),
          ]
        );

        for (const att of Array.isArray(attachments) ? attachments : []) {
          if (!att?.data || !att?.name) continue;
          const isImg = att.kind === "image" || (att.mime || "").startsWith("image/");
          await client.query(
            `INSERT INTO attachments (id, phase_id, kind, name, mime, size_bytes, data_url)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              att.id || crypto.randomUUID().slice(0, 10),
              phaseId,
              isImg ? "image" : "file",
              att.name,
              att.mime || "",
              Number(att.size || 0),
              att.data,
            ]
          );
        }

        await client.query("COMMIT");
        return Response.json({ ok: true, version: nextVer });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    return new Response("Method not allowed", { status: 405 });
  } catch (err) {
    console.error("API /api/questionnaire error:", err);
    return Response.json({ error: err.message || "Erro interno" }, { status: 500 });
  }
};

export const config = { path: "/api/questionnaire" };
