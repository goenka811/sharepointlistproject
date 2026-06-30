import { useState, useEffect, useCallback, useRef } from 'react';
import { CustomerServiceFAQsService } from './generated/services/CustomerServiceFAQsService';
import type { CustomerServiceFAQsRead } from './generated/models/CustomerServiceFAQsModel';
import type { CustomerServiceFAQsWrite } from './generated/models/CustomerServiceFAQsModel';
import './App.css';

// ── Constants ──────────────────────────────────────────────────────────────

const PAGE_SIZE = 10;

// ── Types ──────────────────────────────────────────────────────────────────
// some comment
type SortDir = 'asc' | 'desc' | '';

interface SortState  { field: string; dir: SortDir; }
interface FilterState { title: string; category: string; keywords: string; dateFrom: string; dateTo: string; }
interface FormState  {
  Title: string; Answer: string; Category: string;
  Product_x002f_Service: string; Keywords: string;
  Status: string; LastUpdated: string;
}
interface Toast { id: number; type: 'success' | 'error'; message: string; }
type SelectOption = { id: number; label: string };

const EMPTY_SORT:    SortState    = { field: '', dir: '' };
const EMPTY_FILTERS: FilterState  = { title: '', category: '', keywords: '', dateFrom: '', dateTo: '' };
const EMPTY_FORM:    FormState    = { Title: '', Answer: '', Category: '', Product_x002f_Service: '', Keywords: '', Status: '', LastUpdated: '' };

// ── OData helpers ──────────────────────────────────────────────────────────

