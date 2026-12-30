// Synthetic fixtures only. No prompts, local files, or account data are read.
(() => {
  'use strict';
  globalThis.TDDemo = () => {
    const main = [], children = [], codex = [];
    const claudeCalls = [14, 18, 16, 20, 15, 17, 12, 17, 22, 19, 27, 18, 23, 14];
    const codexCalls = [16, 12, 20, 18, 14, 17, 15, 18, 13, 22, 28, 16, 24, 19];
    const projects = ['atlas', 'ember', 'orbit'];
    let seed = 971;
    const rand = n => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n);

    for (let day = 0; day < 14; day++) {
      const later = day >= 7;
      const peak = day === 10;
      const time = minute => new Date(Date.UTC(2026, 11, day + 1, 8, minute)).toISOString();
      const path = offset => '/demo/' + projects[(day % 7 + offset) % 3];
      const sessionId = 'sample-claude-' + day;

      for (let i = 0; i < claudeCalls[day]; i++) {
        const child = i % (peak ? 2 : later ? 3 : 5) === 1;
        const key = day + '-' + i;
        const usage = {
          input_tokens: 250 + rand(500) + (later ? 180 : 0) + (child ? 160 : 0),
          cache_creation_input_tokens: i % 4 === 3 ? 0 :
            120 + rand(540) + (later ? 370 : 0) + (child ? (peak ? 3700 : 850) : 0),
          cache_read_input_tokens: 4200 + rand(11200) + (child ? 2300 : 0),
          output_tokens: 110 + rand(850)
        };
        const row = {
          type: 'assistant', timestamp: time(i * 8 + 1), cwd: path(0), sessionId,
          version: later ? '2.1.101' : '2.1.100', isSidechain: child,
          ...(child ? {agentId: 'sample-sub-' + day + '-' + (i % 3)} : {}),
          requestId: 'req_demo_' + key,
          message: {
            id: 'msg_demo_' + key, role: 'assistant', type: 'message',
            model: child ? 'claude-sonnet-4-6' : 'claude-opus-4-6', usage
          }
        };
        (child ? children : main).push(row);
        if (i === 2 && day % 4 === 0) main.push(row);
      }

      const cwd = path(1);
      const model = 'gpt-5.4';
      codex.push({type: 'session_meta', timestamp: time(0), payload: {
        id: 'sample-codex-' + day, cwd, source: 'cli', cli_version: later ? '0.172.0' : '0.171.0'
      }});
      const totals = {};
      for (let i = 0; i < codexCalls[day]; i++) {
        codex.push({type: 'turn_context', timestamp: time(i * 8 + 2), payload: {model, cwd}});
        // Codex includes cached input in input_tokens and reasoning in output_tokens.
        const cached = 4096 + 128 * rand(100);
        const input = cached + 330 + rand(660) + (later ? 310 : 0) + (peak ? 650 : 0);
        const output = 200 + rand(880);
        const usage = {
          input_tokens: input, cached_input_tokens: cached,
          output_tokens: output, reasoning_output_tokens: rand(output),
          total_tokens: input + output
        };
        for (const k in usage) totals[k] = (totals[k] || 0) + usage[k];
        codex.push({type: 'event_msg', timestamp: time(i * 8 + 4), payload: {
          type: 'token_count', info: {last_token_usage: usage, total_token_usage: {...totals}}
        }});
      }
    }
    const lines = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
    return {
      'claude-main.jsonl': lines(main),
      'claude-subagents.jsonl': lines(children),
      'codex-cli.jsonl': lines(codex)
    };
  };
})();
