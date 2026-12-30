// Raw bytes from ONE decompressed file. Call parser.startFile() before read().
// The same implementation runs in Node and the standalone browser application.
(() => {
  'use strict';
  const MAX_UNITS = 4 * 1024 * 1024;
  // One UTF-16 code unit takes at most 3 UTF-8 bytes, plus a BOM and trailing CR.
  const MAX_BYTES = 3 * MAX_UNITS + 4;
  const LF = 10, CR = 13;
  const HEADER = 512;
  const prefixDecoder = new TextDecoder('utf-8');
  // Restrict the shortcut to known, top-level Codex envelopes. A nested
  // payload.type can otherwise hide a real measurement in an unfamiliar layout.
  const prefix = /^\s*\{\s*(?:(?:"ordinal"\s*:\s*\d+|"timestamp"\s*:\s*(?:"[^"\\]*"|\d+))\s*,\s*)*"type"\s*:\s*"(response_item|event_msg|assistant|compacted)"/;
  const skipEvent = /^\s*,\s*"payload"\s*:\s*\{\s*"type"\s*:\s*"(?:item_completed|raw_response_completed|user_message|agent_message|task_started|task_complete|turn_aborted|thread_settings_applied|context_compacted)"/;
  function unneeded(bytes, codexOnly) {
    const header = prefixDecoder.decode(bytes.subarray(0, HEADER));
    const m = prefix.exec(header);
    if (!m) return false;
    return m[1] === 'response_item' || m[1] === 'compacted' || (m[1] === 'assistant' && codexOnly) ||
      (m[1] === 'event_msg' && skipEvent.test(header.slice(m[0].length)));
  }

  // The optional callback only gets the fields needed for an aggregate audit.
  // Never forward the original event, nested instructions, prompts or tool data.
  const scalar = (o, keys) => {
    const copy = {};
    for (const k of keys) {
      const v = o?.[k];
      if (typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)) copy[k] = v;
    }
    return copy;
  };
  const usage = v => scalar(v, ['input_tokens','cached_input_tokens','cache_write_input_tokens',
    'output_tokens','reasoning_output_tokens','total_tokens']);
  function auditEvent(e) {
    const p = e?.payload;
    if (!p || typeof p !== 'object') return;
    const out = scalar(e, ['timestamp','ordinal','type']);
    const a = scalar(p, ['id','thread_id','session_id','root_turn_id','turn_id','model']);
    if (e.type === 'session_meta') {
      Object.assign(a, scalar(p, ['cli_version','parent_thread_id','forked_from_id','thread_source',
        'subagent_history_start_ordinal']));
      if (typeof p.source === 'string') a.source = p.source;
      else if (p.source?.subagent || p.source?.sub_agent) a.source = 'subagent';
    } else if (e.type === 'turn_context') {
      Object.assign(a, scalar(p, ['effort']));
    } else if (e.type === 'token_usage_record') {
      Object.assign(a, scalar(p, ['response_id']));
      if (p.usage) a.usage = usage(p.usage);
      if (p.thread_token_usage) a.thread_token_usage = usage(p.thread_token_usage);
    } else if (e.type === 'event_msg' && p.type === 'token_count') {
      a.type = 'token_count';
      if (p.info) {
        a.info = {};
        for (const k of ['last_token_usage','total_token_usage']) {
          if (p.info[k]) a.info[k] = usage(p.info[k]);
        }
      }
      const r = p.rate_limits;
      if (r) {
        a.rate_limits = scalar(r, ['limit_id','plan_type']);
        for (const k of ['primary','secondary']) {
          if (r[k]) a.rate_limits[k] = scalar(r[k], ['used_percent','window_minutes','resets_at']);
        }
      }
    } else return;
    out.payload = a;
    return out;
  }

  async function read(chunks, parser, {onEvent, check, codexOnly = false} = {}) {
    const stats = {lines:0, bytes:0, oversized:0, oversizedIgnored:0, invalidUtf8:0,
      fastIgnored:0, maxLineBytes:0, example:false};
    const decoder = new TextDecoder('utf-8', { fatal:true });
    // A single bounded carry buffer. No list of subarrays referencing the
    // original chunks (the decompressor may reuse those buffers immediately).
    let carry = new Uint8Array(8192), used = 0, lineBytes = 0;
    function append(part) {
      lineBytes += part.length;
      const count = lineBytes > MAX_BYTES
        ? Math.max(0, Math.min(part.length, HEADER - used)) : part.length;
      if (!count) return;
      if (used + count > carry.length) {
        const grown = new Uint8Array(Math.min(MAX_BYTES, Math.max(carry.length * 2, used + count)));
        grown.set(carry.subarray(0, used));
        carry = grown;
      }
      carry.set(part.subarray(0, count), used);
      used += count;
    }
    function emit(data, n) {
      stats.lines++;
      stats.maxLineBytes = Math.max(stats.maxLineBytes, n);
      const oversize = () => {
        stats.oversized++;
        if (unneeded(data, codexOnly)) stats.oversizedIgnored++;
        parser.line(null);
      };
      if (n > MAX_BYTES) return oversize();
      if (data[n - 1] === CR) data = data.subarray(0, --n);
      if (n > HEADER && n <= MAX_UNITS && data[n - 1] === 125 && unneeded(data, codexOnly)) {
        stats.fastIgnored++;
        parser.line('');
        return;
      }
      let line;
      try { line = decoder.decode(data); }
      catch {
        stats.invalidUtf8++;
        parser.line('{'); // record one invalid row without replacement text
        return;
      }
      if (line.length > MAX_UNITS) return oversize();
      if (stats.lines === 1 || onEvent || codexOnly) {
        let event;
        try { event = JSON.parse(line); } catch { /* parser tracks malformed lines */ }
        if (stats.lines === 1 && event?.type === 'tracedelta_example' && event.synthetic === true) {
          stats.example = true;
        }
        if (codexOnly && event?.type === 'assistant') {
          stats.fastIgnored++;
          parser.line('');
          return;
        }
        if (onEvent && event) {
          const audit = auditEvent(event);
          if (audit) onEvent(audit);
        }
      }
      parser.line(line);
    }
    for await (const chunk of chunks) {
      check?.();
      if (!(chunk instanceof Uint8Array)) throw new TypeError('需要解压后的字节流');
      stats.bytes += chunk.byteLength;
      let start = 0;
      while (start < chunk.length) {
        const stop = chunk.indexOf(LF, start);
        if (stop < 0) {
          append(chunk.subarray(start));
          break;
        }
        const part = chunk.subarray(start, stop);
        if (!lineBytes) emit(part, part.length);
        else {
          append(part);
          emit(carry.subarray(0, used), lineBytes);
          used = lineBytes = 0;
        }
        start = stop + 1;
      }
    }
    check?.();
    if (lineBytes) emit(carry.subarray(0, used), lineBytes);
    return stats;
  }
  globalThis.TDReader = { read };
})();
