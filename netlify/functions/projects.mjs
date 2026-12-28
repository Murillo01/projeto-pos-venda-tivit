import crypto from "node:crypto";
import { getDatabase } from "@netlify/database";

const db = getDatabase();

async function nextProjectCode(client) {
  const res = await client.query(`SELECT code FROM projects WHERE code ~ '^[0-9]+$'`);
  const max = res.rows.reduce((m, r) => Math.max(m, parseInt(r.code, 10) || 0), 0);
  return String(max + 1).padStart(2, "0");
}

async function listProjects() {
  const projects = await db.sql`
    SELECT id, code, name, description, logo, has_poc, created_at
    FROM projects
    ORDER BY created_at ASC
  `;
  if (!projects.length) return [];

  // Backfill de códigos sequenciais 01, 02, 03... para projetos antigos sem código
  let maxCode = projects.reduce((m, p) => Math.max(m, /^\d+$/.test(p.code || "") ? parseInt(p.code, 10) : 0), 0);
  for (const p of projects) {
    if (!p.code) {
      maxCode += 1;
      p.code = String(maxCode).padStart(2, "0");
      await db.sql`UPDATE projects SET code = ${p.code} WHERE id = ${p.id}`;
    }
  }

  const phases = await db.sql`
    SELECT id, project_id, kind, demand, reqs
    FROM phases
  `;
  const questionnaires = await db.sql`
    SELECT phase_id, status, answers, custom_qs, shifts_breakdown, sent_at, answered_at
    FROM questionnaire_responses
  `;
  const versions = await db.sql`
    SELECT id, phase_id, version, source, token, answers, custom_qs, shifts_breakdown, created_at
    FROM questionnaire_versions
    ORDER BY version DESC
  `;
  const components = await db.sql`
    SELECT id, phase_id, category, name, qty, area, supplier, description
    FROM phase_components
    ORDER BY position ASC
  `;
  const readPoints = await db.sql`
    SELECT id, phase_id, name, environment, flow, direction, infra, note
    FROM read_points
    ORDER BY position ASC
  `;
  const demos = await db.sql`
    SELECT phase_id, status, date, site, objective, result, steps
    FROM demos
  `;
  const attachments = await db.sql`
    SELECT id, phase_id, kind, name, mime, size_bytes, data_url, created_at
    FROM attachments
    ORDER BY created_at ASC
  `;
  const comments = await db.sql`
    SELECT id, phase_id, author, text, created_at
    FROM comments
    ORDER BY created_at ASC
  `;

  const byPhase = (rows) => {
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r.phase_id)) map.set(r.phase_id, []);
      map.get(r.phase_id).push(r);
    }
    return map;
  };

  const qMap = new Map(questionnaires.map((q) => [q.phase_id, q]));
  const vMap = byPhase(versions);
  const dMap = new Map(demos.map((d) => [d.phase_id, d]));
  const cMap = byPhase(components);
  const rpMap = byPhase(readPoints);
  const attMap = byPhase(attachments);
  const comMap = byPhase(comments);

  const phasesByProj = new Map();
  for (const ph of phases) {
    const q = qMap.get(ph.id);
    const d = dMap.get(ph.id);
    const atts = attMap.get(ph.id) || [];
    const phaseObj = {
      _dbId: ph.id,
      demand: ph.demand || "",
      reqs: ph.reqs || {},
      questionnaire: q
        ? {
            status: q.status || "pendente",
            sentAt: q.sent_at ? new Date(q.sent_at).toISOString() : "",
            answeredAt: q.answered_at ? new Date(q.answered_at).toISOString() : "",
            answers: q.answers || {},
            custom: q.custom_qs || [],
            shiftsBreakdown: q.shifts_breakdown || {},
            versions: (vMap.get(ph.id) || []).map((v) => ({
              id: v.id,
              version: v.version,
              source: v.source,
              token: v.token || "",
              answers: v.answers || {},
              custom: v.custom_qs || [],
              shiftsBreakdown: v.shifts_breakdown || {},
              at: v.created_at ? new Date(v.created_at).toISOString() : "",
            })),
          }
        : { status: "pendente", sentAt: "", answeredAt: "", answers: {}, custom: [], shiftsBreakdown: {}, versions: [] },
      components: (cMap.get(ph.id) || []).map((c) => ({
        id: c.id,
        category: c.category || "",
        name: c.name,
        qty: c.qty,
        area: c.area || "",
        supplier: c.supplier || "",
        desc: c.description || "",
      })),
      readPoints: (rpMap.get(ph.id) || []).map((r) => ({
        id: r.id,
        name: r.name,
        env: r.environment || "",
        flow: r.flow || "",
        dir: r.direction || "Entrada e saída",
        infra: r.infra || [],
        note: r.note || "",
      })),
      demo: d
        ? {
            status: d.status || "planejada",
            date: d.date || "",
            site: d.site || "",
            objective: d.objective || "",
            result: d.result || "",
            steps: d.steps || [],
          }
        : null,
      images: atts
        .filter((a) => a.kind === "image")
        .map((a) => ({ id: a.id, name: a.name, data: a.data_url })),
      files: atts
        .filter((a) => a.kind === "file")
        .map((a) => ({
          id: a.id,
          name: a.name,
          mime: a.mime || "",
          size: Number(a.size_bytes || 0),
          data: a.data_url,
          at: a.created_at ? new Date(a.created_at).toISOString() : "",
        })),
      comments: (comMap.get(ph.id) || []).map((c) => ({
        id: c.id,
        author: c.author,
        text: c.text,
        at: c.created_at ? new Date(c.created_at).toISOString() : "",
      })),
    };
    if (!phasesByProj.has(ph.project_id)) phasesByProj.set(ph.project_id, {});
    phasesByProj.get(ph.project_id)[ph.kind] = phaseObj;
  }

  return projects.map((p) => ({
    id: p.id,
    code: p.code || "",
    name: p.name,
    description: p.description || "",
    logo: p.logo || undefined,
    hasPoc: !!p.has_poc,
    createdAt: p.created_at ? new Date(p.created_at).toISOString() : new Date().toISOString(),
    phases: phasesByProj.get(p.id) || {},
  }));
}

