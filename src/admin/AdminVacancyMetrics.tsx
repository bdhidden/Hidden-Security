import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { UseTheme } from "../contexts/ThemeContext";
import "./adminVacancyMetrics.css";

// ─── Types ────────────────────────────────────────────────────────────────────
type StatusKey = "pending" | "cv_read" | "filter_1" | "filter_2" | "filter_3" | "contact" | "hired" | "rejected";
type VacancyState = "active" | "paused" | "closed" | "expired";
type View = "active" | "inactive";

interface VacancyMetric {
  id:              string;
  title:           string;
  companyName:     string | null;
  hideCompanyName: boolean;
  state:           VacancyState;
  modality:        string;
  experienceLevel: string;
  createdAt:       string | null;
  closesAt:        string | null;
  total:           number;
  counts:          Record<StatusKey, number>;
}

interface ApplicantRow {
  userId:    string;
  name:      string;
  email:     string;
  status:    StatusKey;
  appliedAt: string | null;
}

// ─── Constantes ───────────────────────────────────────────────────────────────
// Mismos nombres y colores que PostuladosTab (panel de la empresa)
const STATUSES: { key: StatusKey; label: string; color: string }[] = [
  { key: "pending",  label: "Pendiente",        color: "#94a3b8" },
  { key: "cv_read",  label: "CV leído",         color: "#38bdf8" },
  { key: "filter_1", label: "Filtro 1",         color: "#a78bfa" },
  { key: "filter_2", label: "Filtro 2",         color: "#818cf8" },
  { key: "filter_3", label: "Filtro 3",         color: "#6366f1" },
  { key: "contact",  label: "Te contactaremos", color: "#22c55e" },
  { key: "hired",    label: "Contratado",       color: "#eab308" },
  { key: "rejected", label: "No seleccionado",  color: "#f43f5e" },
];
const STATUS_BY_KEY = Object.fromEntries(STATUSES.map((s) => [s.key, s])) as Record<StatusKey, typeof STATUSES[number]>;

const STATE_LABELS: Record<VacancyState, string> = {
  active:  "Activa",
  paused:  "Pausada",
  closed:  "Cerrada",
  expired: "Vencida",
};

const VIEW_KEY            = "hs_admin_vacancies_view";
const VACANCIES_PER_PAGE  = 10;
const APPLICANTS_PER_PAGE = 10;

