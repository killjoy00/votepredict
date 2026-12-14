import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    '/dashboard/legislators/preseason/**': ["./docs/evaluation/source-proof/2027-mn-retained-acceptance-contract-20261213.json","./docs/evaluation/source-proof/2027-mn-retained-acceptance-batch9-actual-20261214.json","./docs/evaluation/source-proof/2027-mn-full-frozen-plan-row-receipt-readback-20261213.sql"],
    '/dashboard/gambling': ["./docs/evaluation/source-proof/2027-mn-retained-acceptance-contract-20261213.json","./docs/evaluation/source-proof/2027-mn-retained-acceptance-batch9-actual-20261214.json","./docs/evaluation/source-proof/2027-mn-full-frozen-plan-row-receipt-readback-20261213.sql"],
    '/api/legislators/preseason/**': ["./docs/evaluation/source-proof/2027-mn-retained-acceptance-contract-20261213.json","./docs/evaluation/source-proof/2027-mn-retained-acceptance-batch9-actual-20261214.json","./docs/evaluation/source-proof/2027-mn-full-frozen-plan-row-receipt-readback-20261213.sql"],
  },
  serverExternalPackages: ['pdf-parse', '@napi-rs/canvas'],
};

export default nextConfig;
