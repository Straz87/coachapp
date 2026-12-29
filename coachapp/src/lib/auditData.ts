// Storico delle operazioni commerciali (business_audit, migrazioni 033 + 036). SOLA LETTURA, RLS: il trainer vede solo le proprie righe.
// La scrittura e' dei trigger del database (security definer): il codice non scrive mai nell'audit, quindi non si puo' "dimenticare" di farlo.
type Db = { from: (t: string) => any };
const isMissingTable = (e: any) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message || ""));

export interface AuditEntry { id: number; table: string; rowId: string; action: "insert" | "update" | "delete"; at: string; by: string | null; changed: string[]; summary: string }

const TABLE_LABEL: Record<string, string> = { service_packages: "Pacchetto", payments: "Pagamento", package_lessons: "Lezione", appointments: "Appuntamento" };
const ACTION_LABEL = { insert: "creato", update: "modificato", delete: "eliminato" } as const;
const IGNORED = new Set(["updated_at", "created_at"]);

// Campi cambiati tra vecchia e nuova riga (solo per gli update). Puro.
export function changedFields(oldRow: Record<string, unknown> | null, newRow: Record<string, unknown> | null): string[] {
  if (!oldRow || !newRow) return [];
  return Object.keys(newRow).filter((k) => !IGNORED.has(k) && JSON.stringify(oldRow[k]) !== JSON.stringify(newRow[k])).sort();
}

export function describeAudit(r: { id: number; table_name: string; row_id: string; action: string; old_row: any; new_row: any; changed_at: string; changed_by: string | null }): AuditEntry {
  const action = (r.action === "insert" || r.action === "delete" ? r.action : "update") as AuditEntry["action"];
  const changed = action === "update" ? changedFields(r.old_row, r.new_row) : [];
  const label = TABLE_LABEL[r.table_name] || r.table_name;
  return { id: r.id, table: r.table_name, rowId: r.row_id, action, at: r.changed_at, by: r.changed_by, changed, summary: `${label} ${ACTION_LABEL[action]}${changed.length ? `: ${changed.join(", ")}` : ""}` };
}

export async function loadAudit(db: Db, trainerId: string, opts: { limit?: number; table?: string; rowId?: string } = {}): Promise<{ available: boolean; entries: AuditEntry[] }> {
  let q = db.from("business_audit").select("id, table_name, row_id, action, old_row, new_row, changed_at, changed_by").eq("trainer_id", trainerId).order("changed_at", { ascending: false }).limit(Math.min(Math.max(opts.limit ?? 50, 1), 200));
  if (opts.table) q = q.eq("table_name", opts.table);
  if (opts.rowId) q = q.eq("row_id", opts.rowId);
  const r = await q;
  if (r.error) return { available: false, entries: [] };
  return { available: true, entries: ((r.data || []) as any[]).map(describeAudit) };
}
