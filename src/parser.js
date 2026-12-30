// TraceDelta · 输入仅限用户选择的 JSONL。每一行只提取白名单字段。
(() => {
  'use strict';
  const UNKNOWN = '未知';
  const MAX_LINE = 4 * 1024 * 1024;
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const label = (value, limit = 256) => {
    if (typeof value !== 'string' || value.length > limit) return '';
    return value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  };
  const total = u => u.input + u.read + u.write + u.output;
  const tuple = u => [u.input, u.read, u.write, u.output];
  const same = (a, b) => a.input === b.input && a.read === b.read &&
    a.write === b.write && a.output === b.output;

  function timestamp(value) {
    if (Number.isSafeInteger(value)) {
      const ms = value < 1e11 ? value * 1000 : value;
      return ms >= 0 && ms < 253402300800000 ? ms : NaN;
    }
    if (typeof value !== 'string' || value.length > 64 ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/i.test(value)) return NaN;
    const date = value.slice(0, 10);
    const day = Date.parse(date);
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return NaN;
    return Date.parse(value);
  }

  // Codex 的 input 含缓存读取，output 已含 reasoning。Claude 的三种输入互斥。
  function usage(raw, claude = false) {
    if (!object(raw)) return null;
    const readKey = claude ? 'cache_read_input_tokens' : 'cached_input_tokens';
    const keys = ['input_tokens', readKey, 'output_tokens'];
    if (claude) keys.push('cache_creation_input_tokens');
    if (!keys.some(k => Object.hasOwn(raw, k))) return null;
    for (const k of keys) {
      if (Object.hasOwn(raw, k) && (!Number.isSafeInteger(raw[k]) || raw[k] < 0)) return null;
    }
    const read = raw[readKey] ?? 0;
    const input = (raw.input_tokens ?? 0) - (claude ? 0 : read);
    const write = claude ? raw.cache_creation_input_tokens ?? 0 : 0;
    const output = raw.output_tokens ?? 0;
    const u = { input, read, write, output };
    return input >= 0 && Number.isSafeInteger(total(u)) ? u : null;
  }

  const threadId = p => label(p.id) || label(p.thread_id) || label(p.session_id);
  const reasoning = raw => Number.isSafeInteger(raw?.reasoning_output_tokens) &&
    raw.reasoning_output_tokens >= 0 && raw.reasoning_output_tokens <= (raw.output_tokens || 0)
    ? raw.reasoning_output_tokens : 0;
  function identify(p) {
    const src = p.source;
    const sub = src?.subagent ?? src?.sub_agent;
    const parent = label(p.parent_thread_id) || label(sub?.thread_spawn?.parent_thread_id) ||
      label(sub?.parent_thread_id);
    const firstOrdinal = Number.isSafeInteger(p.subagent_history_start_ordinal)
      && p.subagent_history_start_ordinal > 0 ? p.subagent_history_start_ordinal : 0;
    const review = p.thread_source === 'guardian_review' || src === 'guardian_review'
      || sub === 'guardian_review' || sub?.guardian_review != null || src?.guardian_review != null;
    const child = parent || firstOrdinal || sub != null || [p.thread_source, src].some(
      v => v === 'subagent' || v === 'sub_agent');
    return { session: threadId(p), role: review ? 'review' : child ? 'subagent' : 'main',
      version: label(p.cli_version), project: label(p.cwd, 4096), model: label(p.model),
      firstOrdinal, parent };
  }

  function create({ detail = false } = {}) {
    const stats = { lines: 0, invalid: 0, ignored: 0, duplicates: 0,
      oversized: 0, resets: 0, shadowed: 0, inheritedHeaders: 0, inheritedRows: 0 };
    const headers = new Map();
    const limits = [];
    const limitKeys = new Set();
    const claude = new Map();
    const direct = new Map();
    const snapshots = new Map();
    const seenSnapshots = new Set();
    let file = 0;
    let context = {};
    let result;

    function startFile() {
      context = {};
      file++;
    }

    function addClaude(event) {
      const message = event.message;
      if (!object(message) || message.usage == null || message.model === '<synthetic>') {
        stats.ignored++;
        return;
      }
      const time = timestamp(event.timestamp);
      const u = usage(message.usage, true);
      if (!u || !Number.isFinite(time)) { stats.invalid++; return; }
      const session = label(event.sessionId) || UNKNOWN;
      const model = label(message.model) || UNKNOWN;
      const req = label(event.requestId);
      const msg = label(message.id);
      const key = JSON.stringify(req || msg ? [req, msg] : [session, time, model, ...tuple(u)]);
      const prev = claude.get(key);
      if (prev) {
        stats.duplicates++;
        // 一次响应有多行快照，末行可能反而全为 0。只选总量最大的完整快照。
        if (total(prev) >= total(u)) return;
      }
      if (total(u) === 0) { stats.ignored++; return; }
      claude.set(key, {
        provider: 'Claude Code', time, model, version: label(event.version) || UNKNOWN,
        project: label(event.cwd, 4096) || UNKNOWN, session,
        agent: event.isSidechain === true || event.isSubagent === true || !!label(event.agentId),
        ...u
      });
    }

    function meta(p) {
      context = identify(p);
      // 按真实线程 ID 留一份最明确的身份。切换文件只清空当前上下文。
      // 除子代理外，普通 fork 也可能有 forked_from_id，所以它本身不是判断依据。
      if (!context.session) return;
      const prev = headers.get(context.session);
      const rank = { main: 0, subagent: 1, review: 2 };
      if (!prev || rank[context.role] > rank[prev.role] ||
        (prev.role === context.role && !prev.parent && context.parent)) {
        headers.set(context.session, { ...context });
      }
    }

    function inherited(event, p) {
      // 子代理日志第 0 行是自己的头，复制的父级历史中可能再次出现 session_meta。
      // 必须在更新 context 前判断。显式的序号 0 则允许合并日志切换到另一真实会话。
      const header = event.type === 'session_meta';
      const ordinal = Number.isSafeInteger(event.ordinal) && event.ordinal >= 0;
      let skip = false;
      if (header && !context.started && context.parent && context.parent === threadId(p)) {
        // 部分分叉副本沿用原头的 ordinal=0。明确的父线程 ID 优先。
        skip = true;
      } else if (header && ordinal && event.ordinal === 0) {
        return false;
      } else if (context.firstOrdinal && ordinal) {
        skip = event.ordinal < context.firstOrdinal;
        if (!skip) context.inCopy = false;
      } else if (context.session && context.role !== 'main' && !context.started) {
        // 缺失 ordinal 时只使用显式 ID 或紧随子头、处于声明的历史段的头。
        // 不能按保留下来的行号猜测序号，读取器可能已跳过正文。
        if (header) {
          skip = !!context.firstOrdinal;
        } else {
          const thread = label(p.thread_id);
          if (thread === context.session) context.inCopy = false;
          skip = !!((thread && thread === context.parent) ||
            (context.inCopy && thread && thread !== context.session));
        }
      }
      if (skip) {
        if (header) { stats.inheritedHeaders++; context.inCopy = true; }
        else stats.inheritedRows++;
      }
      return skip;
    }

    function collectLimits(p, time, session, ctx) {
      const r = p.rate_limits;
      if (!detail || !Number.isFinite(time) || !object(r) ||
        (r.limit_id != null && r.limit_id !== 'codex')) return;
      for (const w of [r.primary, r.secondary]) {
        if (!object(w)) continue;
        const minutes = w.window_minutes, used = w.used_percent, reset = timestamp(w.resets_at);
        if (!Number.isSafeInteger(minutes) || minutes <= 0 || !Number.isFinite(used) ||
            used < 0 || !Number.isFinite(reset)) continue;
        const key = JSON.stringify([time, minutes, used, reset, session]);
        if (limitKeys.has(key)) continue;
        limitKeys.add(key);
        limits.push({ time, minutes, used, reset, session, role: ctx.role || 'main',
          model: label(p.model) || ctx.model });
      }
    }

    function resolveRole(session, model, fallback) {
      if (model === 'codex-auto-review') return 'review';
      return headers.get(session)?.role || fallback || 'main';
    }

    function finalize(row) {
      let role = row.agent ? 'subagent' : 'main';
      if (row.provider === 'Codex') {
        const meta = headers.get(row.session);
        if (meta) {
          if (row.project === UNKNOWN && meta.project) row.project = meta.project;
          if (row.model === UNKNOWN && meta.model) row.model = meta.model;
          if (row.version === UNKNOWN && meta.version) row.version = meta.version;
          if (detail && !row.parent && meta.parent) row.parent = meta.parent;
        }
        role = resolveRole(row.session, row.model, row.role);
        row.agent = role !== 'main';
      }
      // 默认保留 v1.0 的可枚举白名单，UI 直接读 role；完整分析显式启用 detail。
      Object.defineProperty(row, 'role', { value: role, enumerable: detail });
    }

    function addCodex(event, p, isRecord) {
      const info = p.info;
      const time = timestamp(event.timestamp);
      const thread = label(p.thread_id) || context.session || label(p.session_id);
      const ctx = thread && context.session && thread !== context.session
        ? (headers.get(thread) || {}) : context;
      collectLimits(p, time, thread, ctx);
      if (!isRecord && info == null) { stats.ignored++; return; }
      context.started = true;
      const last = isRecord ? usage(p.usage) : usage(info.last_token_usage);
      const cumulative = !isRecord && info.total_token_usage != null
        ? usage(info.total_token_usage) : null;
      if (!Number.isFinite(time) || (!last && !cumulative) ||
          (!isRecord && ((info.total_token_usage != null && !cumulative) ||
            (info.last_token_usage != null && !last)))) {
        stats.invalid++;
        return;
      }
      // 无线程 ID 的不同文件不能共用累计基线。若截取的日志先出现快照，
      // 直到逐响应记录才给出 ID，将同文件这段快照关联回对应线程。
      const anonymous = 'f:' + file;
      const group = thread ? 's:' + thread : anonymous;
      if (thread && !context.session) {
        context.session = thread;
        if (snapshots.has(anonymous)) {
          if (!snapshots.has(group)) snapshots.set(group, []);
          const target = snapshots.get(group);
          for (const item of snapshots.get(anonymous)) {
            item.row.session = thread;
            target.push(item);
          }
          snapshots.delete(anonymous);
        }
      }
      const row = {
        provider: 'Codex', time, model: label(p.model) || label(info?.model) || ctx.model || UNKNOWN,
        version: label(p.cli_version) || ctx.version || UNKNOWN,
        project: label(p.cwd, 4096) || ctx.project || UNKNOWN,
        session: thread || UNKNOWN, role: ctx.role || 'main'
      };
      if (detail) {
        row.turn = label(p.turn_id) || ctx.turn || '';
        row.root = label(p.root_turn_id) || ctx.root || row.turn;
        row.parent = ctx.parent || '';
        row.effort = label(p.effort) || ctx.effort || UNKNOWN;
        row.reasoning = reasoning(isRecord ? p.usage : info.last_token_usage);
        if (isRecord && label(p.response_id, 512)) row.response = label(p.response_id, 512);
      }
      if (isRecord) {
        if (total(last) === 0) { stats.ignored++; return; }
        const id = label(p.response_id, 512);
        const key = JSON.stringify(id ? [id] : [thread, time, row.model, ...tuple(last)]);
        if (direct.has(key)) { stats.duplicates++; return; }
        direct.set(key, { group, row: { ...row, ...last } });
        return;
      }
      const key = JSON.stringify([thread, time, cumulative !== null, ...tuple(cumulative || last)]);
      if (seenSnapshots.has(key)) { stats.duplicates++; return; }
      seenSnapshots.add(key);
      if (!snapshots.has(group)) snapshots.set(group, []);
      snapshots.get(group).push({ row, cumulative, last,
        cumulativeReasoning: detail ? reasoning(info.total_token_usage) : 0 });
    }

    function line(raw) {
      stats.lines++;
      // 分块读取器可用 null 通知此行已在拼接前截断。
      if (raw === null || (typeof raw === 'string' && raw.length > MAX_LINE)) {
        stats.oversized++;
        stats.invalid++;
        return;
      }
      if (typeof raw !== 'string') { stats.invalid++; return; }
      raw = raw.trim();
      if (!raw) { stats.ignored++; return; }
      let event;
      try { event = JSON.parse(raw); } catch { stats.invalid++; return; }
      if (!object(event)) { stats.invalid++; return; }
      if (event.type === 'assistant') { addClaude(event); return; }
      const p = event.payload;
      if (!object(p)) { stats.ignored++; return; }
      if (inherited(event, p)) { stats.ignored++; return; }
      if (event.type === 'session_meta') meta(p);
      else if (event.type === 'turn_context') {
        context.model = label(p.model) || context.model;
        context.project = label(p.cwd, 4096) || context.project;
        if (detail) {
          context.turn = label(p.turn_id);
          context.root = label(p.root_turn_id);
          context.effort = label(p.effort);
        }
      } else if (event.type === 'token_usage_record' ||
                 (event.type === 'event_msg' && p.type === 'token_count')) {
        addCodex(event, p, event.type === 'token_usage_record');
        return;
      }
      stats.ignored++;
    }

    function finish() {
      if (result) return result;
      const rows = Array.from(claude.values());
      const modern = new Set();
      for (const { group, row } of direct.values()) {
        modern.add(group);
        rows.push(row);
      }
      for (const [group, events] of snapshots) {
        // 同一线程只用一套账，逐响应记录优先。混合版本或残缺文件可能漏记旧段。
        if (modern.has(group)) {
          stats.shadowed += events.length;
          stats.duplicates += events.length;
          continue;
        }
        events.sort((a, b) => a.row.time - b.row.time);
        let prev = null, prevReasoning = 0;
        for (const { row, cumulative, last, cumulativeReasoning } of events) {
          let u = last;
          if (cumulative) {
            if (prev && same(prev, cumulative)) { stats.duplicates++; continue; }
            const reset = prev && (prev.input > cumulative.input || prev.read > cumulative.read ||
                                   prev.output > cumulative.output);
            if (reset) stats.resets++;
            // 优先用本次值，防止残缺日志把先前整段累计归到第一条记录上。
            if (!u) {
              u = !prev || reset ? cumulative : {
                input: cumulative.input - prev.input,
                read: cumulative.read - prev.read,
                write: 0, output: cumulative.output - prev.output
              };
            }
            if (detail && !last) {
              const diff = cumulativeReasoning - (reset ? 0 : prevReasoning);
              row.reasoning = diff >= 0 && diff <= u.output ? diff : 0;
            }
            prev = cumulative;
            prevReasoning = cumulativeReasoning;
          } else {
            if (detail) prevReasoning += row.reasoning;
            // 仅有本次值时仍需推进基线，避免下个累计量重复计算。
            prev = prev ? { input: prev.input + u.input, read: prev.read + u.read,
              write: 0, output: prev.output + u.output } : u;
          }
          if (total(u) === 0) { stats.ignored++; continue; }
          rows.push({ ...row, ...u });
        }
      }
      rows.forEach(finalize);
      rows.sort((a, b) => a.time - b.time);
      if (detail) {
        for (const w of limits) {
          w.role = resolveRole(w.session, w.model, w.role);
          delete w.model;
          delete w.session;
        }
        limits.sort((a, b) => a.time - b.time);
      }
      headers.clear();
      limitKeys.clear();
      claude.clear();
      direct.clear();
      snapshots.clear();
      seenSnapshots.clear();
      context = {};
      result = detail ? { rows, stats, limits } : { rows, stats };
      return result;
    }
    return { startFile, line, finish };
  }
  globalThis.TDParser = { create };
})();
