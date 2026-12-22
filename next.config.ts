import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // cacheComponents is enabled intentionally; dynamic routes that read cookies/headers
  // wrap those reads inside <Suspense> boundaries rather than disabling the flag.
  cacheComponents: true,
};

export default nextConfig;
