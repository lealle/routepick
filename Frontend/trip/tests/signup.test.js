import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('signup does not log submitted credentials or issued tokens', async () => {
  const source = readFileSync(new URL('../src/pages/SignUp/SignupComponent.jsx', import.meta.url), 'utf8');
  const start = source.indexOf('const handleSignup =');
  const end = source.indexOf('\n  };', start);
  const events = [];
  const capture = (...args) => events.push(args);
  const ctx = {
    isFormValid: true,
    formData: {email:'demo@example.invalid', password:'sentinel-in', confirmPassword:'sentinel-in', gender:'M', nickname:'demo'},
    console: { log:capture, error:capture },
    fetch: async () => ({ok:true, json:async () => ({access_token:'sentinel-out'})}),
    alert: () => {},
    navigate: path => { ctx.next = path; },
  };
  await vm.runInNewContext(source.slice(start, end) + '\n}; handleSignup({preventDefault(){}})', ctx);
  assert.equal(ctx.next, '/login');
  assert.equal(JSON.stringify(events).includes('sentinel-'), false, 'credential data logged');
});

test('login saves the returned user and does not log failed request data', async () => {
  const source = readFileSync(new URL('../src/pages/Login/AuthContext.jsx', import.meta.url), 'utf8');
  const events = [];
  const values = new Map();
  const context = {
    console: { error: (...args) => events.push(args) },
    localStorage: { setItem: (key, value) => values.set(key, value) },
    setUser() {}, setIsLoggedIn() {},
    api: { post: async (url, body) => {
      assert.equal(url, '/sts/api/v1/auth/authenticate');
      if (body.password === 'sentinel-in') throw { config: { data: body } };
      return { data: { access_token: 'fixture', refresh_token: 'fixture-refresh', user_id: 7 } };
    }},
  };
  const login = vm.runInNewContext(source.slice(source.indexOf('const login ='),
    source.indexOf('const logout =')) + '\nlogin', context);
  assert.equal(await login('failed@example.invalid', 'sentinel-in'), false);
  assert.equal(values.size, 0);
  assert.equal(JSON.stringify(events).includes('sentinel-in'), false, 'request data logged');
  assert.equal(await login('tester@example.invalid', 'fixture'), true);
  assert.equal(JSON.parse(values.get('user')).memberId, 7);
  assert.equal(values.get('access_token'), 'fixture');
});