function esc(v: string): string { return v.replace(/'/g, "''"); }

function buildFilter(f: FilterState): string | undefined {
  const parts: string[] = [];
  if (f.title.trim())    parts.push(`substringof('${esc(f.title.trim())}',Title)`);
  if (f.category)        parts.push(`Category eq '${esc(f.category)}'`);
  if (f.keywords.trim()) parts.push(`substringof('${esc(f.keywords.trim())}',Keywords)`);
  if (f.dateFrom)        parts.push(`LastUpdated ge datetime'${f.dateFrom}T00:00:00'`);
  if (f.dateTo)          parts.push(`LastUpdated le datetime'${f.dateTo}T23:59:59'`);
  return parts.length ? parts.join(' and ') : undefined;
}

function buildOrderBy(s: SortState): string[] | undefined {
  return s.field && s.dir ? [`${s.field} ${s.dir}`] : undefined;
}

function hasActiveFilters(f: FilterState): boolean {
  return Object.values(f).some(v => v !== '');
}

function parseOptions(data: unknown): SelectOption[] {
  const arr = (data as { value?: unknown[] })?.value ?? (Array.isArray(data) ? data : []);
  if (!Array.isArray(arr)) return [];
  return (arr as any[])
    .filter(o => o && typeof o.Id === 'number' && typeof o.Value === 'string')
    .map(o => ({ id: o.Id as number, label: o.Value as string }));
}

// ── Column definitions ─────────────────────────────────────────────────────

const COLUMNS: { key: string; label: string; minWidth: string; sortable?: boolean }[] = [
  { key: 'ID',                    label: 'ID',                minWidth: '56px',  sortable: true },
  { key: 'Title',                 label: 'Title',             minWidth: '160px' },
  { key: 'Answer',                label: 'Answer',            minWidth: '240px' },
  { key: 'Category',              label: 'Category',          minWidth: '120px' },
  { key: 'Product_x002f_Service', label: 'Product / Service', minWidth: '140px' },
  { key: 'Keywords',              label: 'Keywords',          minWidth: '150px' },
  { key: 'Status',                label: 'Status',            minWidth: '100px' },
  { key: 'LastUpdated',           label: 'Last Updated',      minWidth: '120px' },
];

// ── Misc helpers ───────────────────────────────────────────────────────────

function formatDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function toDateInputValue(dateStr?: string): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

// ── Sub-components ─────────────────────────────────────────────────────────

function SortIcon({ field, sort }: { field: string; sort: SortState }) {
  const isAsc  = sort.field === field && sort.dir === 'asc';
  const isDesc = sort.field === field && sort.dir === 'desc';
  const active = isAsc || isDesc;
  return (
    <svg className={`sort-icon${active ? ' sort-active' : ''}`}
      width="14" height="14" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true">
      {isAsc  ? <polyline points="6 15 12 9 18 15" />
      : isDesc ? <polyline points="6 9 12 15 18 9" />
      : <><polyline points="6 10 12 4 18 10" /><polyline points="6 14 12 20 18 14" /></>}
    </svg>
  );
}

function StatusBadge({ value }: { value?: string }) {
  if (!value) return <span className="badge badge-neutral">—</span>;
  const v = value.toLowerCase();
  const cls =
    v.includes('active') || v.includes('published') || v.includes('live') ? 'badge-success'
    : v.includes('draft') || v.includes('pending')  || v.includes('review') ? 'badge-warning'
    : v.includes('archiv') || v.includes('inactive') || v.includes('retired') ? 'badge-error'
    : 'badge-neutral';
  return <span className={`badge ${cls}`}>{value}</span>;
}

const SKELETON_WIDTHS: Record<string, string> = {
  ID: '28px', Title: '70%', Answer: '85%', Category: '60%',
  Product_x002f_Service: '65%', Keywords: '75%', Status: '55px', LastUpdated: '88px',
};

function SkeletonRow() {
  return (
    <tr className="skeleton-row" aria-hidden="true">
      {COLUMNS.map(col => (
        <td key={col.key}>
          <span className="skeleton-cell" style={{ width: SKELETON_WIDTHS[col.key] ?? '70%' }} />
        </td>
      ))}
    </tr>
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="error-state" role="alert">
      <div className="error-icon">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <circle cx="12" cy="16" r="0.5" fill="currentColor" />
        </svg>
      </div>
      <h3 className="error-title">Unable to load FAQs</h3>
      <p className="error-body">There was a problem fetching data from SharePoint. Check your connection and try again.</p>
      <button className="btn-retry" onClick={onRetry}>Try again</button>
    </div>
  );
}

function ChevronLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

// ── SlideOverPanel ─────────────────────────────────────────────────────────

interface SlideOverProps {
  open: boolean; mode: 'create' | 'edit';
  form: FormState; saving: boolean;
  errors: Partial<Record<keyof FormState, string>>;
  categoryOptions: SelectOption[]; productServiceOptions: SelectOption[]; statusOptions: SelectOption[];
  onClose: () => void; onChange: (key: keyof FormState, value: string) => void;
  onSave: () => void; onDeleteClick: () => void;
}

function SlideOverPanel({
  open, mode, form, saving, errors,
  categoryOptions, productServiceOptions, statusOptions,
  onClose, onChange, onSave, onDeleteClick,
}: SlideOverProps) {
  return (
    <>
      {open && <div className="panel-backdrop" onClick={onClose} aria-hidden="true" />}
      <div
        className={`slide-over${open ? ' open' : ''}`}
        role="dialog" aria-modal="true"
        aria-label={mode === 'create' ? 'New Q&A Item' : 'Edit Q&A Item'}
      >
        <div className="panel-header">
          <h2 className="panel-title">{mode === 'create' ? 'New Q&A Item' : 'Edit Q&A Item'}</h2>
          <button className="panel-close" onClick={onClose} aria-label="Close panel">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <div className="panel-body">
          <div className="form-field">
            <label className="form-label form-label-required">Title</label>
            <input
              className={`form-input${errors.Title ? ' invalid' : ''}`}
              type="text" placeholder="Enter question title…"
              value={form.Title} onChange={e => onChange('Title', e.target.value)}
            />
            {errors.Title && <span className="form-error">{errors.Title}</span>}
          </div>

          <div className="form-field">
            <label className="form-label">Answer</label>
            <textarea
              className="form-textarea" rows={5} placeholder="Enter the answer…"
              value={form.Answer} onChange={e => onChange('Answer', e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">Category</label>
            <select className="form-select" value={form.Category} onChange={e => onChange('Category', e.target.value)}>
              <option value="">— Select category —</option>
              {categoryOptions.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
            </select>
          </div>

          <div className="form-field">
            <label className="form-label">Product / Service</label>
            <select className="form-select" value={form.Product_x002f_Service} onChange={e => onChange('Product_x002f_Service', e.target.value)}>
              <option value="">— Select product / service —</option>
              {productServiceOptions.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
            </select>
          </div>

          <div className="form-field">
            <label className="form-label">Keywords</label>
            <textarea
              className="form-textarea" rows={2} placeholder="Comma-separated keywords…"
              value={form.Keywords} onChange={e => onChange('Keywords', e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">Status</label>
            <select className="form-select" value={form.Status} onChange={e => onChange('Status', e.target.value)}>
              <option value="">— Select status —</option>
              {statusOptions.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
            </select>
          </div>

          <div className="form-field">
            <label className="form-label">Last Updated</label>
            <input
              className="form-input" type="date"
              value={form.LastUpdated} onChange={e => onChange('LastUpdated', e.target.value)}
            />
          </div>
        </div>

        <div className="panel-footer">
          {mode === 'edit' && (
            <button className="btn-danger" onClick={onDeleteClick}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6"/>
                <path d="M19 6l-1 14H6L5 6"/>
                <path d="M10 11v6M14 11v6"/>
                <path d="M9 6V4h6v2"/>
              </svg>
              Delete
            </button>
          )}
          <div className="panel-footer-actions">
            <button className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
            <button className="btn-primary" onClick={onSave} disabled={saving}>
              {saving ? 'Saving…' : mode === 'create' ? 'Create' : 'Save changes'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ── ConfirmDialog ──────────────────────────────────────────────────────────

function ConfirmDialog({ title, onCancel, onConfirm, deleting }: {
  title: string; onCancel: () => void; onConfirm: () => void; deleting: boolean;
}) {
  return (
    <div className="dialog-backdrop" onClick={deleting ? undefined : onCancel}>
      <div className="dialog" onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true">
        <div className="dialog-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
        </div>
        <h3 className="dialog-title">Delete FAQ Item</h3>
        <p className="dialog-body">
          Are you sure you want to delete <strong>"{title}"</strong>? This action cannot be undone.
        </p>
        <div className="dialog-actions">
          <button className="btn-secondary" onClick={onCancel} disabled={deleting}>Cancel</button>
          <button className="btn-danger" onClick={onConfirm} disabled={deleting}>
            {deleting ? 'Deleting…' : 'Yes, delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── ToastContainer ─────────────────────────────────────────────────────────

function ToastContainer({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container" aria-live="polite" aria-atomic="false">
      {toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          <span className={`toast-icon-wrap toast-icon-${t.type}`}>
            {t.type === 'success'
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="16" r="0.5" fill="currentColor"/></svg>
            }
          </span>
          <span className="toast-message">{t.message}</span>
          <button className="toast-dismiss" onClick={() => onDismiss(t.id)} aria-label="Dismiss">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}

// ── App ────────────────────────────────────────────────────────────────────

function App() {
  // Data
  const [allRecords, setAllRecords] = useState<CustomerServiceFAQsRead[]>([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState(false);
  const [page, setPage]             = useState(1);
  const [sort, setSort]             = useState<SortState>(EMPTY_SORT);
  const [filters, setFilters]       = useState<FilterState>(EMPTY_FILTERS);

  // Dropdown options
  const [categoryOptions,       setCategoryOptions]       = useState<SelectOption[]>([]);
  const [productServiceOptions, setProductServiceOptions] = useState<SelectOption[]>([]);
  const [statusOptions,         setStatusOptions]         = useState<SelectOption[]>([]);

  // Panel / form
  const [panelOpen,  setPanelOpen]  = useState(false);
  const [panelMode,  setPanelMode]  = useState<'create' | 'edit'>('create');
  const [editRecord, setEditRecord] = useState<CustomerServiceFAQsRead | null>(null);
  const [form,       setForm]       = useState<FormState>(EMPTY_FORM);
  const [formSaving, setFormSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof FormState, string>>>({});

  // Delete confirm
  const [confirmTarget, setConfirmTarget] = useState<CustomerServiceFAQsRead | null>(null);
  const [deleting,      setDeleting]      = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<Toast[]>([]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Derived
  const totalPages    = Math.max(1, Math.ceil(allRecords.length / PAGE_SIZE));
  const records       = allRecords.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const hasNextPage   = page < totalPages;
  const filtersActive = hasActiveFilters(filters);
  const firstItem     = allRecords.length > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const lastItem      = (page - 1) * PAGE_SIZE + records.length;

  // ── Fetch ──────────────────────────────────────────────────────────────
  const loadData = useCallback(async (s: SortState, f: FilterState) => {
    setLoading(true); setError(false);
    try {
      const filter  = buildFilter(f);
      const orderBy = buildOrderBy(s);
      const result  = await CustomerServiceFAQsService.getAll({
        ...(filter  ? { filter }  : {}),
        ...(orderBy ? { orderBy } : {}),
      });
      if (result.data) { setAllRecords(result.data); setPage(1); }
      else { setError(true); }
    } catch { setError(true); }
    finally  { setLoading(false); }
  }, []);

  useEffect(() => {
    loadData(EMPTY_SORT, EMPTY_FILTERS);
    CustomerServiceFAQsService.getReferencedEntity('', 'Category')
      .then(r => setCategoryOptions(parseOptions(r.data))).catch(() => {});
    CustomerServiceFAQsService.getReferencedEntity('', 'Product_x002f_Service')
      .then(r => setProductServiceOptions(parseOptions(r.data))).catch(() => {});
    CustomerServiceFAQsService.getReferencedEntity('', 'Status')
      .then(r => setStatusOptions(parseOptions(r.data))).catch(() => {});
  }, [loadData]);

  // ── Toasts ─────────────────────────────────────────────────────────────
  const addToast = useCallback((type: Toast['type'], message: string) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000);
  }, []);

  const dismissToast = (id: number) => setToasts(prev => prev.filter(t => t.id !== id));

  // ── Panel ──────────────────────────────────────────────────────────────
  const openCreate = () => {
    setForm(EMPTY_FORM); setFormErrors({});
    setPanelMode('create'); setEditRecord(null); setPanelOpen(true);
  };

  const openEdit = (record: CustomerServiceFAQsRead) => {
    setForm({
      Title:                 record.Title ?? '',
      Answer:                record.Answer ?? '',
      Category:              record.Category?.Value ?? '',
      Product_x002f_Service: record.Product_x002f_Service?.Value ?? '',
      Keywords:              record.Keywords ?? '',
      Status:                record.Status?.Value ?? '',
      LastUpdated:           toDateInputValue(record.LastUpdated),
    });
    setFormErrors({}); setPanelMode('edit'); setEditRecord(record); setPanelOpen(true);
  };

  const closePanel = () => { setPanelOpen(false); setEditRecord(null); setFormErrors({}); };

  const handleFormChange = (key: keyof FormState, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
    if (formErrors[key]) setFormErrors(prev => ({ ...prev, [key]: undefined }));
  };

  // ── Save ───────────────────────────────────────────────────────────────
  const handleSave = async () => {
    const errs: Partial<Record<keyof FormState, string>> = {};
    if (!form.Title.trim()) errs.Title = 'Title is required.';
    if (Object.keys(errs).length) { setFormErrors(errs); return; }

    setFormSaving(true);
    try {
      const payload: Omit<CustomerServiceFAQsWrite, 'ID'> = {
        Title: form.Title.trim(),
        ...(form.Answer                ? { Answer: form.Answer }                                : {}),
        ...(form.Category              ? { Category: form.Category }                            : {}),
        ...(form.Product_x002f_Service ? { Product_x002f_Service: form.Product_x002f_Service } : {}),
        ...(form.Keywords              ? { Keywords: form.Keywords }                            : {}),
        ...(form.Status                ? { Status: form.Status }                                : {}),
        ...(form.LastUpdated           ? { LastUpdated: `${form.LastUpdated}T00:00:00Z` }       : {}),
      };

      if (panelMode === 'create') {
        await CustomerServiceFAQsService.create(payload);
        addToast('success', 'FAQ item created successfully.');
      } else {
        await CustomerServiceFAQsService.update(String(editRecord!.ID), payload);
        addToast('success', 'FAQ item updated successfully.');
      }
      closePanel();
      await loadData(sort, filters);
    } catch {
      addToast('error', panelMode === 'create'
        ? 'Failed to create the FAQ item. Please try again.'
        : 'Failed to update the FAQ item. Please try again.');
    } finally {
      setFormSaving(false);
    }
  };

  // ── Delete ─────────────────────────────────────────────────────────────
  const handleDeleteClick   = () => { if (editRecord) setConfirmTarget(editRecord); };
  const handleDeleteConfirm = async () => {
    if (!confirmTarget) return;
    setDeleting(true);
    try {
      await CustomerServiceFAQsService.delete(String(confirmTarget.ID));
      addToast('success', 'FAQ item deleted.');
      setConfirmTarget(null); closePanel();
      await loadData(sort, filters);
    } catch {
      addToast('error', 'Failed to delete the FAQ item. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  // ── Sort ───────────────────────────────────────────────────────────────
  const handleSort = (field: string) => {
    let newDir: SortDir;
    if (sort.field !== field || sort.dir === '') newDir = 'asc';
    else if (sort.dir === 'asc') newDir = 'desc';
    else newDir = '';
    const newSort: SortState = newDir ? { field, dir: newDir } : EMPTY_SORT;
    setSort(newSort);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    loadData(newSort, filters);
  };

  // ── Filters ────────────────────────────────────────────────────────────
  const handleFilterText = (key: keyof FilterState, value: string) => {
    const f = { ...filters, [key]: value };
    setFilters(f);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => loadData(sort, f), 350);
  };

  const handleFilterImmediate = (key: keyof FilterState, value: string) => {
    const f = { ...filters, [key]: value };
    setFilters(f);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    loadData(sort, f);
  };

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    loadData(sort, EMPTY_FILTERS);
  };

  // ── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="app-layout">

      {/* App Bar */}
      <header className="app-bar">
        <div className="app-bar-inner">
          <div className="app-bar-brand">
            <div className="app-bar-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2" />
                <rect x="9" y="3" width="6" height="4" rx="1" />
                <line x1="9" y1="12" x2="15" y2="12" />
                <line x1="9" y1="16" x2="13" y2="16" />
              </svg>
            </div>
            <span className="app-bar-title">Customer FAQ's</span>
          </div>
          <div className="app-bar-right">
            {!loading && !error && allRecords.length > 0 && (
              <span className="record-count">{firstItem}–{lastItem} of {allRecords.length}</span>
            )}
            <button className="btn-new" onClick={openCreate}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
              </svg>
              New Q&amp;A Item
            </button>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="main-content">
        <div className="table-card">
          {error ? (
            <ErrorState onRetry={() => loadData(sort, filters)} />
          ) : (
            <>
              {/* Filter bar */}
              <div className="filter-bar">
                <div className="filter-groups">

                  <div className="filter-group">
                    <label className="filter-label">Title</label>
                    <div className="filter-input-wrap">
                      <svg className="filter-icon" width="14" height="14" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                      </svg>
                      <input className="filter-input has-icon" type="text" placeholder="Search titles…"
                        value={filters.title} onChange={e => handleFilterText('title', e.target.value)} />
                    </div>
                  </div>

                  <div className="filter-group">
                    <label className="filter-label">Category</label>
                    <select className="filter-select" value={filters.category}
                      onChange={e => handleFilterImmediate('category', e.target.value)}>
                      <option value="">All categories</option>
                      {categoryOptions.map(o => <option key={o.id} value={o.label}>{o.label}</option>)}
                    </select>
                  </div>

                  <div className="filter-group">
                    <label className="filter-label">Keywords</label>
                    <div className="filter-input-wrap">
                      <svg className="filter-icon" width="14" height="14" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                      </svg>
                      <input className="filter-input has-icon" type="text" placeholder="Search keywords…"
                        value={filters.keywords} onChange={e => handleFilterText('keywords', e.target.value)} />
                    </div>
                  </div>

                  <div className="filter-group">
                    <label className="filter-label">Last Updated</label>
                    <div className="filter-date-range">
                      <input className="filter-input filter-date" type="date" title="From date"
                        value={filters.dateFrom} onChange={e => handleFilterImmediate('dateFrom', e.target.value)} />
                      <span className="date-sep">–</span>
                      <input className="filter-input filter-date" type="date" title="To date"
                        value={filters.dateTo} onChange={e => handleFilterImmediate('dateTo', e.target.value)} />
                    </div>
                  </div>

                </div>
                {filtersActive && (
                  <button className="btn-clear-filters" onClick={clearFilters}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none"
                      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                    Clear filters
                  </button>
                )}
              </div>

              {/* Table */}
              <div className="table-scroll">
                <table className="data-table" aria-label="Customer FAQs">
                  <thead>
                    <tr>
                      {COLUMNS.map(col => (
                        <th key={col.key} style={{ minWidth: col.minWidth }}
                          className={[col.sortable ? 'th-sortable' : '', sort.field === col.key ? 'th-sorted' : ''].filter(Boolean).join(' ')}
                          onClick={col.sortable ? () => handleSort(col.key) : undefined}
                          aria-sort={
                            sort.field === col.key && sort.dir === 'asc'  ? 'ascending'  :
                            sort.field === col.key && sort.dir === 'desc' ? 'descending' :
                            col.sortable ? 'none' : undefined
                          }
                        >
                          <span className="th-content">
                            {col.label}
                            {col.sortable && <SortIcon field={col.key} sort={sort} />}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      Array.from({ length: PAGE_SIZE }).map((_, i) => <SkeletonRow key={i} />)
                    ) : records.length === 0 ? (
                      <tr>
                        <td colSpan={COLUMNS.length} className="empty-state">
                          {filtersActive ? 'No records match the current filters.' : 'No FAQ records found.'}
                        </td>
                      </tr>
                    ) : (
                      records.map(row => (
                        <tr key={row.ID} className="data-row data-row-clickable" onClick={() => openEdit(row)}>
                          <td className="cell-id">{row.ID}</td>
                          <td className="cell-title">{row.Title ?? '—'}</td>
                          <td className="cell-answer">{row.Answer ?? '—'}</td>
                          <td>{row.Category?.Value ?? '—'}</td>
                          <td>{row.Product_x002f_Service?.Value ?? '—'}</td>
                          <td className="cell-keywords">{row.Keywords ?? '—'}</td>
                          <td><StatusBadge value={row.Status?.Value} /></td>
                          <td className="cell-date">{formatDate(row.LastUpdated ?? row.Modified)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="pagination" aria-label="Table pagination">
                <button className="pagination-btn" onClick={() => setPage(p => Math.max(p - 1, 1))}
                  disabled={page <= 1 || loading} aria-label="Previous page">
                  <ChevronLeft />
                </button>
                <span className="page-info">
                  {loading ? <span className="skeleton-cell page-skeleton" /> : `Page ${page} of ${totalPages}`}
                </span>
                <button className="pagination-btn" onClick={() => setPage(p => Math.min(p + 1, totalPages))}
                  disabled={!hasNextPage || loading} aria-label="Next page">
                  <ChevronRight />
                </button>
              </div>
            </>
          )}
        </div>
      </main>

      {/* Slide-over */}
      <SlideOverPanel
        open={panelOpen} mode={panelMode} form={form} saving={formSaving} errors={formErrors}
        categoryOptions={categoryOptions} productServiceOptions={productServiceOptions} statusOptions={statusOptions}
        onClose={closePanel} onChange={handleFormChange} onSave={handleSave} onDeleteClick={handleDeleteClick}
      />

      {/* Delete confirm */}
      {confirmTarget && (
        <ConfirmDialog
          title={confirmTarget.Title ?? 'this item'}
          onCancel={() => setConfirmTarget(null)}
          onConfirm={handleDeleteConfirm}
          deleting={deleting}
        />
      )}

      {/* Toasts */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

    </div>
  );
}

export default App;
