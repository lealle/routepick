// dev/check-preview.mjs를 표준 입력으로 실행할 때 `--import`로 먼저 부르는 가짜 vite입니다(checkPreview.test.js 전용).
// 설정 해석은 실제 Vite가 하고, 서버 대신 esbuild로 묶은 실제 화면 소스를 돌려줍니다. 포트를 열지 않고 의존성 캐시를 만들거나 지우지 않습니다.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import { Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const { fault = {}, report } = JSON.parse(process.env.FAKE_VITE);
const root = pathToFileURL(process.cwd() + sep).href;
const work = mkdtempSync(join(tmpdir(), 'fake-vite-'));
const bundle = pathToFileURL(join(work, 'page.mjs')).href;
const seen = { fetches: [] };
process.on('exit', () => {
  rmSync(work, { recursive: true, force: true });
  writeFileSync(report, JSON.stringify(seen));
});
// 검사가 스스로 막지 않아도 테스트에서는 포트나 연결이 실제로 열리지 않습니다.
Server.prototype.listen = Socket.prototype.connect = () => { throw new Error('blocked by the test only'); };
globalThis.fetch = async (url) => { seen.fetches.push(String(url)); throw new Error('no network in tests'); };

registerHooks({
  resolve(specifier, context, next) {
    // 표준 입력으로 받은 검사만 가짜를 씁니다. 플러그인은 실제 vite를 씁니다.
    if (specifier === 'vite' && /\[eval\d*\]$/.test(context.parentURL)) return { url: import.meta.url, shortCircuit: true };
    // 묶은 파일은 임시 폴더에 있으므로 패키지는 프로젝트에서 찾습니다. 그래야 검사와 화면이 같은 React를 씁니다.
    return next(specifier, context.parentURL === bundle ? { ...context, parentURL: root } : context);
  },
});

export async function createServer(options) {
  const [vite, { build }] = await Promise.all([import('vite'), import('esbuild')]);
  // 개인 .env 파일은 읽지 않습니다. 프로세스 환경 변수의 VITE_ 값은 실제처럼 들어갑니다.
  const config = await vite.resolveConfig({ ...options, envDir: false, logLevel: 'silent' }, 'serve');
  const shared = await vite.resolveConfig({ mode: 'docker', envDir: false, logLevel: 'silent' }, 'serve');
  Object.assign(seen, {
    cacheDir: config.cacheDir, sharedCacheDir: shared.cacheDir, closed: false,
    middlewareMode: config.server.middlewareMode, opensWebSocket: config.server.ws !== false,
  });
  // 실제 Vite처럼 캐시 폴더에 파일을 남겨 뒷정리를 확인합니다. 공용 캐시면 건드리지 않습니다.
  if (config.cacheDir !== shared.cacheDir) mkdirSync(join(config.cacheDir, 'deps'), { recursive: true });
  if (fault.listen) http.createServer().listen(0);
  if (fault.connect) http.get('http://127.0.0.1:9');

  return {
    config,
    async ssrLoadModule(url) {
      const env = {
        ...config.env, SSR: true, ROUTEPICK_LOCAL_API: JSON.parse(config.define['import.meta.env.ROUTEPICK_LOCAL_API']),
      };
      let edited = !fault.file;
      await build({
        entryPoints: [join(process.cwd(), url)], outfile: join(work, 'page.mjs'), bundle: true, format: 'esm', platform: 'node',
        // 검사와 같은 인스턴스를 써야 하는 패키지만 밖에 둡니다. 나머지는 Node가 바로 읽지 못하는 것이 있어 함께 묶습니다.
        external: ['react', 'react-dom', 'react-router-dom'], mainFields: ['module', 'main'],
        banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(root)});` },
        jsx: 'automatic', logLevel: 'silent', define: { 'import.meta.env': JSON.stringify(env) },
        loader: { '.css': 'empty', '.png': 'empty', '.svg': 'empty' },
        plugins: [{
          name: 'source',
          setup({ onLoad }) {
            onLoad({ filter: /[\\/]src[\\/].*\.jsx?$/ }, async ({ path }) => {
              const id = path.replaceAll('\\', '/');
              for (const plugin of options.plugins ?? []) {
                const contents = await plugin.load?.(id);
                if (contents) return { contents, loader: 'jsx' };
              }
              let contents = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
              if (fault.file && id.endsWith(`/src/${fault.file}`)) {
                if (contents.split(fault.from).length !== 2) throw new Error(`fault target not found: ${fault.from}`);
                contents = contents.replace(fault.from, () => fault.to);
                edited = true;
              }
              return { contents, loader: 'jsx' };
            });
          },
        }],
      });
      if (!edited) throw new Error(`fault file not loaded: ${fault.file}`);
      return import(bundle);
    },
    async close() { seen.closed = true; },
  };
}
