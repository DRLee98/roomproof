// Next.js 설정. 도메인 코드가 '.ts' 확장자로 import하므로 그대로 둔다(번들러가 경로로 찾는다).

import type { NextConfig } from 'next'

const config: NextConfig = {
  reactStrictMode: true,
  // 상위 폴더에 다른 lockfile이 있어도 이 프로젝트를 작업 공간 루트로 쓴다(npm 스크립트는 프로젝트 루트에서 실행된다)
  outputFileTracingRoot: process.cwd(),
}

export default config
