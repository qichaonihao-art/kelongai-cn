import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

export const MODULES = { voice: '声音克隆', copy_transfer: '文案转移', voice_transfer: '音色转移', creative: '视频创作', clips: '镜头截取', copywriting: '文案创作', image: '图片生成', douyin: '视频解析', library: '视频素材库', feeding: '创意文库', learning: '模型学习', timeline: '团队轨迹', collection: '店铺总览', stats: '动态统计', topmodel: '顶级模型', subtitle_correction: '轻剪字幕纠错' };
const decisions = new Set(['pending', 'adopted', 'implemented', 'effective', 'ineffective', 'dismissed']);
export const beijingDay = (now = Date.now()) => new Date(now + 8 * 3600000).toISOString().slice(0, 10);
export function insightRange(from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) throw new Error('日期无效');
  const start = Date.parse(from + 'T00:00:00+08:00'), end = Date.parse(to + 'T00:00:00+08:00') + 86400000;
  if (!Number.isFinite(start) || end <= start || end - start > 93 * 86400000) throw new Error('查询范围最多93天');
  return { start, end, from, to };
}
const p95 = values => { const a = values.filter(Number.isFinite).sort((a, b) => a - b); return a.length ? a[Math.ceil(a.length * .95) - 1] : 0; };
const parse = (s, fallback = {}) => { try { return JSON.parse(s); } catch { return fallback; } };

