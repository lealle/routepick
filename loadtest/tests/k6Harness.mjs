// k6 스크립트를 k6와 네트워크 없이 실행하는 가짜 환경. 시간은 가상이며 응답은 테스트가 준 server가 만든다.
// 확인하지 못하는 것: k6 엔진 자체, 실제 동시성, 실제 응답 시간.
import { readFileSync } from 'node:fs';

/** 서버가 돌려줄 응답. body가 문자열이면 JSON이 아닌 본문이다. */
export const reply = (status, body = null, { headers = {}, ms = 20 } = {}) => ({ status, body, headers, ms });

const seconds = (text = '0s') => {
  const [, value, unit] = /^(\d+)(s|m)$/.exec(text);
  return Number(value) * (unit === 'm' ? 60 : 1);
};

function load(file, env, runtime) {
  let source = readFileSync(file, 'utf8');
  // 스크립트가 실제로 import한 이름만 넣는다. 빠뜨린 import는 ReferenceError로 드러난다.
  const names = {};
  source = source.replace(/^import\s+(\w+|\{[^}]*\})\s+from\s+'([^']+)';?/gm, (_, what, module) => {
    if (!runtime.modules[module]) throw new Error(`모르는 모듈: ${module}`);
    if (what.startsWith('{')) {
      for (const name of what.slice(1, -1).split(',').map((n) => n.trim()).filter(Boolean)) {
        if (!(name in runtime.modules[module])) throw new Error(`${module}에 ${name}이 없음`);
        names[name] = runtime.modules[module][name];
      }
    } else names[what] = runtime.modules[module].default;
    return '';
  });
  const exported = [...source.matchAll(/^export\s+(?:const|function)\s+(\w+)/gm)].map((m) => m[1]);
  source = source
    .replace(/^export default function\s*\(/m, 'const __default = function (')
    .replace(/^export\s+/gm, '')
    .replace(/\b__VU\b/g, '__k6.vu');
  const hasDefault = source.includes('const __default');
  const body = `'use strict';\n${source}\n;return { ${exported.join(', ')}${hasDefault ? ', default: __default' : ''} };`;
  return new Function(...Object.keys(names), '__ENV', '__k6', 'console', body)(
    ...Object.values(names), env, runtime.state, { log: (line) => runtime.logs.push(String(line)) });
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const low = Math.floor(rank);
  return sorted[low] + (sorted[Math.ceil(rank)] - sorted[low]) * (rank - low);
}

function judge(samples, selector, expression) {
  const [, name, tagText] = /^([^{]+)(?:\{(.*)\})?$/.exec(selector);
  const tags = (tagText || '').split(',').filter(Boolean).map((t) => t.split(':'));
  const values = samples.filter((s) => s.name === name && tags.every(([k, v]) => String(s.tags[k]) === v)).map((s) => s.value);
  const [, stat, p, op, limit] = /^(rate|count|p\((\d+)\))\s*(<=|>=|==|<|>)\s*([\d.]+)$/.exec(expression);
  // k6 버전에 따라 표본이 없는 기준은 건너뛴다. 불리한 쪽인 "통과"로 보고, 다른 기준이 잡는지 본다.
  if (values.length === 0) return true;
  const sum = values.reduce((a, b) => a + b, 0);
  const actual = stat === 'count' ? sum : stat === 'rate' ? sum / values.length : percentile(values, Number(p));
  return { '<': actual < limit, '<=': actual <= limit, '>': actual > limit, '>=': actual >= limit, '==': actual === Number(limit) }[op];
}

/** 스크립트를 실행하고 기준 판정, 요청 목록, 지표 표본을 돌려준다. */
export function runK6(file, { env, server, iterations = 3, maxVus = Infinity }) {
  const samples = [];
  const requests = [];
  const logs = [];
  const state = { vu: 0, now: 0, scenario: 'setup' };
  const add = (name, value, tags = {}) => samples.push({ name, value: Number(value), tags: { scenario: state.scenario, ...tags } });

  const request = (method) => (url, ...rest) => {
    const [payload, params = {}] = method === 'POST' ? rest : [null, ...rest];
    const answer = server({ method, url, payload, headers: params.headers || {}, now: state.now, scenario: state.scenario });
    requests.push({ method, url, status: answer.status, scenario: state.scenario });
    state.now += answer.ms / 1000;
    const tags = params.tags || {};
    add('http_req_duration', answer.ms, tags);
    add('http_req_failed', answer.status < 200 || answer.status >= 400, tags);
    const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    return {
      status: answer.status,
      headers: answer.headers,
      timings: { duration: answer.ms },
      json(path) {
        const parsed = JSON.parse(text); // k6도 JSON이 아니면 예외를 던진다
        return path === undefined ? parsed : path.split('.').reduce((value, key) => value?.[key], parsed);
      },
    };
  };
  const metric = class { constructor(name) { this.name = name; } add(value, tags) { add(this.name, value, tags); } };
  const runtime = {
    state, logs,
    modules: {
      'k6/http': { default: { get: request('GET'), post: request('POST') } },
      'k6': {
        sleep: (s) => { state.now += s; },
        check: (value, checks) => Object.values(checks).map((fn) => { const ok = Boolean(fn(value)); add('checks', ok); return ok; }).every(Boolean),
      },
      'k6/metrics': { Counter: metric, Rate: metric, Trend: metric },
    },
  };

  const result = { samples, requests, logs, error: null, failedThresholds: [] };
  let script;
  let data;
  try {
    script = load(file, env, runtime);
    data = script.setup?.();
  } catch (error) {
    return { ...result, passed: false, error }; // 시작 단계의 예외는 k6도 실패로 끝낸다
  }

  const scenarios = Object.entries(script.options.scenarios || { default: { stages: script.options.stages } });
  scenarios.sort(([, a], [, b]) => seconds(a.startTime) - seconds(b.startTime));
  for (const [name, scenario] of scenarios) {
    const peak = scenario.vus ?? Math.max(...scenario.stages.map((s) => s.target));
    for (let vu = 1; vu <= Math.min(peak, maxVus); vu++) {
      Object.assign(state, { vu, scenario: name, now: seconds(scenario.startTime) });
      for (let i = 0; i < (scenario.iterations ?? iterations); i++) {
        try { script[scenario.exec || 'default'](data); } catch (error) { logs.push(`iteration error: ${error.message}`); }
        add('iterations', 1);
      }
    }
  }
  for (const [selector, expressions] of Object.entries(script.options.thresholds || {})) {
    for (const expression of expressions) if (!judge(samples, selector, expression)) result.failedThresholds.push(`${selector} ${expression}`);
  }
  return { ...result, passed: result.failedThresholds.length === 0 };
}

export const total = (run, name) => run.samples.filter((s) => s.name === name).reduce((sum, s) => sum + s.value, 0);
