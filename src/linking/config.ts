export function getLinkConfig() {
  const clientId = process.env.CHZZK_CLIENT_ID?.trim();
  const clientSecret = process.env.CHZZK_CLIENT_SECRET?.trim();
  const redirectUri = process.env.CHZZK_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri) return undefined;
  const url = new URL(redirectUri);
  if (url.hash || url.search || url.username || url.password ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('CHZZK_REDIRECT_URI는 HTTPS URL이어야 합니다 (로컬 테스트는 HTTP 허용). 쿼리와 프래그먼트는 사용할 수 없습니다.');
  }
  const port = Number(process.env.LINK_PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('LINK_PORT가 올바르지 않습니다.');
  return { clientId, clientSecret, redirectUri, path: url.pathname, port, host: process.env.LINK_HOST?.trim() || '127.0.0.1' };
}