async function upsertProject(client, p) {
  let code = (p.code || "").trim();
  if (!code) {
    const existing = await client.query(`SELECT code FROM projects WHERE id = $1`, [p.id]);
    code = existing.rows[0]?.code || (await nextProjectCode(client));
  }
  await client.query(
    `INSERT INTO projects (id, code, name, description, logo, has_poc, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (id) DO UPDATE SET
       code = COALESCE(projects.code, EXCLUDED.code),
       name = EXCLUDED.name,
       description = EXCLUDED.description,
       logo = EXCLUDED.logo,
       has_poc = EXCLUDED.has_poc,
       updated_at = NOW()`,
    [p.id, code, p.name || "Projeto", p.description || "", p.logo || null, !!p.hasPoc, p.createdAt || new Date().toISOString()]
  );

  const kinds = p.hasPoc ? ["final", "poc"] : ["final"];
  for (const kind of kinds) {
    const f = p.phases?.[kind] || {};
    const phaseId = f._dbId || `${p.id}_${kind}`;

    await client.query(
      `INSERT INTO phases (id, project_id, kind, demand, reqs)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (project_id, kind) DO UPDATE SET
         demand = EXCLUDED.demand,
         reqs = EXCLUDED.reqs`,
      [phaseId, p.id, kind, f.demand || "", JSON.stringify(f.reqs || {})]
    );

    const q = f.questionnaire || {};
    await client.query(
      `INSERT INTO questionnaire_responses (phase_id, status, answers, custom_qs, shifts_breakdown, sent_at, answered_at)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6, $7)
       ON CONFLICT (phase_id) DO UPDATE SET
         status = EXCLUDED.status,
         answers = EXCLUDED.answers,
         custom_qs = EXCLUDED.custom_qs,
         shifts_breakdown = EXCLUDED.shifts_breakdown,
         sent_at = COALESCE(EXCLUDED.sent_at, questionnaire_responses.sent_at),
         answered_at = COALESCE(EXCLUDED.answered_at, questionnaire_responses.answered_at)`,
      [
        phaseId,
        q.status || "pendente",
        JSON.stringify(q.answers || {}),
        JSON.stringify(q.custom || []),
        JSON.stringify(q.shiftsBreakdown || {}),
        q.sentAt || null,
        q.answeredAt || null,
      ]
    );

    if (q._recordSource) {
      const verRes = await client.query(
        `SELECT COALESCE(MAX(version), 0) + 1 AS next_ver FROM questionnaire_versions WHERE phase_id = $1`,
        [phaseId]
      );
      await client.query(
        `INSERT INTO questionnaire_versions (id, phase_id, version, source, answers, custom_qs, shifts_breakdown)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb)`,
        [
          crypto.randomUUID().slice(0, 12),
          phaseId,
          verRes.rows[0].next_ver,
          q._recordSource,
          JSON.stringify(q.answers || {}),
          JSON.stringify(q.custom || []),
          JSON.stringify(q.shiftsBreakdown || {}),
        ]
      );
    }

    await client.query(`DELETE FROM phase_components WHERE phase_id = $1`, [phaseId]);
    for (let i = 0; i < (f.components || []).length; i++) {
      const c = f.components[i];
      await client.query(
        `INSERT INTO phase_components (id, phase_id, category, name, qty, area, supplier, description, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [c.id, phaseId, c.category || "", c.name || "", Math.max(1, parseInt(c.qty) || 1), c.area || "", c.supplier || "", c.desc || "", i]
      );
    }

    await client.query(`DELETE FROM read_points WHERE phase_id = $1`, [phaseId]);
    for (let i = 0; i < (f.readPoints || []).length; i++) {
      const r = f.readPoints[i];
      await client.query(
        `INSERT INTO read_points (id, phase_id, name, environment, flow, direction, infra, note, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)`,
        [r.id, phaseId, r.name || "", r.env || "", r.flow || "", r.dir || "Entrada e saída", JSON.stringify(r.infra || []), r.note || "", i]
      );
    }

    if (f.demo) {
      await client.query(
        `INSERT INTO demos (phase_id, status, date, site, objective, result, steps)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
         ON CONFLICT (phase_id) DO UPDATE SET
           status = EXCLUDED.status,
           date = EXCLUDED.date,
           site = EXCLUDED.site,
           objective = EXCLUDED.objective,
           result = EXCLUDED.result,
           steps = EXCLUDED.steps`,
        [phaseId, f.demo.status || "planejada", f.demo.date || "", f.demo.site || "", f.demo.objective || "", f.demo.result || "", JSON.stringify(f.demo.steps || [])]
      );
    } else {
      await client.query(`DELETE FROM demos WHERE phase_id = $1`, [phaseId]);
    }

    await client.query(`DELETE FROM attachments WHERE phase_id = $1`, [phaseId]);
    for (const img of f.images || []) {
      await client.query(
        `INSERT INTO attachments (id, phase_id, kind, name, mime, size_bytes, data_url)
         VALUES ($1, $2, 'image', $3, '', 0, $4)`,
        [img.id, phaseId, img.name || "imagem", img.data || ""]
      );
    }
    for (const doc of f.files || []) {
      await client.query(
        `INSERT INTO attachments (id, phase_id, kind, name, mime, size_bytes, data_url, created_at)
         VALUES ($1, $2, 'file', $3, $4, $5, $6, $7)`,
        [doc.id, phaseId, doc.name || "arquivo", doc.mime || "", doc.size || 0, doc.data || "", doc.at || new Date().toISOString()]
      );
    }

    await client.query(`DELETE FROM comments WHERE phase_id = $1`, [phaseId]);
    for (const c of f.comments || []) {
      await client.query(
        `INSERT INTO comments (id, phase_id, author, text, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [c.id, phaseId, c.author || "Anônimo", c.text || "", c.at || new Date().toISOString()]
      );
    }
  }
}

export default async (req) => {
  try {
    if (req.method === "GET") {
      const projects = await listProjects();
      return Response.json({ projects });
    }

    if (req.method === "POST") {
      const body = await req.json();
      const list = Array.isArray(body.projects) ? body.projects : body.project ? [body.project] : [];
      if (!list.length) return Response.json({ error: "Nenhum projeto enviado" }, { status: 400 });

      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        for (const p of list) {
          await upsertProject(client, p);
        }
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
      return Response.json({ ok: true });
    }

    if (req.method === "DELETE") {
      const url = new URL(req.url);
      const id = url.searchParams.get("id");
      if (!id) return Response.json({ error: "ID ausente" }, { status: 400 });
      await db.sql`DELETE FROM projects WHERE id = ${id}`;
      return Response.json({ ok: true });
    }

    return new Response("Method not allowed", { status: 405 });
  } catch (err) {
    console.error("API /api/projects error:", err);
    return Response.json({ error: err.message || "Erro interno" }, { status: 500 });
  }
};

export const config = { path: "/api/projects" };
