// A-6 호스팅 플랫폼 감지 (문서 3-5절 (1) 플랫폼 예외 처리)
// 응답 헤더와 도메인으로 알아본다. 사용자가 헤더를 바꿀 수 없는 플랫폼이면 헤더 이슈를 점수에서 뺀다 (platformControlled).
export interface Platform {
  id: string;
  name: string;
  fixable: boolean; // 설정 파일로 응답 헤더를 바꿀 수 있는지
  guide: string;
}

export function detectPlatform(headers: Headers, hostname: string): Platform | undefined {
  const server = headers.get('server') ?? '';
  const host = hostname.toLowerCase();
  const has = (h: string) => headers.has(h);
  if (/^vercel$/i.test(server) || has('x-vercel-id'))
    return { id: 'vercel', name: 'Vercel', fixable: true, guide: 'vercel.json의 "headers" 항목이나 next.config의 headers()로 설정할 수 있습니다.' };
  if (/netlify/i.test(server) || has('x-nf-request-id'))
    return { id: 'netlify', name: 'Netlify', fixable: true, guide: '배포 폴더의 _headers 파일이나 netlify.toml의 [[headers]]로 설정할 수 있습니다.' };
  if (host.endsWith('.pages.dev'))
    return { id: 'cloudflare-pages', name: 'Cloudflare Pages', fixable: true, guide: '배포 폴더의 _headers 파일로 설정할 수 있습니다.' };
  if (host.endsWith('.web.app') || host.endsWith('.firebaseapp.com'))
    return { id: 'firebase', name: 'Firebase Hosting', fixable: true, guide: 'firebase.json의 hosting.headers로 설정할 수 있습니다.' };
  if (/^github\.com$/i.test(server) || host.endsWith('.github.io'))
    return { id: 'github-pages', name: 'GitHub Pages', fixable: false, guide: '응답 헤더를 직접 바꿀 수 없습니다. 헤더가 필요하면 Cloudflare 같은 앞단 서비스를 두거나 다른 호스팅으로 옮겨야 합니다.' };
  if (has('x-wix-request-id') || /pepyaka/i.test(server))
    return { id: 'wix', name: 'Wix', fixable: false, guide: 'Wix가 응답 헤더를 관리하므로 직접 바꿀 수 없습니다.' };
  if (/squarespace/i.test(server))
    return { id: 'squarespace', name: 'Squarespace', fixable: false, guide: 'Squarespace가 응답 헤더를 관리하므로 직접 바꿀 수 없습니다.' };
  if (has('x-shopid') || has('x-shopify-stage'))
    return { id: 'shopify', name: 'Shopify', fixable: false, guide: 'Shopify가 응답 헤더를 관리하므로 직접 바꿀 수 없습니다.' };
  if (host.endsWith('.tistory.com'))
    return { id: 'tistory', name: 'Tistory', fixable: false, guide: 'Tistory가 응답 헤더를 관리하므로 직접 바꿀 수 없습니다.' };
  return undefined;
}
