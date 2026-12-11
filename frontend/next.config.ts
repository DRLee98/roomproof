// Next.js 설정. 화면은 같은 출처의 /api를 부르고, Next가 백엔드(Spring)로 넘긴다.
// 웹소켓은 프록시를 거치지 않고 백엔드에 바로 붙는다(live/useLiveBoard.ts).

import type { NextConfig } from 'next'

const backend = process.env.BACKEND_URL ?? 'http://localhost:8080'

const config: NextConfig = {
  reactStrictMode: true,
  // 개발 서버를 띄운 채로 빌드를 확인할 때 서로의 출력을 덮지 않게 폴더를 바꿀 수 있다
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // 상위 폴더에 다른 lockfile이 있어도 이 프로젝트를 작업 공간 루트로 쓴다(npm 스크립트는 프로젝트 루트에서 실행된다)
  outputFileTracingRoot: process.cwd(),
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${backend}/api/:path*` }]
  },
}

export default config