// ─── Helpers ──────────────────────────────────────────────────────────────────
const readView = (): View => {
  try { return localStorage.getItem(VIEW_KEY) === "inactive" ? "inactive" : "active"; } catch { return "active"; }
};

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const pct = (n: number, total: number) => {
  if (!total || !n) return "0%";
  const value = (n / total) * 100;
  return value < 1 ? "<1%" : `${Math.round(value)}%`;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Para buscar sin importar mayúsculas ni tildes
const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// ─── Barra con la distribución de estados ─────────────────────────────────────
function DistributionBar({ counts, total, highlight }: {
  counts: Record<StatusKey, number>;
  total: number;
  highlight: StatusKey | null;
}) {
  if (total === 0) return <span className="avm-bar avm-bar--empty" aria-hidden="true" />;
  return (
    <span className="avm-bar" aria-hidden="true">
      {STATUSES.filter((s) => counts[s.key] > 0).map((s) => (
        <span
          key={s.key}
          className={highlight && highlight !== s.key ? "is-dim" : undefined}
          style={{ flexGrow: counts[s.key], background: s.color }}
        />
      ))}
    </span>
  );
}

// ─── Detalle de una publicación: métricas por estado + postulados ─────────────
function VacancyDetail({ vacancy, initialStatus }: { vacancy: VacancyMetric; initialStatus: StatusKey | null }) {
  const [applicants, setApplicants] = useState<ApplicantRow[] | null>(null);
  const [error,      setError]      = useState(false);
  const [attempt,    setAttempt]    = useState(0);
  const [status,     setStatus]     = useState<StatusKey | null>(initialStatus);
  const [visible,    setVisible]    = useState(APPLICANTS_PER_PAGE);

  // Si cambia el filtro general, el detalle abierto lo acompaña
  useEffect(() => { setStatus(initialStatus); setVisible(APPLICANTS_PER_PAGE); }, [initialStatus]);

  useEffect(() => {
    if (vacancy.total === 0) return;
    const ctrl = new AbortController();
    setError(false);
    axios
      .get(`${import.meta.env.VITE_API_URL}/admin/vacancies/${vacancy.id}/applicants`, {
        withCredentials: true,
        signal: ctrl.signal,
      })
      .then(({ data }) => setApplicants(Array.isArray(data?.data) ? data.data : []))
      .catch((err) => { if (!axios.isCancel(err)) setError(true); });
    return () => ctrl.abort();
  }, [vacancy.id, vacancy.total, attempt]);

  if (vacancy.total === 0) {
    return <div className="avm-detail"><p className="avm-note">Todavía nadie se postuló a esta publicación.</p></div>;
  }

  const filtered = (applicants ?? []).filter((a) => !status || a.status === status);
  const shown    = filtered.slice(0, visible);

  return (
    <div className="avm-detail">
      <div className="avm-stats" role="group" aria-label="Filtrar postulados de esta publicación por estado">
        {STATUSES.map((s) => {
          const n = vacancy.counts[s.key];
          return (
            <button
              key={s.key}
              type="button"
              className={`avm-stat${status === s.key ? " is-active" : ""}`}
              style={{ "--avm-status": s.color } as React.CSSProperties}
              disabled={n === 0}
              aria-pressed={status === s.key}
              onClick={() => { setStatus(status === s.key ? null : s.key); setVisible(APPLICANTS_PER_PAGE); }}
            >
              <span className="avm-stat-label"><span className="avm-dot" aria-hidden="true" />{s.label}</span>
              <span className="avm-stat-value">{n}<small>{pct(n, vacancy.total)}</small></span>
            </button>
          );
        })}
      </div>

      <div className="avm-people-head">
        <h4>{status ? STATUS_BY_KEY[status].label : "Todos los postulados"}</h4>
        {status && (
          <button type="button" className="avm-link" onClick={() => { setStatus(null); setVisible(APPLICANTS_PER_PAGE); }}>
            Ver todos
          </button>
        )}
      </div>

      {error ? (
        <div className="avm-note avm-note--error" role="alert">
          No se pudieron cargar los postulados.
          <button type="button" className="avm-link" onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
        </div>
      ) : !applicants ? (
        <p className="avm-note" role="status">Cargando postulados…</p>
      ) : shown.length === 0 ? (
        <p className="avm-note">No hay postulados en este estado.</p>
      ) : (
        <>
          <ul className="avm-people">
            {shown.map((a) => {
              const info = STATUS_BY_KEY[a.status] ?? STATUS_BY_KEY.pending;
              return (
                <li key={a.userId} className="avm-person" style={{ "--avm-status": info.color } as React.CSSProperties}>
                  <span className="avm-person-id">
                    <strong>{a.name || a.email || a.userId}</strong>
                    {a.name && a.email && <span>{a.email}</span>}
                  </span>
                  <span className="avm-person-date">Se postuló el {fmtDate(a.appliedAt)}</span>
                  <span className="avm-person-status"><span className="avm-dot" aria-hidden="true" />{info.label}</span>
                </li>
              );
            })}
          </ul>
          {filtered.length > visible && (
            <button type="button" className="avm-btn" onClick={() => setVisible((v) => v + APPLICANTS_PER_PAGE)}>
              Ver más ({filtered.length - visible} restantes)
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ─── Tab: Vacantes (métricas para el admin) ───────────────────────────────────
export default function AdminVacancyMetrics() {
  const { theme } = UseTheme();

  const [vacancies, setVacancies] = useState<VacancyMetric[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(false);

  const [view,     setView]     = useState<View>(readView);
  const [status,   setStatus]   = useState<StatusKey | null>(null);
  const [search,   setSearch]   = useState("");
  const [page,     setPage]     = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    setLoading(true);
    setError(false);
    axios
      .get(`${import.meta.env.VITE_API_URL}/admin/vacancies/metrics`, { withCredentials: true, signal })
      .then(({ data }) => { setVacancies(Array.isArray(data?.data) ? data.data : []); setLoading(false); })
      .catch((err) => {
        if (axios.isCancel(err)) return;
        setError(true);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  const resetList = () => { setPage(0); setExpanded(null); };

  const changeView = (next: View) => {
    setView(next);
    resetList();
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* modo privado */ }
  };

  const activeCount   = vacancies.filter((v) => v.state === "active").length;
  const inactiveCount = vacancies.length - activeCount;

  // Publicaciones de la solapa + búsqueda: sobre esto se calculan las métricas
  const scoped = useMemo(() => {
    const q = normalize(search.trim());
    return vacancies.filter((v) =>
      (v.state === "active") === (view === "active") &&
      (!q || normalize(v.title).includes(q) || normalize(v.companyName ?? "").includes(q))
    );
  }, [vacancies, view, search]);

  const totals = useMemo(() => {
    const counts = Object.fromEntries(STATUSES.map((s) => [s.key, 0])) as Record<StatusKey, number>;
    let applicants = 0;
    scoped.forEach((v) => {
      applicants += v.total;
      STATUSES.forEach((s) => { counts[s.key] += v.counts[s.key] ?? 0; });
    });
    return { counts, applicants, withHired: scoped.filter((v) => v.counts.hired > 0).length };
  }, [scoped]);

  // Con un estado elegido: solo las que tienen postulados ahí, de mayor a menor
  const list = useMemo(
    () => status
      ? scoped.filter((v) => v.counts[status] > 0).sort((a, b) => b.counts[status] - a.counts[status])
      : scoped,
    [scoped, status]
  );

  const totalPages = Math.max(1, Math.ceil(list.length / VACANCIES_PER_PAGE));
  const pageItems  = list.slice(page * VACANCIES_PER_PAGE, (page + 1) * VACANCIES_PER_PAGE);
  const rootClass  = `avm${theme === "light" ? " light" : ""}`;

  if (loading) return <div className={rootClass}><p className="avm-state" role="status">Cargando publicaciones…</p></div>;

  if (error) return (
    <div className={rootClass}>
      <div className="avm-state" role="alert">
        <p>No se pudieron cargar las métricas de vacantes.</p>
        <button type="button" className="avm-btn" onClick={() => load()}>Reintentar</button>
      </div>
    </div>
  );

  return (
    <div className={rootClass}>

      {/* ── Solapas ── */}
      <div className="avm-views" role="group" aria-label="Publicaciones">
        <button type="button" className={`avm-view${view === "active" ? " is-active" : ""}`} aria-pressed={view === "active"} onClick={() => changeView("active")}>
          Activas <b>{activeCount}</b>
        </button>
        <button type="button" className={`avm-view${view === "inactive" ? " is-active" : ""}`} aria-pressed={view === "inactive"} onClick={() => changeView("inactive")}>
          No activas <b>{inactiveCount}</b>
        </button>
      </div>

      {/* ── Resumen ── */}
      <dl className="avm-kpis">
        <div><dt>Publicaciones</dt><dd>{scoped.length}</dd></div>
        <div><dt>Postulaciones</dt><dd>{totals.applicants}</dd></div>
        <div className="avm-kpi--hired"><dt>Contratados</dt><dd>{totals.counts.hired}<small>{pct(totals.counts.hired, totals.applicants)} de las postulaciones</small></dd></div>
        <div><dt>Con contratados</dt><dd>{totals.withHired}<small>de {plural(scoped.length, "publicación", "publicaciones")}</small></dd></div>
      </dl>

      {/* ── Filtros ── */}
      <div className="avm-filters">
        <input
          type="search"
          className="avm-search"
          placeholder="Buscar por puesto o empresa"
          aria-label="Buscar publicaciones por puesto o empresa"
          value={search}
          onChange={(e) => { setSearch(e.target.value); resetList(); }}
        />
        <div className="avm-pills" role="group" aria-label="Filtrar por estado de los postulados">
          <button type="button" className={`avm-pill${status === null ? " is-active" : ""}`} aria-pressed={status === null} onClick={() => { setStatus(null); resetList(); }}>
            Todos <b>{totals.applicants}</b>
          </button>
          {STATUSES.map((s) => (
            <button
              key={s.key}
              type="button"
              className={`avm-pill${status === s.key ? " is-active" : ""}`}
              style={{ "--avm-status": s.color } as React.CSSProperties}
              aria-pressed={status === s.key}
              onClick={() => { setStatus(status === s.key ? null : s.key); resetList(); }}
            >
              <span className="avm-dot" aria-hidden="true" />{s.label} <b>{totals.counts[s.key]}</b>
            </button>
          ))}
        </div>
      </div>

      {/* ── Publicaciones ── */}
      {list.length === 0 ? (
        <div className="avm-state">
          <p>
            {search || status
              ? "Ninguna publicación coincide con los filtros."
              : view === "active" ? "No hay publicaciones activas." : "No hay publicaciones pausadas, cerradas ni vencidas."}
          </p>
          {(search || status) && (
            <button type="button" className="avm-btn" onClick={() => { setSearch(""); setStatus(null); resetList(); }}>Limpiar filtros</button>
          )}
        </div>
      ) : (
        <ul className="avm-list">
          {pageItems.map((v) => {
            const isOpen   = expanded === v.id;
            const main     = STATUS_BY_KEY[status ?? "hired"];
            const mainN    = v.counts[main.key];
            const detailId = `avm-detail-${v.id}`;
            return (
              <li key={v.id} className={`avm-item${isOpen ? " is-open" : ""}`}>
                <button type="button" className="avm-head" aria-expanded={isOpen} aria-controls={detailId} onClick={() => setExpanded(isOpen ? null : v.id)}>
                  <span className="avm-info">
                    <span className="avm-title">{v.title}</span>
                    <span className="avm-meta">
                      <span className="avm-company">{v.companyName || "Empresa sin nombre"}</span>
                      {v.hideCompanyName && <span className="avm-tag">Publicada como anónima</span>}
                      {v.state !== "active" && <span className={`avm-tag avm-tag--${v.state}`}>{STATE_LABELS[v.state]}</span>}
                    </span>
                    <span className="avm-meta">
                      <span>{v.experienceLevel} · {v.modality}</span>
                      <span>Publicada el {fmtDate(v.createdAt)}</span>
                      {v.closesAt && <span>Cierre: {fmtDate(v.closesAt)}</span>}
                    </span>
                  </span>

                  <span className="avm-numbers">
                    <span className="avm-number"><b>{v.total}</b>{v.total === 1 ? "postulado" : "postulados"}</span>
                    <span className={`avm-number${mainN > 0 ? " has-value" : ""}`} style={{ "--avm-status": main.color } as React.CSSProperties}>
                      <b>{mainN}</b><span className="avm-number-label"><span className="avm-dot" aria-hidden="true" />{main.label}</span>
                    </span>
                  </span>

                  <span className="avm-chevron" aria-hidden="true" />
                  <DistributionBar counts={v.counts} total={v.total} highlight={status} />
                </button>

                <div id={detailId} hidden={!isOpen}>
                  {isOpen && <VacancyDetail vacancy={v} initialStatus={status} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <div className="avm-pager">
          <button type="button" className="avm-btn" disabled={page === 0} onClick={() => { setPage(page - 1); setExpanded(null); }}>Anterior</button>
          <span>{page + 1} de {totalPages}</span>
          <button type="button" className="avm-btn" disabled={page >= totalPages - 1} onClick={() => { setPage(page + 1); setExpanded(null); }}>Siguiente</button>
        </div>
      )}
    </div>
  );
}