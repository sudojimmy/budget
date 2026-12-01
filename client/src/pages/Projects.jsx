import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { endpoints } from '../lib/api.js';
import { fmtCents, todayISO } from '../lib/format.js';
import TransactionList, { ProjectBadgeIcon } from '../components/TransactionList.jsx';
import Dialog from '../components/Dialog.jsx';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  PencilIcon,
  PlusIcon,
} from '../components/Icons.jsx';

const PRESET_EMOJIS = [
  '🏔️', '✈️', '🏖️', '🏕️', '🇰🇷', '🇯🇵', '🇺🇸', '🇨🇦',
  '🎁', '🎉', '🏡', '🚗', '🛍️', '🍽️', '⛷️', '💼',
];

export default function Projects() {
  const { projects, categories, refreshAll, detailTx, refreshTick } = useApp();
  const [selectedId, setSelectedId] = useState(null);
  const [filterCatKey, setFilterCatKey] = useState(null);
  const [allProjTxs, setAllProjTxs] = useState([]);
  const [loadingTxs, setLoadingTxs] = useState(true);
  const [editProj, setEditProj] = useState(null);
  const [emojiPickerProj, setEmojiPickerProj] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [delConfirm, setDelConfirm] = useState(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [msg, setMsg] = useState('');

  const catMap = useMemo(
    () => new Map((categories || []).map((c) => [c.key, c])),
    [categories]
  );

  const loadProjectTxs = useCallback(async (silent = false) => {
    if (!silent) setLoadingTxs(true);
    try {
      const list = await endpoints.transactions({
        start: '2000-01-01',
        end: '2099-12-31',
        excludeFundMovements: 'false',
        hideRefunded: 'true',
      });
      setAllProjTxs(Array.isArray(list) ? list.filter((t) => t.projectId != null) : []);
    } catch {
      setAllProjTxs([]);
    } finally {
      if (!silent) setLoadingTxs(false);
    }
  }, []);

  useEffect(() => {
    loadProjectTxs(allProjTxs.length > 0);
  }, [loadProjectTxs, projects, refreshTick]);

  const statsByProject = useMemo(() => {
    const map = new Map();
    for (const t of allProjTxs) {
      const pid = String(t.projectId);
      const cur = map.get(pid) || { count: 0, totalCents: 0, txs: [], byCat: new Map() };
      cur.count += 1;
      const amt = Math.abs(t.amountCents || 0);
      const signed = t.kind === 'income' ? -amt : amt;
      cur.totalCents += signed;
      cur.txs.push(t);

      const cKey = t.categoryKey || 'other';
      const catEntry = cur.byCat.get(cKey) || { categoryKey: cKey, count: 0, totalCents: 0 };
      catEntry.count += 1;
      catEntry.totalCents += signed;
      cur.byCat.set(cKey, catEntry);

      map.set(pid, cur);
    }
    for (const v of map.values()) {
      v.txs.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      v.categories = Array.from(v.byCat.values()).sort((a, b) => b.totalCents - a.totalCents);
    }
    return map;
  }, [allProjTxs]);

  if (projects === null) {
    return (
      <div className="page">
        <div className="state-note">Loading projects…</div>
      </div>
    );
  }

  const active = projects.filter((p) => !p.archived);
  const archived = projects.filter((p) => p.archived);
  const selectedProject = projects.find((p) => String(p.id) === String(selectedId)) || null;

  async function patchProject(p, patch) {
    setMsg('');
    try {
      await endpoints.updateProject(p.id, patch);
      await refreshAll();
      await loadProjectTxs();
    } catch (e) {
      setMsg(e.message);
    }
  }

  async function toggleArchive(p) {
    await patchProject(p, { archived: !p.archived });
  }

  async function updateProjectDate(p, newDate) {
    if (!newDate) return;
    await patchProject(p, { date: newDate });
  }

  async function updateProjectBudgetCategory(p, budgetCategoryKey) {
    await patchProject(p, { budgetCategoryKey: budgetCategoryKey || null });
  }

  async function del() {
    if (!delConfirm) return;
    setMsg('');
    try {
      await endpoints.deleteProject(delConfirm.id);
      if (String(selectedId) === String(delConfirm.id)) setSelectedId(null);
      setDelConfirm(null);
      refreshAll();
    } catch (e) {
      setMsg(e.message);
    }
  }

  // Detail View
  if (selectedProject) {
    const st = statsByProject.get(String(selectedProject.id)) || {
      count: 0,
      totalCents: 0,
      txs: [],
      categories: [],
    };
    const targetBudgetCat = selectedProject.budgetCategoryKey
      ? catMap.get(selectedProject.budgetCategoryKey)
      : null;
    const filteredTxs = filterCatKey
      ? st.txs.filter((t) => (t.categoryKey || 'other') === filterCatKey)
      : st.txs;
    const positiveSum = st.categories
      .filter((c) => c.totalCents > 0)
      .reduce((s, c) => s + c.totalCents, 0);

    return (
      <div className="page">
        <div>
          <button
            className="text-action !text-xs mb-5"
            onClick={() => {
              setSelectedId(null);
              setFilterCatKey(null);
            }}
          >
            <ArrowLeftIcon className="w-3.5 h-3.5" />
            <span>Back to projects</span>
          </button>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setEmojiPickerProj(selectedProject)}
                className="text-[#3a5a68] flex items-center justify-center text-2xl shrink-0 cursor-pointer bg-transparent border-none p-0 hover:opacity-80 transition-opacity"
                title="Change project emoji"
                aria-label="Change project emoji"
              >
                <ProjectBadgeIcon
                  name={selectedProject.name}
                  emoji={selectedProject.emoji}
                  className="w-5 h-5"
                />
              </button>
              <div>
                <div className="text-xs text-[#6f746d] flex items-center gap-2 flex-wrap">
                  <span>Project spending</span>
                  {targetBudgetCat && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#eaf1ec] text-[#185d3b] border border-[#cde0d4] px-1.5 py-0.5 text-[10px] font-semibold">
                      Counts toward {targetBudgetCat.emoji ? `${targetBudgetCat.emoji} ` : ''}
                      {targetBudgetCat.label} budget
                    </span>
                  )}
                </div>
                <div className="text-xl font-semibold text-[#18221b] flex items-center gap-2">
                  <span>{selectedProject.name}</span>
                  {selectedProject.archived && <span className="pill">archived</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                className="btn !text-xs !py-1.5 !px-2.5"
                onClick={() => setEmojiPickerProj(selectedProject)}
                title="Change emoji"
              >
                Change emoji
              </button>
              <button
                className="icon-btn-bordered"
                onClick={() => setEditProj(selectedProject)}
                title="Edit project"
                aria-label="Edit project"
              >
                <PencilIcon />
              </button>
            </div>
          </div>

          <div className="font-mono-num text-4xl font-bold tracking-tight text-[#18221b] mt-3">
            {fmtCents(st.totalCents)}
          </div>
          <div className="h-[2px] bg-[#1f7a68] w-full mt-3" />
        </div>

        {msg && <div className="state-note error">{msg}</div>}

        {/* Project Settings Card: Date, Target Budget Category & Archive */}
        <div className="bg-white border border-[#e6e5de] rounded-xl p-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <div className="text-[11px] font-semibold text-[#555a54] mb-1.5">Project date</div>
              <input
                type="date"
                value={selectedProject.date || ''}
                onChange={(e) => updateProjectDate(selectedProject, e.target.value)}
                className="!w-44 !bg-[#f4f4ef] !border-transparent font-mono-num !text-xs !py-2 !px-3 !rounded-lg"
              />
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[#555a54] mb-1.5">
                Count full project toward budget
              </div>
              <select
                value={selectedProject.budgetCategoryKey || ''}
                onChange={(e) => updateProjectBudgetCategory(selectedProject, e.target.value)}
                className="!w-64 !bg-[#f4f4ef] !border-transparent !text-xs !py-2 !px-3 !rounded-lg font-medium text-[#18221b]"
              >
                <option value="">Each item&apos;s own category (default)</option>
                {(categories || [])
                  .filter((c) => c.key !== 'transfers' && c.key !== 'income' && c.key !== 'refund')
                  .map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.emoji ? `${c.emoji} ` : ''}{c.label}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <button
            className="btn"
            onClick={() => toggleArchive(selectedProject)}
          >
            {selectedProject.archived ? 'Restore project' : 'Archive project'}
          </button>
        </div>

        {/* Category Breakdown Card */}
        {st.categories.length > 0 && (
          <div className="bg-white border border-[#e6e5de] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="kicker">Category breakdown</div>
                <div className="text-xs text-[#6f746d] mt-0.5">
                  By item category{targetBudgetCat ? ` (all counted toward ${targetBudgetCat.label} budget)` : ''}
                </div>
              </div>
              {filterCatKey && (
                <button
                  type="button"
                  className="text-action !text-xs"
                  onClick={() => setFilterCatKey(null)}
                >
                  Show all ({st.count})
                </button>
              )}
            </div>

            <div className="flex flex-col divide-y divide-[#efeee8]">
              {st.categories.map((row) => {
                const cat = catMap.get(row.categoryKey);
                const emoji = cat?.emoji || '•';
                const label = cat?.label || row.categoryKey || 'Other';
                const pct =
                  positiveSum > 0 && row.totalCents > 0
                    ? Math.round((row.totalCents / positiveSum) * 100)
                    : 0;
                const isSelected = filterCatKey === row.categoryKey;

                return (
                  <button
                    key={row.categoryKey}
                    type="button"
                    onClick={() =>
                      setFilterCatKey((prev) => (prev === row.categoryKey ? null : row.categoryKey))
                    }
                    className={`w-full text-left py-2.5 px-2 -mx-2 rounded-lg transition-colors cursor-pointer border-none bg-transparent hover:bg-[#fafaf7] ${
                      isSelected ? '!bg-[#f1f8f4]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-lg leading-none shrink-0 w-6 text-center">{emoji}</span>
                        <span className="font-semibold text-[13px] text-[#18221b] truncate">
                          {label}
                        </span>
                        <span className="font-mono-num text-[11px] text-[#6f746d]">
                          {row.count} item{row.count === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-mono-num text-[11px] text-[#6f746d] w-9 text-right">
                          {pct}%
                        </span>
                        <span className="font-mono-num text-[13px] font-bold text-[#18221b] w-24 text-right">
                          {fmtCents(row.totalCents)}
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 bg-[#efeee8] rounded-full overflow-hidden mt-1.5 ml-8">
                      <div
                        className="h-full bg-[#185d3b] rounded-full transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Project Transactions Section */}
        <div className="flex flex-col gap-3 mt-1">
          <div>
            <div className="kicker">Project transactions</div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="!text-xl !font-semibold">
                  {filteredTxs.length} transaction{filteredTxs.length === 1 ? '' : 's'}
                </h3>
                {filterCatKey && (
                  <span className="filter-tag">
                    <span>
                      {catMap.get(filterCatKey)?.emoji} {catMap.get(filterCatKey)?.label || filterCatKey}
                    </span>
                    <button type="button" onClick={() => setFilterCatKey(null)} aria-label="Clear category filter">
                      ×
                    </button>
                  </span>
                )}
              </div>
              <button
                className="text-action-danger"
                onClick={() => setDelConfirm(selectedProject)}
              >
                Delete project
              </button>
            </div>
          </div>

          <TransactionList transactions={filteredTxs} loading={loadingTxs} />
        </div>

        {editProj && (
          <ProjectDialog
            title="Edit project"
            initial={editProj}
            categories={categories}
            onClose={() => setEditProj(null)}
            onSaved={() => {
              setEditProj(null);
              refreshAll();
              loadProjectTxs();
            }}
          />
        )}
        {emojiPickerProj && (
          <EmojiDialog
            project={emojiPickerProj}
            onClose={() => setEmojiPickerProj(null)}
            onSaved={async (newEmoji) => {
              await patchProject(emojiPickerProj, { emoji: newEmoji });
              setEmojiPickerProj(null);
            }}
          />
        )}
        {delConfirm && (
          <Dialog title="Delete project" onClose={() => setDelConfirm(null)}>
            <p>Delete “{delConfirm.name}”? Its transactions keep their data but lose the project link.</p>
            <div className="dialog-actions">
              <button className="btn btn-danger" onClick={del}>Yes, delete</button>
              <button className="btn" onClick={() => setDelConfirm(null)}>Cancel</button>
            </div>
          </Dialog>
        )}
      </div>
    );
  }

  // List View
  function ProjectCard({ p }) {
    const st = statsByProject.get(String(p.id)) || { count: 0, totalCents: 0 };
    const targetCat = p.budgetCategoryKey ? catMap.get(p.budgetCategoryKey) : null;
    return (
      <div
        className="bg-white border border-[#e6e5de] rounded-xl px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#fafaf7] transition-colors cursor-pointer"
        onClick={() => {
          setSelectedId(p.id);
          setFilterCatKey(null);
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="text-[#3a5a68] flex items-center justify-center text-xl shrink-0">
            <ProjectBadgeIcon name={p.name} emoji={p.emoji} className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-[14px] text-[#18221b] truncate flex items-center gap-2">
              <span className="truncate">{p.name}</span>
              {targetCat && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#eaf1ec] text-[#185d3b] border border-[#cde0d4] px-1.5 py-0.5 text-[10px] font-semibold shrink-0">
                  → {targetCat.emoji ? `${targetCat.emoji} ` : ''}{targetCat.label}
                </span>
              )}
            </div>
            <div className="font-mono-num text-[11px] text-[#6f746d] mt-0.5">
              {p.date || 'No date'} · {st.count} transaction{st.count === 1 ? '' : 's'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="font-mono-num text-xs font-bold text-[#18221b]">
            {fmtCents(st.totalCents)}
          </span>
          <span className="text-[#9ca19a]">
            <ChevronRightIcon className="w-4 h-4" />
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div>
        <div className="kicker">Projects</div>
        <div className="page-head">
          <h2>{active.length} Projects</h2>
          <button className="text-action" onClick={() => setAddOpen(true)}>
            <PlusIcon className="w-3.5 h-3.5" />
            <span>New project</span>
          </button>
        </div>
      </div>

      {msg && <div className="state-note error">{msg}</div>}
      {active.length === 0 && <div className="state-note">No projects yet.</div>}

      <div className="flex flex-col gap-2.5">
        {active.map((p) => (
          <ProjectCard key={p.id} p={p} />
        ))}
      </div>

      {archived.length > 0 && (
        <div className="mt-2">
          <button
            className="border-none bg-transparent text-xs font-semibold text-[#6f746d] hover:text-[#18221b] cursor-pointer py-1.5 flex items-center gap-1.5"
            onClick={() => setArchivedOpen((o) => !o)}
          >
            {archivedOpen ? <ChevronDownIcon className="w-3.5 h-3.5" /> : <ChevronRightIcon className="w-3.5 h-3.5" />}
            <span>Archived projects ({archived.length})</span>
          </button>
          {archivedOpen && (
            <div className="flex flex-col gap-2.5 mt-2">
              {archived.map((p) => (
                <ProjectCard key={p.id} p={p} />
              ))}
            </div>
          )}
        </div>
      )}

      {addOpen && (
        <ProjectDialog
          title="New project"
          initial={{ name: '', date: todayISO(), emoji: '', budgetCategoryKey: null }}
          categories={categories}
          onClose={() => setAddOpen(false)}
          onSaved={() => {
            setAddOpen(false);
            refreshAll();
            loadProjectTxs();
          }}
        />
      )}
    </div>
  );
}

function EmojiDialog({ project, onClose, onSaved }) {
  const [emoji, setEmoji] = useState(project.emoji || '');
  const [saving, setSaving] = useState(false);

  async function handleSave(val) {
    setSaving(true);
    try {
      await onSaved(val.trim());
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title={`Emoji for “${project.name}”`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="text-xs text-[#6f746d]">Pick a preset emoji or type any emoji below:</div>
        <div className="grid grid-cols-8 gap-2">
          {PRESET_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setEmoji(em)}
              className={`text-2xl py-2 rounded-lg border cursor-pointer bg-transparent hover:bg-[#f4f4ef] transition-colors ${
                emoji === em ? 'border-[#185d3b] bg-[#eaf1ec]' : 'border-[#e6e5de]'
              }`}
            >
              {em}
            </button>
          ))}
        </div>
        <label className="text-xs font-semibold text-[#555a54] flex flex-col gap-1">
          Custom emoji
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              placeholder="e.g. 🏔️"
              className="!w-28 text-center !text-lg"
            />
            {emoji && (
              <button
                type="button"
                className="btn !text-xs"
                onClick={() => setEmoji('')}
              >
                Use default
              </button>
            )}
          </div>
        </label>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-primary" disabled={saving} onClick={() => handleSave(emoji)}>
          {saving ? 'Saving…' : 'Save emoji'}
        </button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Dialog>
  );
}

function ProjectDialog({ title, initial, categories, onClose, onSaved }) {
  const [name, setName] = useState(initial.name || '');
  const [date, setDate] = useState(initial.date || todayISO());
  const [emoji, setEmoji] = useState(initial.emoji || '');
  const [budgetCategoryKey, setBudgetCategoryKey] = useState(initial.budgetCategoryKey || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (!name.trim()) { setError('Name is required.'); return; }
    setSaving(true);
    setError('');
    const payload = {
      name: name.trim(),
      date,
      emoji: emoji.trim(),
      budgetCategoryKey: budgetCategoryKey || null,
    };
    try {
      if (initial.id) await endpoints.updateProject(initial.id, payload);
      else await endpoints.createProject(payload);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title={title} onClose={onClose}>
      {error && <div className="state-note error">{error}</div>}
      <div className="form-grid">
        <label>
          Name
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Summer Trip 2026" />
        </label>
        <label>
          Emoji (optional)
          <div className="flex flex-col gap-2">
            <input
              type="text"
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              placeholder="e.g. 🏔️"
              className="!w-28"
            />
            <div className="flex flex-wrap gap-1.5">
              {PRESET_EMOJIS.slice(0, 10).map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setEmoji(em)}
                  className={`text-lg px-2 py-1 rounded-md border cursor-pointer bg-transparent ${
                    emoji === em ? 'border-[#185d3b] bg-[#eaf1ec]' : 'border-[#e6e5de]'
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
        </label>
        <label>
          Project date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Count full project toward budget
          <select
            value={budgetCategoryKey}
            onChange={(e) => setBudgetCategoryKey(e.target.value)}
          >
            <option value="">Each item&apos;s own category (default)</option>
            {(categories || [])
              .filter((c) => c.key !== 'transfers' && c.key !== 'income' && c.key !== 'refund')
              .map((c) => (
                <option key={c.key} value={c.key}>
                  {c.emoji ? `${c.emoji} ` : ''}{c.label}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-primary" disabled={saving} onClick={save}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Dialog>
  );
}
