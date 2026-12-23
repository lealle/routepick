// 로그인이 필요해 로그인 화면으로 보낼 때 보던 주소를 함께 보내고, 로그인한 뒤 그 화면으로 돌아갑니다.
const HOME = '/';
const SKIP = ['/', '/login', '/signup']; // 돌아올 필요가 없거나, 돌아오면 다시 로그인을 묻는 화면
const BASE = 'http://app.invalid';

/** 앱 안의 주소만 돌려줍니다. 브라우저와 같은 규칙으로 읽어 '//다른사이트', '/\다른사이트'도 거릅니다. */
function appPath(next) {
  if (!next?.startsWith('/') || !URL.canParse(next, BASE)) return HOME;
  const url = new URL(next, BASE);
  return url.origin === BASE && !SKIP.includes(url.pathname) ? url.pathname + url.search + url.hash : HOME;
}

/** 로그인한 뒤 갈 주소. search는 로그인·가입 화면 주소의 '?next=...'입니다. */
export const returnPath = (search) => appPath(new URLSearchParams(search ?? '').get('next'));

/** 화면 주소에 돌아갈 주소를 붙입니다. 예: withReturn('/signup', '/mytravel') */
export const withReturn = (screen, path) => (path === HOME ? screen : `${screen}?next=${encodeURIComponent(path)}`);

/** 지금 보는 화면(location)으로 돌아오는 로그인 주소. */
export const loginPath = (location) =>
  withReturn('/login', appPath(location?.pathname && location.pathname + (location.search ?? '')));