export function createInsightsStore(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, at INTEGER, module TEXT, kind TEXT, data TEXT);
    CREATE INDEX IF NOT EXISTS events_at ON events(at);
    CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY, workflow TEXT, module TEXT, stage TEXT, status TEXT,
      started INTEGER, ended INTEGER, queued INTEGER DEFAULT 0, terminal INTEGER DEFAULT 0, data TEXT DEFAULT '{}');
    CREATE INDEX IF NOT EXISTS operations_started ON operations(started);
    CREATE INDEX IF NOT EXISTS operations_workflow ON operations(workflow);
    CREATE TABLE IF NOT EXISTS aliases(id TEXT PRIMARY KEY, workflow TEXT, at INTEGER);
    CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, kind TEXT, from_day TEXT, to_day TEXT, status TEXT,
      snapshot TEXT DEFAULT '{}', error TEXT DEFAULT '', attempts INTEGER DEFAULT 0, next_attempt INTEGER DEFAULT 0, created INTEGER, updated INTEGER);
    CREATE TABLE IF NOT EXISTS suggestions(id TEXT PRIMARY KEY, report TEXT, content TEXT, decision TEXT DEFAULT 'pending', note TEXT DEFAULT '', updated INTEGER);
  `);
  const reportColumns = db.prepare('PRAGMA table_info(reports)').all();
  if (!reportColumns.some(c => c.name === 'truncations')) db.exec('ALTER TABLE reports ADD COLUMN truncations INTEGER NOT NULL DEFAULT 0');
  // Recover the old fixed-budget failures once, without touching their evidence or decisions.
  db.prepare("UPDATE reports SET status='queued',attempts=0,next_attempt=0,error='',truncations=1 WHERE status='error' AND error=?")
    .run('建议输出截断，已有建议已保留');
  // In-flight requests interrupted by a restart have unknown outcomes, never invented failures.
  // Completed HTTP 202 submission receipts (ended IS NOT NULL) already finished and must not be marked service_restarted.
  db.exec("UPDATE operations SET status='unknown',data=json_set(data,'$.outcomeReason','service_restarted') WHERE status='running' OR (status='queued' AND ended IS NULL); UPDATE reports SET status='queued' WHERE status='running';");
  function applyEvent(e) {
    if (!e || !MODULES[e.module] || !/^[\w-]{1,100}$/.test(e.id || '')) return;
    const at = Number(e.at) || Date.now();
    const data = e.data || {};
    if (!db.prepare('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?)').run(e.id, at, e.module, e.kind, JSON.stringify(data)).changes) return;
    if (e.kind === 'start') {
      db.prepare('INSERT OR IGNORE INTO operations(id,workflow,module,stage,status,started,terminal,data) VALUES(?,?,?,?,?,?,?,?)')
        .run(data.operation, data.workflow || data.operation, e.module, data.stage || '', data.queued ? 'queued' : 'running', at, data.terminal ? 1 : 0, JSON.stringify(data.meta || {}));
    } else if (e.kind === 'link') {
      const op = db.prepare('SELECT * FROM operations WHERE id=?').get(data.operation);
      if (!op) return;
      const aliases = (data.aliases || []).slice(0, 8).filter(x => /^[\w:-]{1,150}$/.test(x));
      const existing = aliases.map(id => db.prepare('SELECT workflow FROM aliases WHERE id=?').get(e.module + ':' + id)).find(Boolean);
      const workflow = data.workflow || existing?.workflow || op.workflow;
      db.prepare('UPDATE operations SET workflow=?,data=? WHERE id=?').run(workflow, JSON.stringify({ ...parse(op.data), ...data.meta }), op.id);
      for (const id of aliases) db.prepare('INSERT INTO aliases VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET workflow=excluded.workflow,at=excluded.at').run(e.module + ':' + id, workflow, at);
    } else if (e.kind === 'running') {
      const op = db.prepare('SELECT started FROM operations WHERE id=?').get(data.operation);
      if (op) db.prepare("UPDATE operations SET status='running',queued=? WHERE id=?").run(Math.max(0, at - op.started), data.operation);
    } else if (e.kind === 'finish') {
      const op = db.prepare('SELECT data FROM operations WHERE id=?').get(data.operation);
      if (op) db.prepare("UPDATE operations SET status=?,ended=?,data=? WHERE id=? AND NOT (status=? AND ended IS NOT NULL)").run(data.status, at, JSON.stringify({ ...parse(op.data), ...data.meta }), data.operation, data.status);
    }
  }
  function ingest(e) {
    db.exec('BEGIN');
    try { applyEvent(e); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  function summary(from, to) {
    const r = insightRange(from, to);
    const rows = db.prepare('SELECT * FROM operations WHERE started>=? AND started<? ORDER BY started,rowid').all(r.start, r.end);
    const stageEvents = db.prepare("SELECT at,kind,data FROM events WHERE at>=? AND at<? AND kind IN ('stage','retry') ORDER BY at,rowid").all(r.start, r.end);
    const stageByOperation = new Map();
    for (const event of stageEvents) {
      const data = parse(event.data);
      const list = stageByOperation.get(data.operation) || [];
      list.push({ at: event.at, kind: event.kind, ...data }); stageByOperation.set(data.operation, list);
    }
    const phaseMap = new Map(), cohortMap = new Map(), profileReuse = new Map();
    const grouped = new Map(), workflows = new Map(), stages = new Map();
    for (const row of rows) {
      const meta = parse(row.data);
      if (meta.profileFingerprint) { const flows = profileReuse.get(meta.profileFingerprint) || new Set(); flows.add(row.workflow); profileReuse.set(meta.profileFingerprint, flows); }
      const cohortId = 'cohort:' + row.module + ':' + (meta.browser || 'unknown') + ':' + (meta.model || 'unknown');
      const cohort = cohortMap.get(cohortId) || { id: cohortId, module: row.module, browser: meta.browser || 'unknown', model: meta.model || 'unknown', calls: 0, failed: 0, succeeded: 0 };
      cohort.calls++; if (row.status === 'failed') cohort.failed++; if (row.status === 'succeeded') cohort.succeeded++; cohortMap.set(cohortId, cohort);
      const m = grouped.get(row.module) || { id: row.module, label: MODULES[row.module], calls: 0, succeeded: 0, failed: 0, unknown: 0, cancelled: 0, queued: 0, accepted: 0, running: 0, durations: [], waits: [] };
      m.calls++; if (['succeeded', 'failed', 'cancelled', 'queued', 'running'].includes(row.status)) m[row.status]++; else m.unknown++;
      if (row.ended && ['succeeded', 'failed'].includes(row.status)) m.durations.push(row.ended - row.started);
      m.waits.push(row.queued); grouped.set(row.module, m);
      const flow = workflows.get(row.workflow) || { id: row.workflow, module: row.module, steps: [], failedAt: 0, completedAt: 0, operations: [] };
      flow.steps.push(row.stage);
      flow.operations.push(row);
      if (row.status === 'failed') flow.failedAt = Math.max(flow.failedAt, row.ended || row.started);
      if (row.terminal && row.status === 'succeeded') flow.completedAt = Math.max(flow.completedAt, row.ended);
      workflows.set(row.workflow, flow);
      const key = row.module + ':' + row.stage;
      const stage = stages.get(key) || { id: 'stage:' + key, module: row.module, stage: row.stage, count: 0, failed: 0, durations: [] };
      stage.count++; if (row.status === 'failed') stage.failed++;
      if (row.ended) stage.durations.push(row.ended - row.started);
      stages.set(key, stage);
      const events = stageByOperation.get(row.id) || [];
      for (const [i, event] of events.entries()) {
        const end = events[i + 1]?.at || row.ended;
        if (!end || end < event.at) continue;
        const label = String(event.stage || '').replace(/\d+\/\d+/g, ':n');
        const id = 'phase:' + row.module + ':' + label;
        const phase = phaseMap.get(id) || { id, module: row.module, stage: label, count: 0, durations: [] };
        phase.count++; phase.durations.push(end - event.at); phaseMap.set(id, phase);
      }
    }
    const clientRows = db.prepare("SELECT kind,module,data,at FROM events WHERE at>=? AND at<? AND kind IN ('module_enter','active_time','download','play','text_revision','retry','stage','manual_save','clip_handoff') ORDER BY at").all(r.start, r.end);
    const habits = { visitsByModule: {}, reloads: 0, visits: 0, downloads: 0, plays: 0, revisions: 0, estimatedChangedChars: 0, estimatedActiveMs: 0, observedRetries: 0, transitions: {} };
    const outcomes = { clipHandoffs: 0, manualSaves: 0, fields: {}, manualRetries: 0, automaticRetries: 0, unclassifiedRetries: 0,
      confirmedOriginal: 0, confirmedEdited: 0, editedSentences: 0, automaticOutputs: 0, unverifiedOutputs: 0 };
    habits.outcomes = outcomes;
    const sessions = new Map();
    for (const e of clientRows) {
      const d = parse(e.data);
      if (e.kind === 'module_enter') {
        habits.visits++; habits.visitsByModule[e.module] = (habits.visitsByModule[e.module] || 0) + 1; habits.reloads += d.reload ? 1 : 0;
        const previous = sessions.get(d.session);
        if (previous && previous !== e.module) { const k = previous + ' → ' + e.module; habits.transitions[k] = (habits.transitions[k] || 0) + 1; }
        sessions.set(d.session, e.module);
      }
      if (e.kind === 'download') habits.downloads++;
      if (e.kind === 'play') habits.plays++;
      if (e.kind === 'text_revision') { habits.revisions++; habits.estimatedChangedChars += Number(d.changedChars) || 0; }
      if (e.kind === 'active_time') habits.estimatedActiveMs += Number(d.activeMs) || 0;
      if (e.kind === 'retry') {
        habits.observedRetries++;
        if (d.automatic === true) outcomes.automaticRetries++;
        else if (d.source === 'manual') outcomes.manualRetries++;
        else outcomes.unclassifiedRetries++;
      }
      if (e.kind === 'clip_handoff') outcomes.clipHandoffs++;
      if (e.kind === 'manual_save') outcomes.manualSaves++;
      if (e.kind === 'text_revision') {
        const field = d.field || 'other';
        outcomes.fields[field] = (outcomes.fields[field] || 0) + 1;
      }
    }
    const stageStats = [...stages.values()].map(({ durations, ...s }) => ({ ...s, p95Ms: p95(durations) }));
    const flows = [...workflows.values()];
    const flowStats = { observed: flows.length, completed: 0, recovered: 0, failed: 0, cancelled: 0, inProgress: 0, unknown: 0, unresolved: 0, successRate: null };
    const workflowModules = new Map();
    for (const flow of flows) {
      // Use the latest product-producing attempt, never an HTTP receipt as a final result.
      const terminal = flow.operations.filter(o => o.terminal).at(-1);
      const latest = terminal || flow.operations.at(-1);
      if (flow.module === 'copy_transfer' && terminal?.stage === '成品输出' && terminal.status === 'succeeded') {
        const review = parse(terminal.data).copyReview;
        if (review?.confirmation === 'auto') outcomes.automaticOutputs++;
        else if (['quick_confirm','inspected_confirm'].includes(review?.confirmation)) {
          if (review.editedSentences > 0) {
            outcomes.confirmedEdited++;
            outcomes.editedSentences += review.editedSentences;
          } else outcomes.confirmedOriginal++;
        } else outcomes.unverifiedOutputs++;
      }
      const status = terminal?.status === 'succeeded' ? 'completed'
        : terminal?.status === 'failed' ? 'failed'
        : terminal?.status === 'cancelled' ? 'cancelled'
        : ['running', 'queued'].includes(latest.status) ? 'inProgress' : 'unknown';
      flow.outcome = status;
      flowStats[status]++;
      const module = workflowModules.get(flow.module) || { id: flow.module, label: MODULES[flow.module], observed: 0, completed: 0, failed: 0, cancelled: 0, inProgress: 0, unknown: 0, recovered: 0 };
      module.observed++; module[status]++;
      if (status === 'completed' && flow.operations.some(o => o.status === 'failed' && (o.ended || o.started) <= (terminal.ended || terminal.started))) { flowStats.recovered++; module.recovered++; }
      workflowModules.set(flow.module, module);
    }
    flowStats.unresolved = flowStats.observed - flowStats.completed;
    flowStats.successRate = flowStats.completed + flowStats.failed ? flowStats.completed / (flowStats.completed + flowStats.failed) : null;
    const workflowByModule = [...workflowModules.values()].map(m => ({ ...m, successRate: m.completed + m.failed ? m.completed / (m.completed + m.failed) : null }));
    const flowMap = new Map(flows.map(f => [f.id, f]));
    const isSettledSubmission = (row, flow) => {
      if (row.status !== 'queued' || row.ended === null) return false;
      if (!parse(row.data).submissionAccepted || !flow) return false;
      if (['completed', 'failed', 'cancelled'].includes(flow.outcome)) return true;
      return flow.operations.some(o => o.id !== row.id && !parse(o.data).submissionAccepted && ['succeeded', 'failed', 'cancelled'].includes(o.status) && o.started >= row.started - 5000);
    };
    let activeQueuedOperations = 0;
    let acceptedSubmissions = 0;
    for (const row of rows) {
      if (row.status !== 'queued') continue;
      if (isSettledSubmission(row, flowMap.get(row.workflow))) {
        acceptedSubmissions++;
        const m = grouped.get(row.module);
        if (m) { m.queued = Math.max(0, m.queued - 1); m.accepted++; }
      } else {
        activeQueuedOperations++;
      }
    }
    const modules = [...grouped.values()].map(({ durations, waits, ...m }) => ({ ...m, successRate: m.succeeded + m.failed ? m.succeeded / (m.succeeded + m.failed) : null, p95Ms: p95(durations), queueP95Ms: p95(waits) }));
    const unknownBreakdown = { total: 0, linkedToFinalResult: 0, serviceRestarted: 0, responseInterrupted: 0, streamIncomplete: 0, resultNotObserved: 0, unclassified: 0, queuedOperations: activeQueuedOperations, acceptedSubmissions, runningOperations: rows.filter(o => o.status === 'running').length };
    for (const row of rows.filter(o => o.status === 'unknown')) {
      unknownBreakdown.total++;
      const reason = parse(row.data).outcomeReason;
      const resolved = ['completed', 'failed', 'cancelled'].includes(flowMap.get(row.workflow)?.outcome);
      const bucket = !row.terminal && resolved ? 'linkedToFinalResult'
        : ({ service_restarted: 'serviceRestarted', response_interrupted: 'responseInterrupted', stream_incomplete: 'streamIncomplete', result_not_observed: 'resultNotObserved' })[reason] || 'unclassified';
      unknownBreakdown[bucket]++;
    }
    const measurement = { id: 'measurement', version: 2, zeroDurationFailureRecords: rows.filter(o => o.status === 'failed' && o.ended === o.started).length,
      note: '操作次数包含提交、处理步骤和重试，不能当作不同视频数。历史记录可能含重复失败，不改写历史。零耗时失败仅为待核查线索，不能自动认定全是重复。最终完成不代表成片满意。手动入库和片段转用不代表最终发布。修订为输入框变动次数，改稿只统计人工确认并成功输出的文案与初稿的差异。刷新与重试只是行为总量，未建立与等待原因的因果关系。阶段耗时由状态事件间隔估计，不是纯模型耗时或预计剩余时间。' };

    const phases = [...phaseMap.values()].map(({ durations, ...p }) => ({ ...p, p95Ms: p95(durations) }));
    const facts = [
      { id: 'workflows', ...flowStats }, { id: 'unknown_results', ...unknownBreakdown }, measurement,
      ...workflowByModule.map(m => ({ ...m, id: 'workflow_module:' + m.id })), { id: 'habits', ...habits },
      { id: 'profile_reuse', profilesUsedAcrossMultipleFlows: [...profileReuse.values()].filter(flows => flows.size > 1).length, note: '相同目标产品设置用于多个流程，不代表重复手工填写' },
      ...modules.map(m => ({ ...m, id: 'module:' + m.id })), ...stageStats, ...phases, ...cohortMap.values(),
    ];
    const earliestEvent = db.prepare('SELECT MIN(at) at FROM events').get().at;
    return { from, to, eventCoverageFrom: earliestEvent ? beijingDay(earliestEvent) : null, modules, stages: stageStats, phases, workflows: flowStats, workflowByModule, unknownBreakdown, measurement, habits, facts,
      recent: rows.slice(-40).reverse().map(row => ({ ...row, data: parse(row.data), stages: stageByOperation.get(row.id) || [] })),
      coverage: '最终结果按所选范围内同流程最新成品尝试统计，仅明确完成和最终失败计入流程成功率。未知与正常排队分别列示；旧版历史未知原因可能无法补回。仅统计接入后的关键操作。排队、取消及未知不计入接口成功率；整条流程完成需观测到明确成品结果。跨日或未带相同任务标识的重试可能无法关联。行为明细最多保留90天或最近10万条，更早的明细可能已清理；报告证据快照另行保留。播放/下载不代表满意，活跃时间和修订字符范围为估计值。' };
  }
  function enqueue(kind, from, to) {
    insightRange(from, to);
    const old = db.prepare("SELECT * FROM reports WHERE kind=? AND from_day=? AND to_day=? ORDER BY CASE WHEN status IN ('queued','running') THEN 0 ELSE 1 END,created DESC,rowid DESC LIMIT 1").get(kind, from, to);
    const key = kind === 'manual' ? `manual:${from}:${to}:${randomUUID()}` : `${kind}:${from}:${to}`;
    if (old && ['queued', 'running'].includes(old.status)) return old;
    if (kind !== 'manual' && old) return old;
    if (old && Date.now() - old.updated < 300000) throw new Error('相同范围的建议请间隔5分钟再生成');
    const today = beijingDay();
    const budget = db.prepare("SELECT count(*) n FROM reports WHERE kind='manual' AND created>=?").get(Date.parse(today + 'T00:00:00+08:00')).n;
    if (kind === 'manual' && budget >= 3) throw new Error('今日已达到3份手动分析上限，自动日报周报仍会正常运行');
    const now = Date.now();
    db.prepare("INSERT INTO reports(id,kind,from_day,to_day,status,created,updated) VALUES(?,?,?,?,'queued',?,?) ON CONFLICT(id) DO UPDATE SET status='queued',attempts=0,next_attempt=0,error='',updated=excluded.updated")
      .run(key, kind, from, to, now, now);
    return db.prepare('SELECT * FROM reports WHERE id=?').get(key);
  }
  function reportList(limit = 20, from = '', to = '') {
    return db.prepare("SELECT * FROM reports WHERE (?='' OR (from_day<=? AND to_day>=?)) ORDER BY updated DESC LIMIT ?").all(from, to, from, Math.max(1, Math.min(500, limit))).map(r => ({ ...r, snapshot: parse(r.snapshot), suggestions: db.prepare('SELECT * FROM suggestions WHERE report=? ORDER BY updated DESC').all(r.id).map(s => ({ ...s, content: parse(s.content) })) }));
  }
  function saveSuggestions(report, snapshot, output) {
    if (!Array.isArray(output?.suggestions) || output.suggestions.length > 5) throw new Error('建议返回格式无效');
    const facts = new Set(snapshot.facts.map(f => f.id));
    const items = output.suggestions.map(item => {
      if (!item || !Array.isArray(item.evidenceIds) || !item.evidenceIds.length || item.evidenceIds.some(id => !facts.has(id))) throw new Error('建议缺少可核查的证据');
      for (const key of ['title', 'impact', 'action', 'validation', 'existingCapability', 'gap', 'missingEvidence']) if (typeof item[key] !== 'string' || !item[key].trim()) throw new Error('建议字段不完整');
      return Object.fromEntries(['title', 'impact', 'action', 'validation', 'existingCapability', 'gap', 'missingEvidence', 'confidence', 'evidenceIds'].map(k => [k, k === 'evidenceIds' ? item[k].slice(0, 5) : k === 'confidence' ? (['high', 'medium', 'low'].includes(item[k]) ? item[k] : 'low') : String(item[k] || '').slice(0, 600)]));
    });
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const item of items) {
        // Repeated analysis keeps reviewed decisions rather than overwriting them.
        const existing = db.prepare('SELECT id FROM suggestions WHERE report=? AND json_extract(content,\'$.title\')=?').get(report.id, item.title);
        if (!existing) db.prepare('INSERT INTO suggestions(id,report,content,updated) VALUES(?,?,?,?)').run(randomUUID(), report.id, JSON.stringify(item), Date.now());
      }
      db.prepare("UPDATE reports SET status='ready',snapshot=?,error='',updated=? WHERE id=?").run(JSON.stringify({ ...snapshot, recent: undefined }), Date.now(), report.id);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function decide(id, decision, note) {
    if (!decisions.has(decision)) throw new Error('建议状态无效');
    if (!db.prepare('UPDATE suggestions SET decision=?,note=?,updated=? WHERE id=?').run(decision, String(note || '').slice(0, 1000), Date.now(), id).changes) throw new Error('建议不存在');
    return { ok: true };
  }
  function diagnosticExport(from, to) {
    const r = insightRange(from, to);
    const operations = db.prepare('SELECT * FROM operations WHERE started>=? AND started<? ORDER BY started DESC LIMIT 5000').all(r.start, r.end).reverse().map(o => ({ ...o, data: parse(o.data) }));
    const timeline = db.prepare("SELECT * FROM events WHERE at>=? AND at<? AND kind IN ('stage','retry','start','finish','link') ORDER BY at DESC LIMIT 10000").all(r.start, r.end).reverse().map(e => ({ ...e, data: parse(e.data) }));
    const activity = db.prepare("SELECT * FROM events WHERE at>=? AND at<? AND kind IN ('module_enter','text_revision','download','play','manual_save','clip_handoff') ORDER BY at DESC LIMIT 5000").all(r.start, r.end).reverse().map(e => ({ ...e, data: parse(e.data) }));
    const operationTotal = db.prepare('SELECT count(*) n FROM operations WHERE started>=? AND started<?').get(r.start, r.end).n;
    const timelineTotal = db.prepare("SELECT count(*) n FROM events WHERE at>=? AND at<? AND kind IN ('stage','retry','start','finish','link')").get(r.start, r.end).n;
    const activityTotal = db.prepare("SELECT count(*) n FROM events WHERE at>=? AND at<? AND kind IN ('module_enter','text_revision','download','play','manual_save','clip_handoff')").get(r.start, r.end).n;
    const reports = reportList(100, from, to);
    const reportTotal = db.prepare('SELECT count(*) n FROM reports WHERE from_day<=? AND to_day>=?').get(to, from).n;
    const reviewedTotal = db.prepare("SELECT count(*) n FROM suggestions WHERE decision<>'pending'").get().n;
    const reviewed = db.prepare("SELECT * FROM suggestions WHERE decision<>'pending' ORDER BY updated DESC LIMIT 200").all().map(s => ({ ...s, content: parse(s.content) }));
    return { summary: summary(from, to), operations, timeline, activity, reports, reviewedSuggestions: reviewed,
      completeness: { operationTotal, operationsIncluded: operations.length, timelineTotal, timelineIncluded: timeline.length, activityTotal, activityIncluded: activity.length, reportTotal, reportsIncluded: reports.length, reviewedSuggestionTotal: reviewedTotal, reviewedSuggestionsIncluded: reviewed.length, reviewedSuggestionLimit: 200, truncated: operationTotal > operations.length || timelineTotal > timeline.length || activityTotal > activity.length || reportTotal > reports.length || reviewedTotal > reviewed.length },
      omitted: ['原始音视频文件', '口播及输入全文', '密钥和登录信息', '逐次按键和屏幕截图', '活跃心跳逐条明细（已汇总）'],
    };
  }

  function prune(now = Date.now()) {
    const cutoff = now - 90 * 86400000;
    db.prepare('DELETE FROM events WHERE at<?').run(cutoff);
    db.prepare('DELETE FROM operations WHERE started<?').run(cutoff);
    db.prepare('DELETE FROM aliases WHERE at<?').run(cutoff);
    db.exec('DELETE FROM events WHERE id IN (SELECT id FROM events ORDER BY at DESC LIMIT -1 OFFSET 100000);');
  }
  return { db, ingest, summary, enqueue, reportList, saveSuggestions, decide, diagnosticExport, prune, close: () => db.close() };
}
