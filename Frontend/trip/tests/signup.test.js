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
